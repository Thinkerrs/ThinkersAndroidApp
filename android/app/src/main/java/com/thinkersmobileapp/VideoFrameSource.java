package com.thinkersmobileapp;

import android.graphics.Bitmap;
import android.media.MediaDataSource;
import android.media.MediaMetadataRetriever;
import android.os.Build;
import android.os.SystemClock;
import android.util.Base64;

import java.io.ByteArrayOutputStream;
import java.io.DataInputStream;
import java.io.IOException;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.HashMap;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/** A seekable, memory-only source for one poster. Never fall back to a full GET. */
final class VideoFrameSource extends MediaDataSource {
    private static final Pattern UPLOAD = Pattern.compile(
        "https://api\\.thinkersocial\\.com/uploads/[\\w-][\\w.-]*(?:\\?mediaToken=[\\w.-]+)?");
    private static final Pattern RANGE = Pattern.compile("bytes (\\d+)-(\\d+)/(\\d+)");
    static final int BLOCK = 64 * 1024;
    static final int MAX_BLOCKS = 8;

    private final URL url;
    private URL media;
    private final Map<Long, byte[]> blocks = new HashMap<>();
    private volatile HttpURLConnection active;
    private volatile boolean closed;
    private long size = -1;
    private long deadline;
    private int requests;
    private int transferred;
    private volatile boolean denied;

    VideoFrameSource(URL url) throws IOException {
        if (!UPLOAD.matcher(url.toExternalForm()).matches()) throw new IOException("Invalid upload");
        this.url = url;
        this.media = url;
    }

    boolean wasDenied() { return denied; }

    // The storage service can return one short-lived S3 URL instead of proxying
    // bytes. Only follow a signed URL for this exact file, never a generic redirect.
    private URL storageTarget(String location) throws IOException {
        if (location == null || !location.startsWith("https://"))
            throw new IOException("Missing storage URL");
        URL target = new URL(url, location);
        String file = url.getPath().substring(url.getPath().lastIndexOf('/'));
        String query = target.getQuery();
        if (target.getUserInfo() != null || target.getRef() != null ||
                (target.getPort() != -1 && target.getPort() != 443) ||
                !target.getHost().matches("(?:[a-z0-9.-]+[.])?s3(?:[.-][a-z0-9-]+)?[.]amazonaws[.]com") ||
                !target.getPath().endsWith(file) || target.getPath().contains("/../") ||
                query == null || query.contains("mediaToken") ||
                !query.matches("(?:.*&)?X-Amz-Algorithm=AWS4-HMAC-SHA256(?:&.*)?") ||
                !query.matches("(?:.*&)?X-Amz-Signature=[0-9A-Fa-f]{64}(?:&.*)?"))
            throw new IOException("Unsupported storage URL");
        return target;
    }

    private HttpURLConnection open(long start, long end) throws IOException {
        HttpURLConnection connection = (HttpURLConnection) media.openConnection();
        active = connection;
        connection.setInstanceFollowRedirects(false);
        connection.setUseCaches(false);
        connection.setConnectTimeout(2500);
        connection.setReadTimeout(2500);
        connection.setRequestProperty("Range", "bytes=" + start + "-" + end);
        connection.setRequestProperty("Accept-Encoding", "identity");
        return connection;
    }

    private byte[] block(long start) throws IOException {
        if (closed) throw new IOException("Closed");
        byte[] cached = blocks.get(start);
        if (cached != null) return cached;
        if (requests++ == 0) deadline = SystemClock.elapsedRealtime() + 6500;
        if (requests > MAX_BLOCKS || SystemClock.elapsedRealtime() > deadline)
            throw new IOException("Preview limit");

        long end = start + BLOCK - 1;
        HttpURLConnection connection = open(start, end);
        try {
            if (closed) throw new IOException("Closed");
            int status = connection.getResponseCode();
            if (status == 302 && media == url && !closed) {
                media = storageTarget(connection.getHeaderField("Location"));
                connection.disconnect();
                connection = open(start, end);
                if (closed) throw new IOException("Closed");
                status = connection.getResponseCode();
            }
            // The media route also uses 404 to conceal unauthorized uploads.
            if (status == 401 || status == 403 || status == 404) denied = true;
            if (status != 206 || closed) throw new IOException("Partial content required");
            Matcher range = RANGE.matcher(String.valueOf(connection.getHeaderField("Content-Range")));
            if (!range.matches()) throw new IOException("Missing range");
            long total = Long.parseLong(range.group(3));
            long last = Math.min(end, total - 1);
            if (total <= start || (size != -1 && size != total) ||
                Long.parseLong(range.group(1)) != start || Long.parseLong(range.group(2)) != last)
                throw new IOException("Unexpected range");
            size = total;
            int count = (int) (last - start + 1);
            // A tiny file, or one requiring every block, gets the play tile instead.
            if (transferred + count >= size) throw new IOException("Full file required");
            transferred += count;
            byte[] data = new byte[count];
            try (DataInputStream input = new DataInputStream(connection.getInputStream())) {
                input.readFully(data);
            }
            if (closed) throw new IOException("Closed");
            blocks.put(start, data);
            return data;
        } catch (NumberFormatException e) {
            throw new IOException("Invalid range");
        } finally {
            active = null;
            connection.disconnect();
        }
    }

    @Override public synchronized long getSize() throws IOException {
        if (size == -1) block(0);
        return size;
    }

    @Override public synchronized int readAt(long position, byte[] buffer, int offset, int count)
            throws IOException {
        if (count == 0) return 0;
        if (position < 0 || position >= getSize()) return -1;
        long start = position - position % BLOCK;
        // Optional format probes can read to EOF before decoding the first frame.
        // Signal the end of the available sample, keeping cached seeks usable.
        if (!blocks.containsKey(start) &&
                (transferred + Math.min(BLOCK, size - start) >= size || requests >= MAX_BLOCKS))
            return -1;
        byte[] data = block(start);
        int within = (int) (position - start);
        int n = Math.min(count, data.length - within);
        System.arraycopy(data, within, buffer, offset, n);
        return n;
    }

    String frame() throws IOException {
        if (Build.VERSION.SDK_INT < 27 || closed) return null;
        getSize();
        MediaMetadataRetriever retriever = new MediaMetadataRetriever();
        try {
            retriever.setDataSource(this);
            Bitmap frame = retriever.getScaledFrameAtTime(0,
                    MediaMetadataRetriever.OPTION_CLOSEST_SYNC, 640, 640);
            if (frame == null) return null;
            try {
                ByteArrayOutputStream out = new ByteArrayOutputStream();
                if (closed || !frame.compress(Bitmap.CompressFormat.JPEG, 77, out)) return null;
                return "data:image/jpeg;base64," + Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP);
            } finally {
                frame.recycle();
            }
        } finally {
            retriever.release();
        }
    }

    @Override public void close() {
        closed = true;
        HttpURLConnection connection = active;
        if (connection != null) connection.disconnect();
    }
}
