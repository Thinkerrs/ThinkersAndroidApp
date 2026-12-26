import React, { useMemo } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import type { Message } from './api';
import { messageTime } from './conversationOrder';
import { colors } from './theme';

export function conversationTimes(
  timestamp?: string,
  previous?: string,
  now = new Date(),
) {
  const at = messageTime(timestamp);
  if (!at) return {};
  const date = new Date(at);
  const time = date.toLocaleTimeString(undefined, {
    hour: 'numeric',
    minute: '2-digit',
  });
  if (
    previous &&
    messageTime(previous) &&
    new Date(previous).toDateString() === date.toDateString()
  )
    return { time };
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  const day =
    date.toDateString() === now.toDateString()
      ? 'Today'
      : date.toDateString() === yesterday.toDateString()
      ? 'Yesterday'
      : date.toLocaleDateString(undefined, {
          day: 'numeric',
          month: 'short',
          year: 'numeric',
        });
  return { time, day };
}

export function MessageBubble({
  message,
  previous,
  mine,
  children,
}: {
  message: Message;
  previous?: Message;
  mine: boolean;
  children: React.ReactNode;
}) {
  const { timestamp, isRead, fileUrl } = message;
  const today = new Date().setHours(0, 0, 0, 0);
  const { day, time } = useMemo(
    () => conversationTimes(timestamp, previous?.timestamp, new Date(today)),
    [timestamp, previous?.timestamp, today],
  );
  const together = previous?.sender === message.sender && !day;
  const status = isRead ? 'Read' : 'Sent';
  return (
    <View>
      {day && (
        <View style={s.divider}>
          <View style={s.rule} />
          <Text accessibilityRole="header" style={s.day}>
            {day}
          </Text>
          <View style={s.rule} />
        </View>
      )}
      <View
        style={[
          s.bubble,
          mine ? s.outgoing : s.incoming,
          !!fileUrl && s.attachment,
          together && s.together,
        ]}
      >
        {children}
        {(!!time || mine) && (
          <View style={s.info}>
            {!!time && <Text style={s.time}>{time}</Text>}
            {mine && (
              <View accessible accessibilityLabel={status} style={s.receipt}>
                <Text style={[s.time, isRead && s.read]}>{status}</Text>
                <Text
                  importantForAccessibility="no"
                  style={[s.tick, isRead && s.read]}
                >
                  {isRead ? '✓✓' : '✓'}
                </Text>
              </View>
            )}
          </View>
        )}
      </View>
    </View>
  );
}

export function ChatActivity({
  typing,
  recipient,
  away,
  unread,
  onLatest,
}: {
  typing: boolean;
  recipient: string;
  away: boolean;
  unread: boolean;
  onLatest: () => void;
}) {
  if (!typing && !away) return null;
  return (
    <View style={s.activity}>
      <View style={s.status}>
        {typing && (
          <Text
            accessibilityLiveRegion="polite"
            numberOfLines={1}
            ellipsizeMode="middle"
            style={s.typing}
          >
            {recipient} is typing…
          </Text>
        )}
      </View>
      {away && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Jump to latest"
          accessibilityHint={unread ? 'New messages' : undefined}
          style={s.jump}
          onPress={onLatest}
        >
          <Text style={s.action} accessibilityLiveRegion="polite">
            {unread ? 'New messages' : 'Jump to latest'} ↓
          </Text>
        </Pressable>
      )}
    </View>
  );
}

const s = StyleSheet.create({
  divider: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 8,
    marginBottom: 4,
    gap: 12,
  },
  day: {
    color: '#505F74',
    fontSize: 12,
    fontWeight: '600',
    textAlign: 'center',
    flexShrink: 1,
  },
  rule: { height: 1, flex: 1, backgroundColor: '#DFE3ED' },
  bubble: {
    maxWidth: '86%',
    borderRadius: 18,
    paddingHorizontal: 13,
    paddingTop: 9,
    paddingBottom: 7,
    borderWidth: 1,
    marginTop: 10,
    marginBottom: 2,
  },
  together: { marginTop: 2 },
  outgoing: {
    alignSelf: 'flex-end',
    borderBottomRightRadius: 5,
    backgroundColor: '#E9EBFF',
    borderColor: '#DADFFF',
  },
  incoming: {
    alignSelf: 'flex-start',
    borderBottomLeftRadius: 5,
    backgroundColor: colors.surface,
    borderColor: colors.border,
  },
  attachment: { width: '86%' },
  info: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
    marginTop: 4,
  },
  time: { color: '#505F74', fontSize: 11, lineHeight: 16 },
  receipt: { flexDirection: 'row-reverse', alignItems: 'center', gap: 4 },
  tick: {
    color: '#505F74',
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: -2,
    lineHeight: 16,
  },
  read: { color: '#3945B7', fontWeight: '600' },
  activity: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: 5,
  },
  status: { flex: 1 },
  typing: {
    fontWeight: '500',
    fontSize: 13,
    color: colors.primaryDark,
    paddingVertical: 3,
  },
  jump: {
    minHeight: 44,
    maxWidth: '70%',
    justifyContent: 'center',
    backgroundColor: '#ECEEFF',
    borderRadius: 22,
    paddingHorizontal: 16,
  },
  action: { color: '#3945B7', fontSize: 13, fontWeight: '700' },
});
