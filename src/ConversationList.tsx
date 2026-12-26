import { useVisiblePreviews } from './inboxPreviews';
import React, { useRef, useEffect, useMemo, useState } from 'react';
import {
  Keyboard,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { conversationTime } from './conversationOrder';
import { RouteScroll } from './navigation';
import { RequestState } from './RequestState';
import { WindowRows } from './WindowRows';
import { More } from './usePages';
import { colors } from './theme';
import type { Contact } from './api';
import type { useMessageThreads } from './useMessageThreads';

function normalized(value: string) {
  return value.trim().toLowerCase().replace(/\s+/g, ' ');
}

type Props = {
  model: ReturnType<typeof useMessageThreads>;
  avatar: (member: Contact) => React.ReactNode;
  role: (member: Contact) => React.ReactNode;
  onOpenProfile: (id: string) => void;
};

export function ConversationList({
  model,
  avatar,
  role,
  onOpenProfile,
}: Props) {
  const {
    contacts,
    contactState,
    directory,
    query,
    filter,
    setQuery,
    setFilter,
    ready,
  } = model;
  const scroll = useRef<React.ElementRef<typeof ScrollView>>(null);
  const search = normalized(query);
  const [onScreen, setOnScreen] = useState<string[]>([]);
  const { previews, loadPreview, active, privatePeers } = model;
  const filtered = !!search || filter !== 'All';
  const visible = useMemo(
    () =>
      contacts.filter(
        c =>
          (!search ||
            normalized(c.fullName || 'Thinkers member').includes(search)) &&
          (filter === 'All' ||
            (filter === 'Online' ? c.isOnline : c.unreadCount > 0)),
      ),
    [contacts, search, filter],
  );
  const canPage = !filtered && !directory.data && !directory.loading;
  const shown = useMemo(
    () =>
      active
        ? visible.filter(
            c => onScreen.includes(c.id) && !privatePeers.has(c.id),
          )
        : [],
    [visible, onScreen, active, privatePeers],
  );
  useVisiblePreviews(shown, previews, loadPreview, contactState.revision);

  // Request one more page when any of the last three rows becomes visible.
  // Keep the explicit control for accessibility and as a fallback on short
  // or overlapping pages. A failed request waits for the user's retry.
  const requested = useRef('');
  useEffect(() => {
    if (
      !active ||
      !canPage ||
      !contactState.hasMore ||
      contactState.loading ||
      contactState.problem
    )
      return;
    const key = contactState.revision + '-' + visible.length;
    if (
      !visible.length ||
      requested.current === key ||
      !visible.slice(-3).some(c => onScreen.includes(c.id))
    )
      return;
    requested.current = key;
    contactState.more();
  }, [canPage, active, contactState, visible, onScreen]);
  const empty =
    !visible.length &&
    !contactState.loading &&
    !contactState.problem &&
    !directory.loading &&
    !directory.problem &&
    !!contactState.data;
  const resetPosition = () =>
    scroll.current?.scrollTo({ y: 0, animated: false });
  const change = (value: string) => {
    setQuery(value);
    resetPosition();
  };
  const clear = () => {
    change('');
    setFilter('All');
  };
  return (
    <View style={s.fill}>
      <View style={s.header}>
        <View style={s.line}>
          <Text accessibilityRole="header" style={s.heading}>
            Messages
          </Text>
          <View style={s.status}>
            <View style={[s.dot, ready && s.online]} />
            <Text style={s.statusText}>
              {ready ? 'Connected' : 'Reconnecting'}
            </Text>
          </View>
        </View>
        <View style={s.search}>
          <Text style={s.glass} accessible={false}>
            ⌕
          </Text>
          <TextInput
            accessibilityLabel="Search conversations"
            placeholder="Search by name"
            value={query}
            placeholderTextColor={colors.muted}
            onChangeText={change}
            returnKeyType="search"
            autoCapitalize="none"
            autoCorrect={false}
            style={s.field}
          />
          {!!query && (
            <Pressable
              accessibilityLabel="Clear conversation search"
              accessibilityRole="button"
              onPress={() => change('')}
              style={s.clear}
            >
              <Text style={s.close}>×</Text>
            </Pressable>
          )}
        </View>
        <View style={s.tabs}>
          {(['All', 'Unread', 'Online'] as const).map(label => (
            <Pressable
              key={label}
              accessibilityRole="tab"
              accessibilityState={{ selected: filter === label }}
              accessibilityLabel={label + ' conversations'}
              style={[s.tab, filter === label && s.selected]}
              onPress={() => {
                Keyboard.dismiss();
                setFilter(label);
                resetPosition();
              }}
            >
              <Text style={[s.tabText, filter === label && s.selectedText]}>
                {label}
              </Text>
            </Pressable>
          ))}
        </View>
      </View>
      <RouteScroll
        scrollRef={scroll}
        offsetKey="inboxOffset"
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        style={s.fill}
        refreshControl={
          <RefreshControl
            refreshing={!!contactState.refreshing}
            onRefresh={model.refresh}
          />
        }
        contentContainerStyle={s.rows}
      >
        <WindowRows
          rows={visible}
          rowKey={c => c.id}
          estimate={103}
          onVisibleKeys={setOnScreen}
          render={(c, i) => {
            const name = c.fullName || 'Thinkers member';
            const time = conversationTime(c.at);
            const unread = c.unreadCount > 0;
            const summary = previews.get(c.id);
            const preview =
              active &&
              onScreen.includes(c.id) &&
              c.hasHistory &&
              !privatePeers.has(c.id) &&
              summary &&
              summary.at >= c.at
                ? summary.line
                : '';
            return (
              <View>
                {!filtered &&
                  !c.hasHistory &&
                  (i === 0 || visible[i - 1].hasHistory) && (
                    <Text style={s.section} accessibilityRole="header">
                      Start a conversation
                    </Text>
                  )}
                <View style={s.item}>
                  <Pressable
                    style={s.photo}
                    accessibilityLabel={'View profile of ' + name}
                    accessibilityRole="button"
                    onPress={() => {
                      Keyboard.dismiss();
                      onOpenProfile(c.id);
                    }}
                  >
                    {avatar(c)}
                    {c.isOnline && <View style={s.presence} />}
                  </Pressable>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={'Chat with ' + name}
                    accessibilityHint={[
                      time,
                      preview,
                      c.isOnline ? 'Online' : '',
                      unread ? c.unreadCount + ' unread' : '',
                      model.hasDraft(c.id) ? 'Draft' : '',
                    ]
                      .filter(Boolean)
                      .join(', ')}
                    style={({ pressed }) => [s.body, pressed && s.pressed]}
                    onPress={() => {
                      Keyboard.dismiss();
                      model.select(c.id);
                    }}
                  >
                    <View style={s.line}>
                      <Text
                        style={[s.name, unread && s.unread]}
                        numberOfLines={1}
                      >
                        {name}
                      </Text>
                      {!!time && (
                        <Text style={[s.time, unread && s.unread]}>{time}</Text>
                      )}
                    </View>
                    <View style={s.line}>
                      <View style={s.description}>
                        {role(c)}
                        {model.hasDraft(c.id) && (
                          <Text style={s.draft}>Draft</Text>
                        )}
                      </View>
                      {unread && (
                        <View style={s.badge}>
                          <Text style={s.count}>
                            {c.unreadCount > 99 ? '99+' : c.unreadCount}
                          </Text>
                        </View>
                      )}
                    </View>
                    {c.hasHistory && (
                      <Text
                        style={[s.preview, unread && s.unreadPreview]}
                        numberOfLines={1}
                        ellipsizeMode="tail"
                      >
                        {preview}
                      </Text>
                    )}
                  </Pressable>
                </View>
              </View>
            );
          }}
        />
        {empty && (
          <View style={s.empty}>
            <Text style={s.emptyTitle}>
              {search
                ? 'No matching conversations'
                : filter === 'Unread'
                ? 'No unread messages'
                : filter === 'Online'
                ? ready
                  ? 'No contacts online'
                  : 'Waiting for connection'
                : 'No conversations yet'}
            </Text>
            {filtered ? (
              <Pressable
                accessibilityRole="button"
                onPress={clear}
                style={s.reset}
              >
                <Text style={s.link}>Show all contacts</Text>
              </Pressable>
            ) : (
              <Text style={s.help}>
                Follow or message a Thinkers member to start a conversation.
              </Text>
            )}
          </View>
        )}
        {!contactState.refreshing && (
          <RequestState state={contactState} subject="contacts" />
        )}
        {filtered && (
          <RequestState state={directory} subject="contact search" />
        )}
        {canPage && <More list={contactState} label="Load more contacts" />}
      </RouteScroll>
    </View>
  );
}

const s = StyleSheet.create({
  fill: { flex: 1 },
  header: {
    backgroundColor: colors.surface,
    paddingHorizontal: 16,
    paddingTop: 15,
    borderBottomColor: colors.border,
    borderBottomWidth: 1,
  },
  heading: {
    fontSize: 24,
    fontWeight: '800',
    flexShrink: 1,
    color: colors.navy,
  },
  line: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  status: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  dot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: colors.warning,
  },
  online: { backgroundColor: colors.success },
  statusText: { fontSize: 12, color: colors.muted },
  search: {
    marginTop: 13,
    minHeight: 46,
    backgroundColor: colors.background,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.border,
    flexDirection: 'row',
    alignItems: 'center',
  },
  glass: {
    fontSize: 23,
    color: colors.muted,
    paddingLeft: 13,
    paddingRight: 6,
  },
  clear: {
    width: 46,
    minHeight: 46,
    justifyContent: 'center',
    alignItems: 'center',
  },
  close: { fontSize: 22, color: colors.muted },
  field: {
    flex: 1,
    color: colors.text,
    fontSize: 16,
    paddingVertical: 9,
    paddingRight: 8,
  },
  tabs: { flexDirection: 'row', marginTop: 8, gap: 5 },
  tab: {
    flex: 1,
    minHeight: 46,
    alignItems: 'center',
    justifyContent: 'center',
    borderBottomWidth: 3,
    borderBottomColor: 'transparent',
    paddingHorizontal: 2,
  },
  selected: { borderBottomColor: colors.primaryDark },
  tabText: { color: colors.muted, fontSize: 14, fontWeight: '600' },
  selectedText: { color: colors.primaryDark, fontWeight: '800' },
  rows: { paddingBottom: 22, backgroundColor: colors.surface },
  section: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.muted,
    backgroundColor: colors.background,
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  item: {
    backgroundColor: colors.surface,
    paddingLeft: 16,
    flexDirection: 'row',
    alignItems: 'center',
  },
  photo: { width: 50, minHeight: 54, justifyContent: 'center' },
  presence: {
    position: 'absolute',
    bottom: 6,
    right: 9,
    width: 14,
    height: 14,
    borderRadius: 7,
    borderColor: colors.surface,
    borderWidth: 2,
    backgroundColor: colors.success,
  },
  body: {
    flex: 1,
    minHeight: 80,
    paddingVertical: 13,
    paddingRight: 16,
    justifyContent: 'center',
    gap: 5,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  preview: { fontSize: 14, lineHeight: 19, minHeight: 19, color: colors.muted },
  unreadPreview: { color: colors.navy, fontWeight: '600' },
  pressed: { backgroundColor: colors.background },
  name: { flex: 1, fontWeight: '700', color: colors.navy, fontSize: 16 },
  time: { fontSize: 12, color: colors.muted, maxWidth: '45%' },
  unread: { fontWeight: '800', color: colors.primaryDark },
  description: {
    flex: 1,
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 9,
    minHeight: 22,
  },
  draft: { fontSize: 12, color: colors.primaryDark, fontWeight: '700' },
  badge: {
    backgroundColor: colors.primaryDark,
    borderRadius: 18,
    minWidth: 23,
    minHeight: 23,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 6,
  },
  count: { fontSize: 12, color: colors.surface, fontWeight: '800' },
  empty: { padding: 26, alignItems: 'center' },
  emptyTitle: {
    fontSize: 17,
    fontWeight: '700',
    color: colors.navy,
    textAlign: 'center',
  },
  help: { marginTop: 8, color: colors.muted, textAlign: 'center' },
  reset: { minHeight: 48, justifyContent: 'center' },
  link: { fontSize: 15, color: colors.primaryDark, fontWeight: '700' },
});
