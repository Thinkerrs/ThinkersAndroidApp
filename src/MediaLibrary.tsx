import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  AppState,
  Image,
  Pressable,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import { ViewerShell } from './ImageViewer';
import { useInboxState } from './LiveInbox';
import { localPath, useMediaAccess } from './mediaAccess';
import { fileKind } from './MediaRows';
import type { MediaViewer, PostFile } from './MediaRows';
import { MediaSlide } from './PostAttachment';
import { colors } from './theme';
import type { Role } from './theme';
import { VideoTile } from './VideoTile';
import { WindowRows } from './WindowRows';

type Entry = MediaViewer['item'] & {
  postId: string;
  duration?: number;
  name: string;
  role: Role;
  time: string;
};

type Card = {
  postId?: string;
  originalPostId?: string;
  originalName?: string;
  originalRole?: Role;
  name: string;
  role: Role;
  time: string;
  media?: PostFile;
  contentType?: string;
  videoDuration?: number;
};

export function galleryEntries(cards: Card[], kind: string): Entry[] {
  return cards.flatMap(card => {
    const file = card.media;
    // matchesContent has already split legacy video posts by duration.
    // Explicit Smalls and short video records share the video file format.
    const video = kind === 'small' || kind === 'video';
    if (
      !file?.filename ||
      !card.postId ||
      (!video && kind !== 'picture' && kind !== 'audio')
    )
      return [];
    const canonical = localPath(file.filename);
    const expected = video ? 'video' : kind;
    if (!canonical || fileKind(file, expected) !== expected) return [];
    const seconds = card.videoDuration;
    return [
      {
        id: JSON.stringify([card.postId, canonical]),
        path: file.filename,
        kind,
        duration:
          video &&
          typeof seconds === 'number' &&
          Number.isFinite(seconds) &&
          seconds > 0
            ? seconds
            : undefined,
        postId: card.originalPostId || card.postId,
        name: card.originalPostId
          ? card.originalName || 'Thinkers member'
          : card.name,
        role: card.originalPostId ? card.originalRole || card.role : card.role,
        time: card.time,
      },
    ];
  });
}

function Tile({
  entry,
  token,
  open,
}: {
  entry: Entry;
  token: string;
  open: (uri: string) => void;
}) {
  const access = useMediaAccess(token, entry.path);
  const [loading, setLoading] = useState(true);
  return (
    <Pressable
      accessibilityLabel={
        access.uri
          ? 'Open shared Thinkers photo'
          : access.busy
          ? 'Loading photo'
          : 'Retry photo'
      }
      accessibilityHint={'Photo by ' + entry.name}
      disabled={access.busy}
      accessibilityRole="button"
      onPress={() => {
        if (access.uri) open(access.uri);
        else {
          setLoading(true);
          access.refresh();
        }
      }}
      style={({ pressed }) => [s.tile, pressed && s.pressed]}
    >
      {access.uri ? (
        <>
          {loading && <ActivityIndicator color={colors.primaryDark} />}
          <Image
            accessible={false}
            source={{ uri: access.uri }}
            style={StyleSheet.absoluteFill}
            resizeMethod="resize"
            resizeMode="cover"
            onError={access.failed}
            onLoad={() => setLoading(false)}
          />
        </>
      ) : access.busy ? (
        <ActivityIndicator color={colors.primaryDark} />
      ) : (
        <Text style={s.retry}>Retry</Text>
      )}
    </Pressable>
  );
}

function duration(seconds: number) {
  const n = Math.floor(seconds);
  return Math.floor(n / 60) + ':' + String(n % 60).padStart(2, '0');
}

function Credit({
  item,
  length,
  dark = false,
}: {
  item: Entry;
  length?: number;
  dark?: boolean;
}) {
  const tint = colors.roles[item.role];
  return (
    <View style={s.credit}>
      <Text numberOfLines={1} style={[s.name, dark && s.light]}>
        {item.name}
      </Text>
      <View style={s.line}>
        <View style={[s.badge, { borderColor: tint }]}>
          <Text accessibilityLabel={item.role} style={s.letter}>
            {item.role[0]}
          </Text>
        </View>
        <Text style={[s.meta, dark && s.dim]} numberOfLines={2}>
          {item.time}
        </Text>
        {length != null && (
          <Text style={[s.length, dark && s.light]}>{duration(length)}</Text>
        )}
      </View>
    </View>
  );
}

type Selection = { id: string; uri?: string };
type Paging = {
  revision: number;
  hasMore: boolean;
  loading: boolean;
  problem?: string;
  more: () => void;
  retry: () => void;
};

export function MediaLibrary({
  items,
  token,
  paging,
  kind,
}: {
  items: Entry[];
  token: string;
  paging: Paging;
  kind: string;
}) {
  const { go } = useInboxState();
  const { width } = useWindowDimensions();
  const [selected, select] = useState<Selection>();
  const [waiting, setWaiting] = useState(false);
  const [lengths, setLengths] = useState<Record<string, number>>({});
  const index = items.findIndex(row => row.id === selected?.id);
  const current = items[index];
  const audio = kind === 'audio';
  const small = kind === 'small';
  const video = kind === 'video' || small;
  const columns = kind === 'picture' ? 3 : small ? 2 : 1;
  const [visible, setVisible] = useState<string[]>([]);
  const [active, setActive] = useState(AppState.currentState !== 'background');
  useEffect(() => {
    if (!video) return;
    const sub = AppState.addEventListener('change', state =>
      setActive(state === 'active'),
    );
    return () => sub.remove();
  }, [video]);
  const estimate = audio
    ? 90
    : small
    ? ((width - 44) / 2) * (14 / 9) + 8
    : video
    ? ((width - 36) * 9) / 16 + 12
    : Math.round((width - 36) / 3) + 2;
  const rows: Entry[][] = [];
  for (let i = 0; i < items.length; i += columns)
    rows.push(items.slice(i, i + columns));

  function close() {
    select(undefined);
    setWaiting(false);
  }
  function viewPost(item: Entry) {
    close();
    go('post', item.postId);
  }
  function move(delta: -1 | 1) {
    const other = items[index + delta];
    if (other) {
      setWaiting(false);
      select({ id: other.id });
    } else if (
      delta === 1 &&
      !paging.loading &&
      (paging.hasMore || paging.problem)
    ) {
      setWaiting(true);
      if (paging.problem) paging.retry();
      else paging.more();
    }
  }

  // A page can arrive after Close, Back, a filter change or a failed request.
  // Only advance an active viewer, and only on explicit Next at the boundary.
  const following = items[index + 1]?.id;
  useEffect(() => {
    if (selected && !current) {
      select(undefined);
      setWaiting(false);
      return;
    }
    if (!waiting || paging.loading) return;
    if (following && !paging.problem) select({ id: following });
    setWaiting(false);
  }, [waiting, paging.loading, paging.problem, following, selected, current]);

  const browse =
    items.length > 1 || paging.hasMore || paging.problem
      ? {
          index,
          count: items.length,
          move,
          hasMore: !paging.loading && (paging.hasMore || !!paging.problem),
        }
      : undefined;

  return (
    <>
      <WindowRows
        rows={rows}
        rowKey={group => group[0].id}
        initial={video ? 4 : 7}
        onVisibleKeys={video ? setVisible : undefined}
        estimate={estimate}
        render={group => {
          if (video) {
            const show = active && !current && visible.includes(group[0].id);
            return (
              <View style={[s.gridRow, small ? s.smallRow : s.videoRow]}>
                {group.map(item => {
                  const seconds = lengths[item.id] ?? item.duration;
                  return (
                    <VideoTile
                      key={paging.revision + '-' + item.id}
                      path={item.path}
                      token={token}
                      name={item.name}
                      role={item.role}
                      small={small}
                      visible={show}
                      duration={seconds ? duration(seconds) : undefined}
                      open={uri => select({ id: item.id, uri })}
                    />
                  );
                })}
                {small && group.length === 1 && <View style={s.spacer} />}
              </View>
            );
          }
          if (audio) {
            const item = group[0];
            return (
              <View style={s.track}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={'Play audio by ' + item.name}
                  style={({ pressed }) => [s.listen, pressed && s.pressed]}
                  onPress={() => select({ id: item.id })}
                >
                  <View style={s.circle}>
                    <View style={s.triangle} />
                  </View>
                  <Credit item={item} length={lengths[item.id]} />
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={'View post by ' + item.name}
                  onPress={() => viewPost(item)}
                  style={s.linkButton}
                >
                  <Text style={s.link}>View post ›</Text>
                </Pressable>
              </View>
            );
          }
          return (
            <View style={s.gridRow}>
              {group.map(item => (
                <Tile
                  key={paging.revision + '-' + item.id}
                  entry={item}
                  token={token}
                  open={uri => select({ id: item.id, uri })}
                />
              ))}
              {group.length < 3 && <View style={s.spacer} />}
              {group.length < 2 && <View style={s.spacer} />}
            </View>
          );
        }}
      />
      {current && (
        <ViewerShell
          title={small ? 'Smalls' : video ? 'Video' : audio ? 'Audio' : 'Photo'}
          onClose={close}
          browse={browse}
        >
          <MediaSlide
            key={current.id}
            token={token}
            viewer={{
              item: selected?.uri
                ? { ...current, path: selected.uri }
                : current,
              original: false,
              browse,
              close,
            }}
            autoPlay={audio || video}
            onDuration={seconds => {
              if ((audio || video) && Number.isFinite(seconds) && seconds > 0)
                setLengths(prev => ({
                  ...prev,
                  [current.id]: video
                    ? Math.max(1, Math.round(seconds))
                    : seconds,
                }));
            }}
          />
          {waiting && (
            <ActivityIndicator
              accessibilityLabel="Loading more media"
              color={colors.surface}
            />
          )}
          {paging.problem && (
            <Text style={s.note} accessibilityRole="alert">
              Could not load more media. Tap Next to retry.
            </Text>
          )}
          <View style={s.bar}>
            <Credit
              item={current}
              length={lengths[current.id] ?? current.duration}
              dark
            />
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="View post"
              onPress={() => viewPost(current)}
              style={s.viewPost}
            >
              <Text style={s.viewLabel}>View post</Text>
            </Pressable>
          </View>
        </ViewerShell>
      )}
    </>
  );
}
const s = StyleSheet.create({
  smallRow: { gap: 8, marginBottom: 8 },
  videoRow: { marginBottom: 12 },
  gridRow: { flexDirection: 'row', gap: 4, marginBottom: 4 },
  spacer: { flex: 1 },
  tile: {
    flex: 1,
    aspectRatio: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#E6E9F7',
    borderRadius: 7,
    overflow: 'hidden',
  },
  pressed: { opacity: 0.7 },
  retry: { fontSize: 14, color: colors.primaryDark, fontWeight: '700' },
  track: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surface,
    borderRadius: 15,
    borderColor: colors.border,
    borderWidth: 1,
    marginBottom: 10,
    paddingHorizontal: 12,
    minHeight: 82,
  },
  listen: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
    paddingVertical: 14,
  },
  circle: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: colors.primaryDark,
    alignItems: 'center',
    justifyContent: 'center',
  },
  triangle: {
    height: 0,
    width: 0,
    borderTopColor: 'transparent',
    borderBottomColor: 'transparent',
    borderLeftColor: colors.surface,
    borderLeftWidth: 13,
    borderTopWidth: 9,
    borderBottomWidth: 9,
    marginLeft: 4,
  },
  credit: { flex: 1, gap: 5 },
  name: { fontSize: 16, fontWeight: '700', color: colors.navy },
  line: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    alignItems: 'center',
  },
  badge: {
    borderRadius: 10,
    borderWidth: 2,
    backgroundColor: colors.surface,
    minWidth: 20,
    minHeight: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  letter: { fontSize: 11, fontWeight: '800', color: colors.navy },
  meta: { flexShrink: 1, fontSize: 12, color: colors.muted },
  length: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.navy,
    fontVariant: ['tabular-nums'],
  },
  linkButton: {
    minHeight: 48,
    justifyContent: 'center',
    marginLeft: 8,
    maxWidth: '38%',
  },
  link: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.primaryDark,
    textAlign: 'right',
  },
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    borderTopColor: '#27344A',
    borderTopWidth: 1,
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  light: { color: colors.surface },
  dim: { color: '#C9D3E6' },
  note: { color: colors.surface, textAlign: 'center', padding: 6 },
  viewPost: {
    backgroundColor: colors.primaryDark,
    minHeight: 48,
    justifyContent: 'center',
    paddingHorizontal: 16,
    borderRadius: 13,
    maxWidth: '47%',
  },
  viewLabel: {
    fontWeight: '700',
    fontSize: 15,
    color: colors.surface,
    textAlign: 'center',
  },
});
