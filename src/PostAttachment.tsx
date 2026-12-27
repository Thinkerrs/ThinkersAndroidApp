import { usePlayerViewport, useKeepRow } from './WindowRows';
import { metric } from './diagnostics';
import React, { useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  Linking,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { ImageViewer } from './ImageViewer';
import Video, { VideoRef } from 'react-native-video';
import type { RemotePost } from './api';
import { localPath, useMediaAccess } from './mediaAccess';
import { colors } from './theme';

export type PostFile = NonNullable<
  NonNullable<RemotePost['metadata']>['media']
>;
export function fileKind(file: PostFile, hint?: string) {
  const ext =
    (file.filename || '').split('?')[0].split('.').pop()?.toLowerCase() || '';
  const mime = file.mimetype?.toLowerCase().split(';')[0] || '';
  // Legacy rows sometimes label every non-video attachment "picture".
  if (
    ['pdf', 'doc', 'docx', 'ppt', 'pptx', 'xls', 'xlsx', 'csv', 'txt'].includes(
      ext,
    ) ||
    mime === 'application/pdf' ||
    /spreadsheet|officedocument|msword|ms-excel/.test(mime)
  )
    return 'document';
  if (['mp3', 'wav', 'm4a'].includes(ext) || mime.startsWith('audio/'))
    return 'audio';
  if (
    ['mp4', 'mov', 'webm', 'avi', 'mkv'].includes(ext) ||
    mime.startsWith('video/')
  )
    return 'video';
  if (ext === 'ogg') return 'audio';
  if (
    ['jpg', 'jpeg', 'png', 'webp', 'avif', 'gif', 'bmp'].includes(ext) ||
    mime.startsWith('image/')
  )
    return 'picture';
  if (hint === 'audio' || hint === 'video' || hint === 'small')
    return hint === 'audio' ? 'audio' : 'video';
  return 'document';
}
type Access = ReturnType<typeof useMediaAccess>;
function Problem({ access }: { access: Access }) {
  return (
    <View style={s.feedback}>
      {access.busy ? (
        <ActivityIndicator color={colors.primaryDark} />
      ) : (
        <>
          <Text accessibilityRole="alert" style={s.label}>
            {access.problem}
          </Text>
          <Pressable
            accessibilityRole="button"
            style={s.retry}
            onPress={() => access.refresh()}
          >
            <Text style={s.link}>Retry media</Text>
          </Pressable>
        </>
      )}
    </View>
  );
}
function Picture({ access }: { access: Access }) {
  const [open, setOpen] = useState(false);
  useKeepRow(open);
  const ready = !!access.uri;
  return (
    <>
      {ready ? (
        <Pressable
          onPress={() => setOpen(true)}
          accessibilityRole="button"
          accessibilityLabel="Open shared Thinkers photo"
        >
          <Image
            source={{ uri: access.uri }}
            onError={() => {
              metric('media');
              access.failed();
            }}
            style={s.image}
            resizeMode="cover"
            accessibilityLabel="Shared Thinkers photo"
          />
        </Pressable>
      ) : (
        !open && <Problem access={access} />
      )}
      {open && (
        <ImageViewer
          uri={access.uri}
          onClose={() => setOpen(false)}
          onError={() => {
            metric('media');
            access.failed();
          }}
          fallback={<Problem access={access} />}
        />
      )}
    </>
  );
}

function Player({ access, audio }: { access: Access; audio: boolean }) {
  const player = useRef<VideoRef>(null);
  const position = useRef(0);
  const playing = useRef(false);
  const { holder, check, visible } = usePlayerViewport();
  React.useLayoutEffect(() => {
    if (!visible) playing.current = false;
  }, [visible]);
  if (!access.uri) return <Problem access={access} />;
  return (
    <View
      ref={holder}
      collapsable={false}
      onLayout={check}
      style={audio ? s.audio : s.video}
    >
      {visible && (
        <Video
          ref={player}
          key={access.uri}
          source={{ uri: access.uri }}
          style={StyleSheet.absoluteFill}
          playInBackground={false}
          playWhenInactive={false}
          accessibilityLabel={audio ? 'Audio attachment' : 'Video attachment'}
          paused={!playing.current}
          controls
          resizeMode="contain"
          onPlaybackStateChanged={event => {
            playing.current = event.isPlaying;
          }}
          onProgress={event => {
            position.current = event.currentTime;
          }}
          onLoad={() => {
            if (position.current > 0) player.current?.seek(position.current);
          }}
          onEnd={() => {
            position.current = 0;
            playing.current = false;
          }}
          onError={() => {
            metric('media');
            access.failed();
          }}
        />
      )}
    </View>
  );
}

function DocumentLink({ access, file }: { access: Access; file: PostFile }) {
  const label =
    file.originalname?.split(/[\\/]/).pop()?.split('?')[0] || 'document';
  const [opening, setOpening] = useState(false);
  async function open() {
    if (opening) return;
    setOpening(true);
    try {
      const url = await access.refresh();
      if (url) await Linking.openURL(url);
    } catch {
      Alert.alert('Unable to open', 'No application could open this document.');
    } finally {
      setOpening(false);
    }
  }
  if (access.problem || access.busy) return <Problem access={access} />;
  return (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel={'Open ' + label}
      style={s.document}
      onPress={open}
      disabled={opening}
    >
      <Text style={s.link}>Open {label} ↗</Text>
    </Pressable>
  );
}
type Props = { token: string; file: PostFile; hint?: string };
function AuthorizedFile({ token, file, hint }: Props) {
  const access = useMediaAccess(token, file.filename!);
  const kind = fileKind(file, hint);
  if (kind === 'document') return <DocumentLink access={access} file={file} />;
  if (kind === 'picture') return <Picture access={access} />;
  return <Player audio={kind === 'audio'} access={access} />;
}
export function PostAttachment(props: Props) {
  const path = props.file.filename;
  if (!path || !localPath(path))
    return <Text style={s.label}>Attachment unavailable</Text>;
  return <AuthorizedFile key={path} {...props} />;
}

const s = StyleSheet.create({
  image: {
    width: '100%',
    height: 220,
    borderRadius: 12,
    marginTop: 12,
    backgroundColor: '#EEF0F6',
  },
  video: {
    width: '100%',
    height: 220,
    marginTop: 12,
    backgroundColor: '#101828',
  },
  audio: {
    width: '100%',
    height: 82,
    marginTop: 12,
    backgroundColor: '#101828',
  },
  feedback: {
    backgroundColor: colors.background,
    padding: 14,
    borderRadius: 12,
    alignItems: 'center',
    gap: 6,
    marginVertical: 8,
  },
  retry: {
    minWidth: 44,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  document: {
    backgroundColor: colors.background,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: 12,
    padding: 14,
    marginTop: 10,
  },
  label: { fontSize: 14, color: colors.text },
  link: { fontSize: 15, fontWeight: '700', color: colors.primaryDark },
});
