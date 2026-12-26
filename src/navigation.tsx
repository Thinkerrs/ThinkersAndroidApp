import { Viewport, makeViewport } from './WindowRows';
import type { Contact } from './api';
import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { BackHandler, ScrollView } from 'react-native';
import type { ScrollViewProps } from 'react-native';
import type { Screen } from './types';

type ExitGuard = (leave: () => void) => void;
type Target = {
  screen: Screen;
  userId?: string;
  section?: string;
  contact?: Contact;
};
type Route = Target & {
  id: number;
  values: Map<string, unknown>;
  guard?: ExitGuard;
  onBack?: () => void;
};
const RouteContext = createContext<Route | null>(null);
export const RouteProvider = RouteContext.Provider;

export function useNavigation() {
  const nextId = useRef(0);
  const [stack, setStack] = useState<Route[]>(() => [
    { id: 0, screen: 'home', values: new Map() },
  ]);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const current = stack[stack.length - 1];
  const canGoBack = stack.length > 1;

  const pop = useCallback(
    () => setStack(prev => (prev.length > 1 ? prev.slice(0, -1) : prev)),
    [],
  );
  const back = useCallback(() => {
    if (drawerOpen) {
      setDrawerOpen(false);
      return true;
    }
    if (current.onBack) {
      current.onBack();
      return true;
    }
    if (!canGoBack) return false;
    if (current.guard) current.guard(pop);
    else pop();
    return true;
  }, [drawerOpen, canGoBack, current, pop]);
  useEffect(() => {
    const listener = BackHandler.addEventListener('hardwareBackPress', back);
    return () => listener.remove();
  }, [back]);

  function navigate(
    screen: Screen,
    userId?: string,
    section?: string,
    contact?: Contact,
  ) {
    setDrawerOpen(false);
    if (
      screen === 'messages' &&
      !userId &&
      current.screen === screen &&
      current.onBack
    ) {
      current.onBack();
      return;
    }
    if (
      !(screen === 'messages' && userId) &&
      current.screen === screen &&
      current.userId === userId &&
      current.section === section
    )
      return;
    const go = () => {
      const entry: Route = {
        screen,
        userId,
        section,
        contact,
        id: ++nextId.current,
        values: new Map(),
      };
      setStack(prev => {
        if (screen === 'home') return prev.slice(0, 1);
        const existing = prev.findIndex(
          item =>
            item.screen === screen &&
            item.userId === userId &&
            item.section === section,
        );
        if (existing >= 0 && screen === 'messages' && userId)
          return [...prev.slice(0, existing), entry];
        if (existing >= 0) return prev.slice(0, existing + 1);
        return [...prev, entry];
      });
    };
    if (current.guard) current.guard(go);
    else go();
  }
  return { current, navigate, back, pop, canGoBack, drawerOpen, setDrawerOpen };
}

export function useRouteBack(handler?: () => void) {
  const entry = useContext(RouteContext);
  useLayoutEffect(() => {
    if (!entry || !handler) return;
    entry.onBack = handler;
    return () => {
      delete entry.onBack;
    };
  }, [entry, handler]);
}

export function useExitGuard(guard: ExitGuard) {
  const entry = useContext(RouteContext);
  useLayoutEffect(() => {
    if (!entry) return;
    entry.guard = guard;
    return () => {
      delete entry.guard;
    };
  }, [entry, guard]);
}

// Route state lives only in this signed-in stack. Inactive screens unmount,
// so hidden media, requests and sockets do not keep running behind a profile.
export function useRouteState<T>(key: string, initial: T) {
  const entry = useContext(RouteContext);
  const [value, setValue] = useState<T>(() =>
    entry?.values.has(key) ? (entry.values.get(key) as T) : initial,
  );
  useLayoutEffect(() => {
    entry?.values.set(key, value);
  }, [entry, key, value]);
  return [value, setValue] as const;
}

export function RouteScroll({
  scrollRef,
  offsetKey = 'offset',
  onScroll,
  onContentSizeChange,
  onLayout,
  ...props
}: ScrollViewProps & {
  offsetKey?: string;
  scrollRef?: React.RefObject<React.ElementRef<typeof ScrollView> | null>;
}) {
  const entry = useContext(RouteContext);
  const ownRef = useRef<React.ElementRef<typeof ScrollView>>(null);
  const ref = scrollRef || ownRef;
  const target = useRef(Number(entry?.values.get(offsetKey) || 0));
  const [bounds] = useState(() => makeViewport(target.current));
  const viewport = useRef(0);
  const content = useRef(0);
  function restore() {
    if (
      !target.current ||
      !viewport.current ||
      content.current < viewport.current + target.current - 1
    )
      return;
    ref.current?.scrollTo({ y: target.current, animated: false });
    target.current = 0;
  }
  return (
    <Viewport.Provider value={bounds}>
      <ScrollView
        {...props}
        ref={ref}
        scrollEventThrottle={32}
        onLayout={event => {
          viewport.current = event.nativeEvent.layout.height;
          bounds.height = viewport.current;
          ref.current?.measureInWindow?.((_x, y) => {
            bounds.top = y;
            bounds.notify();
          });
          bounds.notify();
          restore();
          onLayout?.(event);
        }}
        onContentSizeChange={(width, height) => {
          content.current = height;
          restore();
          bounds.notify();
          onContentSizeChange?.(width, height);
        }}
        onScrollBeginDrag={event => {
          target.current = 0;
          props.onScrollBeginDrag?.(event);
        }}
        onScroll={event => {
          if (!target.current)
            entry?.values.set(
              offsetKey,
              Math.max(0, event.nativeEvent.contentOffset.y),
            );
          if (!target.current) {
            bounds.offset = Math.max(0, event.nativeEvent.contentOffset.y);
            bounds.notify();
          }
          onScroll?.(event);
        }}
      />
    </Viewport.Provider>
  );
}
