import React, { useEffect, useState } from 'react';
import {
  Image,
  NativeModules,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useMediaAccess } from './mediaAccess';
import { colors } from './theme';
import type { Role } from './theme';

type PreviewModule = {
  preview: (id: string, url: string) => Promise<string | null>;
  cancel: (id: string) => void;
};
type Poster = { url: string; image: string | null };
let requestId = 0;

// Keep only the current authorized frame in the mounted tile. A missing
// decoder or a file that needs more ranges must never prevent playback.
function usePoster(token: string, path: string, visible: boolean) {
  const { uri, failed } = useMediaAccess(token, path);
  const [poster, save] = useState<Poster>();
  const current = poster?.url === uri ? poster : undefined;
  useEffect(() => {
    const native: PreviewModule | undefined = NativeModules.ThinkerVideoPreview;
    if (!native || !visible || !uri || current) return;
    let live = true;
    const id = String(++requestId);
    native.preview(id, uri).then(
      image => {
        if (live) save({ url: uri, image });
      },
      error => {
        if (!live) return;
        if (error?.code === 'ACCESS') failed();
        else save({ url: uri, image: null });
      },
    );
    return () => {
      live = false;
      native.cancel(id);
    };
  }, [visible, uri, current, failed]);
  return { uri, image: current?.image };
}

type Props = {
  path: string;
  token: string;
  name: string;
  role: Role;
  small: boolean;
  visible: boolean;
  duration?: string;
  open: (uri?: string) => void;
};

export function VideoTile({
  path,
  token,
  name,
  role,
  small,
  visible,
  duration,
  open,
}: Props) {
  const { uri, image } = usePoster(token, path, visible);
  const label = small ? 'Small' : 'Video';
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Open video full screen"
      accessibilityHint={
        label + ' by ' + name + (duration ? ', ' + duration : '')
      }
      style={({ pressed }) => [
        s.tile,
        small ? s.portrait : s.wide,
        pressed && s.pressed,
      ]}
      onPress={() => open(uri || undefined)}
    >
      {image ? (
        <Image
          source={{ uri: image }}
          accessible={false}
          style={StyleSheet.absoluteFill}
          resizeMode="cover"
        />
      ) : (
        <View style={[StyleSheet.absoluteFill, s.fallback]}>
          <View style={s.glow} />
          <View style={s.band} />
        </View>
      )}
      <View style={s.play}>
        <View style={s.triangle} />
      </View>
      {small && duration && (
        <View style={s.pill}>
          <Text style={s.duration}>{duration}</Text>
        </View>
      )}
      <View style={s.edge}>
        <View style={s.byline}>
          <View style={[s.dot, { borderColor: colors.roles[role] }]}>
            <Text style={s.letter}>{role[0]}</Text>
          </View>
          <Text numberOfLines={1} style={s.name}>
            {name}
          </Text>
        </View>
        {!small && duration && <Text style={s.duration}>{duration}</Text>}
      </View>
    </Pressable>
  );
}
const s = StyleSheet.create({
  tile: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#1B2552',
    borderRadius: 14,
    overflow: 'hidden',
  },
  wide: { aspectRatio: 16 / 9 },
  portrait: { aspectRatio: 9 / 14 },
  pressed: { opacity: 0.8 },
  fallback: {
    backgroundColor: '#253160',
    overflow: 'hidden',
  },
  glow: {
    position: 'absolute',
    top: '-48%',
    right: '-30%',
    width: '105%',
    aspectRatio: 1,
    borderRadius: 500,
    backgroundColor: '#35458B',
  },
  band: {
    position: 'absolute',
    bottom: '-60%',
    left: '-35%',
    width: '135%',
    aspectRatio: 1,
    borderRadius: 500,
    backgroundColor: '#ffffff0A',
    borderColor: '#ffffff12',
    borderWidth: 1,
  },
  play: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: '#121932B5',
    borderWidth: 1.5,
    borderColor: '#FFFFFFD9',
    alignItems: 'center',
    justifyContent: 'center',
  },
  triangle: {
    height: 0,
    width: 0,
    borderTopColor: 'transparent',
    borderBottomColor: 'transparent',
    borderLeftColor: colors.surface,
    borderLeftWidth: 14,
    borderTopWidth: 10,
    borderBottomWidth: 10,
    marginLeft: 4,
  },
  edge: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    backgroundColor: '#080F26B8',
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 9,
    paddingVertical: 9,
    gap: 5,
  },
  byline: { flex: 1, flexDirection: 'row', gap: 5, alignItems: 'center' },
  dot: {
    minWidth: 19,
    minHeight: 19,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    backgroundColor: colors.surface,
    borderRadius: 10,
  },
  letter: { fontWeight: '800', color: colors.navy, fontSize: 10 },
  name: {
    flexShrink: 1,
    fontSize: 12,
    fontWeight: '600',
    color: colors.surface,
  },
  pill: {
    position: 'absolute',
    right: 8,
    top: 8,
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: 8,
    backgroundColor: '#080F26C9',
  },
  duration: {
    fontSize: 12,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
    color: colors.surface,
  },
});
