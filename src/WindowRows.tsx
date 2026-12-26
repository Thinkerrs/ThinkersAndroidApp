import React, {
  createContext,
  useContext,
  useLayoutEffect,
  useRef,
  useState,
  useCallback,
} from 'react';
import { AppState, View, useWindowDimensions } from 'react-native';
import type { LayoutChangeEvent } from 'react-native';

export function makeViewport(initialOffset: number) {
  const listeners = new Set<() => void>();
  return {
    offset: initialOffset,
    height: 0,
    top: 0,
    heights: new Map<string, number>(),
    watch(fn: () => void) {
      listeners.add(fn);
      return () => {
        listeners.delete(fn);
      };
    },
    notify() {
      listeners.forEach(fn => fn());
    },
  };
}
export const Viewport = createContext<ReturnType<typeof makeViewport> | null>(
  null,
);
const Pin = createContext<((id: string, on: boolean) => void) | null>(null);
const RowId = createContext('');
// Keep drafts and open dialogs mounted even when the keyboard changes the viewport.
export function useKeepRow(open: boolean) {
  const pin = useContext(Pin),
    id = useContext(RowId);
  useLayoutEffect(() => {
    if (!open || !id || !pin) return;
    pin(id, true);
    return () => pin(id, false);
  }, [pin, id, open]);
}
export function rangeFor(ends: number[], y: number, height: number) {
  let first = 0,
    last = 0;
  while (first < ends.length && ends[first] < y - height) first++;
  last = first;
  while (last < ends.length && (ends[last - 1] || 0) < y + height * 2) last++;
  return { first, last };
}

const space = (size: number, key: string) => (
  <View
    key={key}
    pointerEvents="none"
    importantForAccessibility="no-hide-descendants"
    style={{ height: size }}
  />
);

// A single vertical scroll owner keeps the existing header, page controls,
// pull-to-refresh and route offset. Replace unmounted ranges with measured space.
export function WindowRows<T>({
  rows,
  rowKey,
  onVisibleKeys,
  render,
  estimate = 260,
  initial = 24,
}: {
  rows: readonly T[];
  rowKey: (row: T, index: number) => string;
  onVisibleKeys?: (keys: string[]) => void;
  render: (row: T, index: number) => React.ReactNode;
  estimate?: number;
  initial?: number;
}) {
  const view = useContext(Viewport);
  const { width, fontScale } = useWindowDimensions();
  const ids = rows.map(rowKey);
  const top = useRef<number | undefined>(undefined);
  const pins = useRef(new Map<string, number>());
  const pin = useCallback((id: string, on: boolean) => {
    const n = (pins.current.get(id) || 0) + (on ? 1 : -1);
    if (n > 0) pins.current.set(id, n);
    else pins.current.delete(id);
  }, []);
  const [, renderAgain] = useState(0);
  const [range, setRange] = useState({ first: 0, last: initial });
  const scheduled = useRef<number | undefined>(undefined);
  const heights = view?.heights;
  const cacheKey = (id: string) => width + '/' + fontScale + '/' + id;
  let total = 0;
  const ends = ids.map(id => {
    total += heights?.get(cacheKey(id)) || estimate;
    return total;
  });
  const previousVisible = useRef<string[]>([]);
  const recalc = useRef<() => void>(() => {});
  useLayoutEffect(() => {
    recalc.current = () => {
      if (!view?.height || top.current === undefined) return;
      const y = view.offset - top.current;
      const next = rangeFor(ends, y, view.height);
      // Rows outside the viewport are mounted as a scroll buffer. They must
      // not trigger preview requests or the next page until actually visible.
      if (onVisibleKeys) {
        let start = next.first,
          end = next.last;
        while (start < end && ends[start] <= y) start++;
        while (end > start && (ends[end - 2] || 0) >= y + view.height) end--;
        const visible = ids.slice(start, end);
        const prev = previousVisible.current;
        if (
          prev.length !== visible.length ||
          visible.some((id, i) => id !== prev[i])
        ) {
          previousVisible.current = visible;
          onVisibleKeys(visible);
        }
      }
      if (next.first !== range.first || next.last !== range.last)
        setRange(next);
    };
    recalc.current();
  });
  useLayoutEffect(() => {
    const off = view?.watch(() => recalc.current());
    return () => {
      off?.();
      if (scheduled.current !== undefined)
        cancelAnimationFrame(scheduled.current);
      scheduled.current = undefined;
    };
  }, [view]);
  function measured(id: string, event: LayoutChangeEvent) {
    const h = Math.ceil(event.nativeEvent.layout.height);
    if (!heights || !h || heights.get(cacheKey(id)) === h) return;
    heights.set(cacheKey(id), h);
    if (heights.size > 1500) heights.delete(heights.keys().next().value!);
    if (scheduled.current === undefined)
      scheduled.current = requestAnimationFrame(() => {
        scheduled.current = undefined;
        renderAgain(n => n + 1);
        view?.notify();
      });
  }
  const items: React.ReactNode[] = [];
  let from = 0;
  for (let index = 0; index < rows.length; index++) {
    const id = ids[index];
    if (
      view &&
      (index < range.first || index >= range.last) &&
      !pins.current.has(id)
    )
      continue;
    const start = ends[index - 1] || 0;
    if (start > from) items.push(space(start - from, 'gap-' + index));
    items.push(
      <RowId.Provider key={'item-' + id} value={id}>
        <View collapsable={false} onLayout={event => measured(id, event)}>
          {render(rows[index], index)}
        </View>
      </RowId.Provider>,
    );
    from = ends[index];
  }
  if (total > from) items.push(space(total - from, 'end'));
  return (
    <Pin.Provider value={pin}>
      <View
        onLayout={event => {
          top.current = event.nativeEvent.layout.y;
          recalc.current();
        }}
      >
        {items}
      </View>
    </Pin.Provider>
  );
}

export function intersects(top: number, height: number, y: number, h: number) {
  return h > 0 && y < top + height && y + h > top;
}
// A long post can still be visible after its player has left the screen.
// Check the actual player rectangle, including keyboard and rotation changes.
export function usePlayerViewport() {
  const view = useContext(Viewport);
  const holder = useRef<React.ElementRef<typeof View>>(null);
  const [visible, setVisible] = useState(!view?.height);
  const [active, setActive] = useState(AppState.currentState !== 'background');
  const generation = useRef(0);
  const check = useCallback(() => {
    if (!view?.height) return;
    const ticket = ++generation.current;
    holder.current?.measureInWindow((_x, y, _width, h) => {
      if (ticket === generation.current)
        setVisible(intersects(view.top, view.height, y, h));
    });
  }, [view]);
  useLayoutEffect(() => {
    const off = view?.watch(check);
    const state = AppState.addEventListener('change', value => {
      setActive(value === 'active');
      if (value === 'active') check();
    });
    check();
    return () => {
      generation.current += 1;
      off?.();
      state.remove();
    };
  }, [check, view]);
  return { holder, check, visible: visible && active };
}
