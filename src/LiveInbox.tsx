import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import {
  AppState,
  Linking,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import type { Socket } from 'socket.io-client';
import { markMessagesRead, markAlertRead, unreadMessages } from './api';
import type { Message, Contact } from './api';
import type { Screen } from './types';
import {
  alertsEnabled,
  unreadActivity,
  updateAlerts,
  total,
} from './inboxAlerts';
import { colors } from './theme';

export type OpenRoute = (
  screen: Screen,
  userId?: string,
  section?: string,
  contact?: Contact,
) => void;
type Props = {
  socket?: Socket;
  token: string;
  userId: string;
  go: OpenRoute;
  screen: Screen;
  children: React.ReactNode;
};
type Notice = { kind: 'notifications' | 'messages'; sender?: string };
type Listener = (row: Message, peer: string) => void;
export function participant(row: Message, userId: string) {
  if (
    !row ||
    typeof row.sender !== 'string' ||
    typeof row.receiver !== 'string' ||
    row.sender === row.receiver
  )
    return;
  return row.sender === userId
    ? row.receiver
    : row.receiver === userId
    ? row.sender
    : undefined;
}
export function messageKey(row: Message) {
  return (
    row._id ||
    (row.fileUrl
      ? 'file:' + row.fileUrl.split('?')[0]
      : row.timestamp
      ? JSON.stringify([row.sender, row.receiver, row.timestamp, row.text])
      : undefined)
  );
}
function useInbox({ socket, userId, token, go, screen }: Props) {
  const [active, setActive] = useState(AppState.currentState !== 'background');
  const [online, setOnline] = useState<Record<string, boolean>>({});
  const [snapshot, setSnapshot] = useState(false);
  const [ready, setReady] = useState(!!socket?.connected);
  const [unread, setUnread] = useState<Record<string, number>>();
  const [count, setCount] = useState(0);
  const [readIds, setReadIds] = useState(new Set<string>());
  const [sync, setSync] = useState(0);
  const [contactRevision, refreshContacts] = useState(0);
  const [alertsVersion, updateVersion] = useState(0);
  const [notice, setNotice] = useState<Notice>();
  const [typing, setTyping] = useState('');
  const peer = useRef<string | undefined>(undefined);
  const foreground = useRef(active);
  const listeners = useRef(new Set<Listener>());
  const route = useRef({ go, screen });
  const messageTicket = useRef(0);
  const alertTicket = useRef(0);
  const recent = useRef(new Set<string>());
  const lastCounts = useRef<Record<string, number> | undefined>(undefined);
  const checking = useRef(false);
  // A delayed WebSocket echo can follow a successful REST reconciliation.
  // Record both sources in one bounded, session-local set.
  const rememberMessage = useCallback((row: Message) => {
    const key = messageKey(row);
    if (!key) return true;
    const ids = recent.current;
    if (ids.has(key)) return false;
    ids.add(key);
    if (ids.size > 1000) ids.delete(ids.values().next().value!);
    return true;
  }, []);
  const livePeer = useCallback((id?: string) => {
    peer.current = id;
    setTyping('');
  }, []);
  const subscribe = useCallback((listener: Listener) => {
    const set = listeners.current;
    set.add(listener);
    return () => {
      set.delete(listener);
    };
  }, []);
  useLayoutEffect(() => {
    route.current = { go, screen };
  });
  const refreshChats = useCallback(
    async (backgroundCheck = false) => {
      if (backgroundCheck && (checking.current || !foreground.current)) return;
      const ticket = ++messageTicket.current;
      checking.current = true;
      try {
        const counts = await unreadMessages(token, userId);
        if (ticket === messageTicket.current && foreground.current) {
          const previous = lastCounts.current;
          lastCounts.current = counts;
          // Do not replay old unread messages at sign-in. Socket events update
          // this baseline first so a count refresh cannot announce them twice.
          if (previous) {
            const sender = Object.keys(counts).find(
              id => id !== peer.current && counts[id] > (previous[id] || 0),
            );
            if (sender) {
              setNotice({ kind: 'messages', sender });
              // REST-only arrivals have no socket timestamp. Refresh metadata
              // without opening another thread or marking it read.
              refreshContacts(n => n + 1);
            } else
              setNotice(current =>
                current?.sender && !counts[current.sender]
                  ? undefined
                  : current,
              );
            if (
              backgroundCheck &&
              Object.keys(previous).length === Object.keys(counts).length &&
              Object.keys(counts).every(id => previous[id] === counts[id])
            )
              return;
          }
          setUnread(counts);
          updateAlerts(userId, total(counts), -1, '');
        }
      } catch {
        /* Use the last acknowledged counts until the next sync. */
      } finally {
        if (ticket === messageTicket.current) checking.current = false;
      }
    },
    [userId, token],
  );

  // Some sends are saved over REST and have no socket broadcast. Only
  // reconcile counts while foregrounded. Never fetch another chat's text.
  useEffect(() => {
    if (!active) return;
    const timer = setInterval(
      () => {
        refreshChats(true);
      },
      ready ? 12000 : 5000,
    );
    return () => clearInterval(timer);
  }, [active, ready, refreshChats]);
  const refreshAlerts = useCallback(async () => {
    const ticket = ++alertTicket.current;
    try {
      const activity = await unreadActivity(token, userId);
      if (ticket === alertTicket.current) {
        setCount(activity.count);
        updateAlerts(userId, -1, activity.count, activity.latest);
      }
    } catch {
      /* A failed badge read must not clear existing activity. */
    }
  }, [userId, token]);
  const confirmMessages = useCallback(
    async (sender: string) => {
      if (!foreground.current || peer.current !== sender) return;
      const start = messageTicket.current;
      await markMessagesRead(token, userId, sender);
      if (start !== messageTicket.current) {
        refreshChats();
        return;
      }
      messageTicket.current++;
      checking.current = false;
      lastCounts.current = { ...lastCounts.current, [sender]: 0 };
      setUnread(old => ({ ...old, [sender]: 0 }));
      setNotice(old => (old?.sender === sender ? undefined : old));
      refreshChats();
    },
    [token, userId, refreshChats],
  );
  const confirmAlert = useCallback(
    async (id: string) => {
      await markAlertRead(token, userId, id);
      alertTicket.current++;
      setReadIds(old => new Set(old).add(id));
      setCount(old => Math.max(0, old - 1));
      refreshAlerts();
    },
    [userId, token, refreshAlerts],
  );
  useEffect(() => {
    let live = true;
    alertsEnabled(userId).catch(() => false);
    refreshChats();
    refreshAlerts();
    const open = (url?: string | null) => {
      if (!live || !url) return;
      if (url === 'thinkersocial-inbox://notifications')
        route.current.go('notifications');
      if (url === 'thinkersocial-inbox://messages')
        route.current.go('messages');
    };
    Linking.getInitialURL?.()
      ?.then(open)
      .catch(() => undefined);
    const link = Linking.addEventListener('url', event => open(event.url));
    function cancelBadges() {
      messageTicket.current += 1;
      alertTicket.current += 1;
    }
    return () => {
      live = false;
      link?.remove();
      cancelBadges();
    };
  }, [userId, refreshChats, refreshAlerts]);
  useEffect(() => {
    if (!socket) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const connected = () => {
      if (!foreground.current) return;
      setReady(true);
      setSync(n => n + 1);
      refreshChats();
      refreshAlerts();
    };
    const disconnected = () => {
      setSnapshot(false);
      setReady(false);
      setOnline({});
      setTyping('');
      if (timer) clearTimeout(timer);
    };
    const all = (people: { id: string }[]) => {
      if (!foreground.current || !Array.isArray(people)) return;
      setSnapshot(true);
      setOnline(
        Object.fromEntries(people.filter(p => p?.id).map(p => [p.id, true])),
      );
    };
    const presence = (value: { userId: string; isOnline: boolean }) => {
      if (
        foreground.current &&
        value?.userId &&
        typeof value.isOnline === 'boolean'
      )
        setOnline(prev => ({ ...prev, [value.userId]: value.isOnline }));
    };
    const typingEvent = (value: {
      userId: string;
      receiverId: string;
      isTyping: boolean;
    }) => {
      if (
        !foreground.current ||
        value?.receiverId !== userId ||
        value.userId !== peer.current
      )
        return;
      if (timer) clearTimeout(timer);
      setTyping(value.isTyping ? value.userId : '');
      if (value.isTyping) timer = setTimeout(() => setTyping(''), 5000);
    };
    const message = (row: Message) => {
      const sender = participant(row, userId);
      if (!foreground.current || !sender || (!row.text && !row.fileUrl)) return;
      if (!rememberMessage(row)) return;
      if (row.receiver === userId) {
        if (!row.isRead) {
          messageTicket.current++;
          checking.current = false;
          const previous = lastCounts.current;
          const next = { ...previous, [sender]: (previous?.[sender] || 0) + 1 };
          lastCounts.current = next;
          setUnread(next);
          if (peer.current !== sender) {
            setNotice({ kind: 'messages', sender });
            if (!previous) refreshChats();
          } else setTyping('');
        }
      }
      for (const receive of listeners.current) receive(row, sender);
    };
    const notification = () => {
      if (!foreground.current) return;
      updateVersion(v => v + 1);
      refreshAlerts();
      if (route.current.screen !== 'notifications')
        setNotice({ kind: 'notifications' });
    };
    socket.on('connect', connected);
    socket.on('disconnect', disconnected);
    socket.on('connect_error', disconnected);
    socket.on('onlineUsers', all);
    socket.on('presenceChanged', presence);
    socket.on('userTyping', typingEvent);
    socket.on('newMessage', message);
    socket.on('newFile', message);
    socket.on('newNotification', notification);
    if (socket.connected) {
      setReady(true);
      socket.emit('getOnlineUsers');
    }
    if (!foreground.current) socket.disconnect();
    const sub = AppState.addEventListener('change', state => {
      if (state === 'inactive') return;
      const next = state === 'active';
      if (next === foreground.current) return;
      foreground.current = next;
      setActive(next);
      if (next) {
        setSync(n => n + 1);
        refreshChats();
        refreshAlerts();
        if (!socket.connected) socket.connect?.();
      } else {
        setNotice(undefined);
        disconnected();
        socket.disconnect();
      }
    });
    return () => {
      sub.remove();
      if (timer) clearTimeout(timer);
      socket.off?.('connect', connected);
      socket.off?.('disconnect', disconnected);
      socket.off?.('connect_error', disconnected);
      socket.off?.('onlineUsers', all);
      socket.off?.('presenceChanged', presence);
      socket.off?.('userTyping', typingEvent);
      socket.off?.('newMessage', message);
      socket.off?.('newFile', message);
      socket.off?.('newNotification', notification);
    };
  }, [socket, refreshAlerts, refreshChats, userId, rememberMessage]);
  useEffect(() => {
    if (!notice) return;
    const timeout = setTimeout(() => setNotice(undefined), 6500);
    return () => clearTimeout(timeout);
  }, [notice]);
  return {
    snapshot,
    userId,
    socket,
    active,
    ready,
    online,
    typing,
    unread,
    count,
    readIds,
    notice,
    setNotice,
    go,
    subscribe,
    livePeer,
    rememberMessage,
    sync,
    contactRevision,
    alertsVersion,
    confirmMessages,
    confirmAlert,
    refreshChats,
    refreshAlerts,
  };
}
const Inbox = createContext<ReturnType<typeof useInbox> | null>(null);
export function InboxProvider(props: Props) {
  const value = useInbox(props);
  return <Inbox.Provider value={value}>{props.children}</Inbox.Provider>;
}
export function useInboxState() {
  const state = useContext(Inbox);
  if (!state) throw Error('Missing signed-in inbox');
  return state;
}
export function ForegroundNotice() {
  const { notice, setNotice, go } = useInboxState();
  if (!notice) return null;
  return (
    <View style={styles.banner}>
      <Pressable
        accessibilityRole="button"
        style={styles.open}
        onPress={() => {
          setNotice(undefined);
          go(notice.kind, notice.sender);
        }}
      >
        <Text accessibilityLiveRegion="polite" style={styles.text}>
          {notice.kind === 'messages'
            ? 'New message · Open chat'
            : 'New activity · View alerts'}
        </Text>
      </Pressable>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Dismiss alert"
        style={styles.close}
        onPress={() => setNotice(undefined)}
      >
        <Text style={styles.text}>×</Text>
      </Pressable>
    </View>
  );
}
export function Badge({ messages = false }: { messages?: boolean }) {
  const { unread, count } = useInboxState();
  const n = messages ? total(unread || {}) : count;
  if (!n) return null;
  return (
    <View pointerEvents="none" style={styles.badge}>
      <Text
        style={styles.number}
        accessibilityLabel={
          n +
          ' unread ' +
          (messages ? 'message' : 'notification') +
          (n === 1 ? '' : 's')
        }
      >
        {n > 99 ? '99+' : n}
      </Text>
    </View>
  );
}
const styles = StyleSheet.create({
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    marginHorizontal: 12,
    borderRadius: 12,
    backgroundColor: colors.primaryDark,
  },
  open: {
    flex: 1,
    paddingHorizontal: 16,
    minHeight: 44,
    justifyContent: 'center',
  },
  text: { fontSize: 15, fontWeight: '700', color: colors.surface },
  close: {
    alignItems: 'center',
    justifyContent: 'center',
    width: 46,
    height: 46,
  },
  badge: {
    position: 'absolute',
    right: 0,
    top: 0,
    minWidth: 17,
    minHeight: 17,
    paddingHorizontal: 4,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#C52737',
  },
  number: { color: '#fff', fontSize: 10, fontWeight: '800' },
});
