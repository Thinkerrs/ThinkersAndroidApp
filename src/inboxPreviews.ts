import { useCallback, useEffect, useRef, useState } from 'react';
import { getMessages } from './api';
import type { Message } from './api';
import { participant } from './LiveInbox';
import { postRuns } from './postFormatting';
import { scriptText } from './PostFields';
import { messageTime } from './conversationOrder';

type Preview = { at: number; line: string };
type Summary = { id: string; at: number; hasHistory: boolean };

// The API normally returns the newest item last. Keep the newest timestamp
// authoritative even if a replay or an overlapping page arrives out of order.
export function newestMessage(rows: Message[]) {
  return rows.reduce((last, row) =>
    messageTime(row.timestamp) >= messageTime(last.timestamp) ? row : last,
  );
}

function attachment(row: Message) {
  const mime = String(row.type || '').toLowerCase();
  const name = String(row.fileName || row.fileUrl || '').split(/[?#]/)[0];
  if (
    mime.startsWith('image/') ||
    /\.(jpe?g|png|gif|webp|bmp|avif|heic)$/i.test(name)
  )
    return 'Photo';
  if (mime.startsWith('video/') || /\.(mp4|webm|mov|avi|mkv)$/i.test(name))
    return 'Video';
  if (mime.startsWith('audio/') || /\.(mp3|wav|ogg|m4a|aac)$/i.test(name))
    return 'Audio';
  if (
    mime === 'application/pdf' ||
    /\.(pdf|docx?|xlsx?|pptx?|txt|csv)$/i.test(name)
  )
    return 'Document';
  return 'Attachment';
}

// The inbox never shows a file path, profile id, URL query or signed media token.
export function previewText(row: Message, userId: string) {
  let line = '';
  if (row.fileUrl || row.fileName) line = attachment(row);
  else if (typeof row.text === 'string') {
    const safe = row.text.replace(
      /https?:\/\/(?:app\.|www\.)?thinkersocial\.com\/home\?[^\s]*\bprofileId=[^\s]+/gi,
      'Shared profile',
    );
    line = postRuns(safe)
      .map(run => (run.url ? 'Link' : scriptText(run.text, run.marks)))
      .join('')
      .replace(/\s+/g, ' ')
      .trim();
  }
  if (!line) return '';
  const short = Array.from(line);
  return (
    (row.sender === userId ? 'You: ' : '') +
    (short.length > 120 ? short.slice(0, 119).join('') + '…' : line)
  );
}

// Cache only compact summaries for this mounted, signed-in inbox. No storage,
// notifications, message deduplication or read receipts on this code path.
export function useInboxPreviews(token: string, userId: string) {
  const [cache, setCache] = useState(() => new Map<string, Preview>());
  const rememberPreview = useCallback(
    (id: string, row: Message, at: number) => {
      if (participant(row, userId) !== id) return;
      const line = previewText(row, userId);
      if (!line) return;
      setCache(previous => {
        const old = previous.get(id);
        if (old && (old.at > at || (old.at === at && old.line === line)))
          return previous;
        const next = new Map(previous);
        next.delete(id);
        next.set(id, { at, line });
        if (next.size > 120) next.delete(next.keys().next().value!);
        return next;
      });
    },
    [userId],
  );
  const loadPreview = useCallback(
    async (c: Summary, signal: AbortSignal) => {
      const result = await getMessages(token, userId, c.id, 1, 1, signal);
      if (
        signal.aborted ||
        !Array.isArray(result.messages) ||
        result.messages.length !== 1
      )
        return;
      const row = result.messages[0];
      if (!row || participant(row, userId) !== c.id) return;
      const at = messageTime(row.timestamp) || c.at;
      if (at >= c.at) rememberPreview(c.id, row, at);
    },
    [token, userId, rememberPreview],
  );
  return { cache, rememberPreview, loadPreview };
}

// Wait for scrolling to settle. Stop obsolete work when the viewport changes,
// a chat opens or the app leaves the foreground. Keep concurrency bounded.
export function useVisiblePreviews(
  rows: Summary[],
  cache: Map<string, Preview>,
  load: (c: Summary, signal: AbortSignal) => Promise<void>,
  revision: number,
) {
  const current = useRef(cache);
  useEffect(() => {
    current.current = cache;
  }, [cache]);
  useEffect(() => {
    const page = new AbortController();
    let index = 0;
    async function worker() {
      while (!page.signal.aborted && index < rows.length) {
        const c = rows[index++];
        if (!c.hasHistory || (current.current.get(c.id)?.at ?? -1) >= c.at)
          continue;
        const request = new AbortController();
        const cancel = () => request.abort();
        page.signal.addEventListener('abort', cancel);
        const timeout = setTimeout(cancel, 10000);
        try {
          await load(c, request.signal);
        } catch {
          /* A failed preview must not hide the contact or block paging. */
        } finally {
          clearTimeout(timeout);
          page.signal.removeEventListener('abort', cancel);
        }
      }
    }
    const timer = setTimeout(() => {
      worker();
      worker();
    }, 180);
    return () => {
      clearTimeout(timer);
      page.abort();
    };
  }, [rows, load, revision]);
}
