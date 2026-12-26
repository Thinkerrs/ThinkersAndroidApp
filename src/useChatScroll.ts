import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import type {
  NativeScrollEvent,
  NativeSyntheticEvent,
  ScrollView,
} from 'react-native';
import type { Message } from './api';
import { messageTime } from './conversationOrder';
import { messageKey } from './LiveInbox';

export function chronological(rows: Message[]) {
  // Socket events and REST polling can deliver an earlier message late.
  // When dates are missing preserve the order supplied by the conversation.
  const times = rows.map(row => messageTime(row.timestamp));
  if (
    times.includes(0) ||
    !times.some((time, i) => i > 0 && time < times[i - 1])
  )
    return rows;
  return [...rows].sort(
    (a, b) => messageTime(a.timestamp) - messageTime(b.timestamp),
  );
}

export function useChatScroll(
  peer: string | undefined,
  messages: Message[],
  loading?: boolean,
) {
  const rows = useMemo(() => chronological(messages), [messages]);
  const scrollRef = useRef<React.ElementRef<typeof ScrollView>>(null);
  const following = useRef(true);
  const moving = useRef(false);
  const position = useRef({ height: 0, y: 0 });
  const before = useRef<
    { height: number; y: number; first?: string; last?: string } | undefined
  >(undefined);
  const latest = rows[rows.length - 1];
  const last = latest && messageKey(latest);
  const seen = useRef<string | undefined>(undefined);
  const [away, setAway] = useState(false);
  const first = rows.length ? messageKey(rows[0]) : undefined;
  useLayoutEffect(() => {
    following.current = true;
    moving.current = false;
    position.current = { height: 0, y: 0 };
    before.current = undefined;
    setAway(false);
  }, [peer]);
  useLayoutEffect(() => {
    if (!away) seen.current = last;
  }, [away, last]);

  useLayoutEffect(() => {
    if (!loading && before.current?.first === first) before.current = undefined;
  }, [first, loading]);
  function scrollLatest() {
    if (following.current && rows.length)
      scrollRef.current?.scrollToEnd({ animated: false });
  }
  function jump() {
    before.current = undefined;
    moving.current = false;
    following.current = true;
    setAway(false);
    scrollLatest();
  }
  function track({
    nativeEvent: event,
  }: NativeSyntheticEvent<NativeScrollEvent>) {
    const y = Math.max(0, event.contentOffset.y);
    position.current.y = y;
    if (!moving.current) return;
    const nearEnd =
      event.contentSize.height - y - event.layoutMeasurement.height < 64;
    following.current = nearEnd;
    setAway(!nearEnd);
  }
  function stop(event: NativeSyntheticEvent<NativeScrollEvent>) {
    track(event);
    moving.current = false;
  }
  function begin() {
    before.current = undefined;
    following.current = false;
    moving.current = true;
  }
  function prepend(load: () => void) {
    before.current = { ...position.current, first, last };
    load();
  }
  function resize(_width: number, height: number) {
    position.current.height = height;
    const anchor = before.current;
    if (anchor && first && first !== anchor.first) {
      // WindowRows first lays out estimated gaps, then measures the new rows.
      // Correct each pass until the user scrolls or a new message arrives.
      if (anchor.last !== last) {
        before.current = undefined;
        return;
      }

      const y = Math.max(0, anchor.y + height - anchor.height);
      following.current = false;
      setAway(true);
      scrollRef.current?.scrollTo({ y, animated: false });
    } else if (!anchor) scrollLatest();
  }
  return {
    rows,
    away,
    newArrival: away && latest?.sender === peer && last !== seen.current,
    jump,
    prepend,
    scrollProps: {
      scrollRef,
      offsetKey: 'thread:' + peer,
      onScrollBeginDrag: begin,
      onMomentumScrollBegin: begin,
      onScroll: track,
      onScrollEndDrag: stop,
      onMomentumScrollEnd: stop,
      onContentSizeChange: resize,
      onLayout: scrollLatest,
    },
  };
}
