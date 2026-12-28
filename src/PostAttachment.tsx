import { Viewport, usePlayerViewport, useKeepRow } from './WindowRows';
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
import { PhotoPane, ViewerShell, useMediaSwipe } from './ImageViewer';
import Video, { VideoRef } from 'react-native-video';
import {
  fileKind,
  PostFile,
  useRowMedia,
  MediaViewer as Viewer,
} from './MediaRows';
import { localPath, useMediaAccess } from './mediaAccess';
import { colors } from './theme';

export { fileKind };
export type { PostFile };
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
type Playback = { autoPlay?: boolean; onDuration?: (seconds: number) => void };
type Position = React.MutableRefObject<number>;
function Player({
  access,
  audio,
  position,
  autoPlay = false,
  onDuration,
  fullscreen = false,
  suspended = false,
}: {
  access: Access;
  audio: boolean;
  position: Position;
  fullscreen?: boolean;
  suspended?: boolean;
} & Playback) {
  const player = useRef<VideoRef>(null);
  const playing = useRef(autoPlay);
  const { holder, check, visible } = usePlayerViewport();
  const mounted = visible && !suspended;
  React.useLayoutEffect(() => {
    if (!mounted) playing.current = false;
  }, [mounted]);
  if (!access.uri) return <Problem access={access} />;
  return (
    <View
      ref={holder}
      collapsable={false}
      onLayout={check}
      style={fullscreen ? s.fullPlayer : audio ? s.audio : s.video}
    >
      {mounted && (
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
          onLoad={event => {
            onDuration?.(event.duration);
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

const titles = {
  picture: 'Photo',
  video: 'Video',
  audio: 'Audio',
  small: 'Smalls',
};

function MediaPane({
  autoPlay,
  onDuration,
  viewer,
  access,
  position,
}: {
  viewer: Viewer;
  access: Access;
  position: Position;
} & Playback) {
  const {
    item: { kind },
    browse,
  } = viewer;
  const vertical = kind === 'small';
  const swipe = useMediaSwipe(browse, vertical);
  const height = useRef(0);
  if (kind === 'picture')
    return (
      <PhotoPane
        uri={access.uri}
        browse={browse}
        onError={() => {
          metric('media');
          access.failed();
        }}
        fallback={<Problem access={access} />}
      />
    );
  return (
    <View
      style={s.playback}
      testID="playback-gestures"
      onLayout={event => {
        height.current = event.nativeEvent.layout.height;
      }}
      onTouchStart={event => {
        // Leave the native transport controls and seek bar to the player.
        swipe.start(
          event,
          !height.current ||
            (event.nativeEvent.touches[0]?.locationY ??
              event.nativeEvent.locationY) <
              height.current - 86,
        );
      }}
      onTouchEnd={swipe.finish}
      onTouchCancel={swipe.cancel}
    >
      <Viewport.Provider value={null}>
        <Player
          fullscreen
          autoPlay={autoPlay}
          onDuration={onDuration}
          audio={kind === 'audio'}
          access={access}
          position={position}
        />
      </Viewport.Provider>
      {/* The native Android player consumes gestures. Keep the center play
          controls and bottom seek bar uncovered, with swipe zones above and below. */}
      {browse && !!access.uri && (
        <>
          <View
            collapsable={false}
            accessible={false}
            pointerEvents="box-only"
            style={s.upperSwipe}
            onStartShouldSetResponder={() => true}
          />
          <View
            collapsable={false}
            accessible={false}
            pointerEvents="box-only"
            style={s.lowerSwipe}
            onStartShouldSetResponder={() => true}
          />
        </>
      )}
      {browse && (
        <Text style={s.hint}>
          {vertical
            ? 'Swipe up or down to browse'
            : 'Swipe left or right to browse'}
        </Text>
      )}
    </View>
  );
}

export function MediaSlide({
  token,
  viewer,
  ...playback
}: { token: string; viewer: Viewer } & Playback) {
  const access = useMediaAccess(token, viewer.item.path);
  const position = useRef(0);
  return (
    <MediaPane
      access={access}
      viewer={viewer}
      position={position}
      {...playback}
    />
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
  const row = useRowMedia();
  const position = useRef(0);
  const [single, setSingle] = useState(false);
  const viewer: Viewer | undefined =
    row?.viewer ??
    (single && kind !== 'document'
      ? {
          item: { id: 'single', path: file.filename!, kind },
          original: true,
          close: () => setSingle(false),
        }
      : undefined);
  useKeepRow(!!viewer);
  if (kind === 'document') return <DocumentLink access={access} file={file} />;
  const open = row?.open ?? (() => setSingle(true));
  return (
    <>
      {kind === 'picture' && !access.uri ? (
        !viewer && <Problem access={access} />
      ) : kind === 'picture' ? (
        <Pressable
          onPress={open}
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
        <>
          <Player
            access={access}
            audio={kind === 'audio'}
            suspended={row?.suspended || !!viewer}
            position={position}
          />
          {row && !!access.uri && (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={
                kind === 'audio'
                  ? 'Open audio full screen'
                  : 'Open video full screen'
              }
              style={s.expand}
              onPress={open}
            >
              <Text style={s.link}>Full screen</Text>
            </Pressable>
          )}
        </>
      )}
      {viewer && (
        <ViewerShell
          title={titles[viewer.item.kind]}
          onClose={viewer.close}
          browse={viewer.browse}
        >
          {viewer.original ? (
            <MediaPane viewer={viewer} access={access} position={position} />
          ) : (
            <MediaSlide key={viewer.item.id} viewer={viewer} token={token} />
          )}
        </ViewerShell>
      )}
    </>
  );
}
export function PostAttachment(props: Props) {
  const path = props.file.filename;
  if (!path || !localPath(path))
    return <Text style={s.label}>Attachment unavailable</Text>;
  return <AuthorizedFile key={path} {...props} />;
}

const s = StyleSheet.create({
  expand: {
    minHeight: 44,
    paddingHorizontal: 10,
    justifyContent: 'center',
    alignSelf: 'flex-end',
  },
  upperSwipe: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
    bottom: '50%',
    marginBottom: 62,
  },
  lowerSwipe: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: '50%',
    marginTop: 20,
    bottom: 135,
  },
  fullPlayer: { flex: 1, width: '100%', backgroundColor: '#05080E' },
  playback: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  hint: { color: '#C9D3E6', fontSize: 13, textAlign: 'center', padding: 16 },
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
