import { useLayoutEffect } from 'react';
import { NativeModules } from 'react-native';
import type { Screen } from './types';

export const labels = {
  feed: 'Feed load',
  network: 'API response',
  request: 'Failed request',
  write: 'Failed write',
  media: 'Media error',
  javascript: 'JavaScript error',
  crash: 'App crash',
  native: 'Native crash',
  anr: 'App not responding',
};
type Route = Screen | 'login' | 'startup';
type Event = keyof typeof labels;
type Summary = {
  build: string;
  route: Route;
  event: Event;
  count: number;
  average: number;
  peak: number;
};
export type Report = { build: string; rows: Summary[] };
type Bridge = {
  metric: (event: Event, duration: number, screen: Route) => void;
  route: (screen: Route) => void;
  report: () => Promise<Report>;
  clear: () => Promise<boolean>;
};
const bridge = NativeModules.ThinkerHealth as Bridge | undefined;
let active: Route = 'startup';
export function useDiagnosticScreen(screen?: Route) {
  useLayoutEffect(() => {
    if (screen) {
      active = screen;
      bridge?.route(screen);
    }
  }, [screen]);
}
export function metric(event: Event, elapsed = 0, screen = active) {
  try {
    bridge?.metric(
      event,
      Number.isFinite(elapsed) ? Math.round(Math.max(0, elapsed)) : 0,
      screen,
    );
  } catch {
    /* Keep diagnostics independent from the operation. */
  }
}
export async function measure<T>(
  event: 'feed' | 'network',
  operation: () => Promise<T>,
  write = false,
) {
  const screen = active;
  const start = Date.now();
  try {
    return await operation();
  } catch (error) {
    if (event === 'network') {
      metric('request', 0, screen);
      if (write) metric('write', 0, screen);
    }
    throw error;
  } finally {
    metric(event, Date.now() - start, screen);
  }
}
export async function report(clear = false) {
  if (!bridge) throw Error('Diagnostics are unavailable on this device.');
  if (clear) await bridge.clear();
  return bridge.report();
}
// Keep the runtime's exception handling and crash behavior. The native handler
// records fatal JavaScript exceptions. Only count nonfatal reports here.
export function registerDiagnostics() {
  type Handler = (error: Error, fatal?: boolean) => void;
  const errors = (
    globalThis as typeof globalThis & {
      ErrorUtils?: {
        getGlobalHandler: () => Handler;
        setGlobalHandler: (fn: Handler) => void;
      };
    }
  ).ErrorUtils;
  const previous = errors?.getGlobalHandler?.();
  if (errors && previous)
    errors.setGlobalHandler((error, fatal) => {
      if (!fatal) metric('javascript');
      previous(error, fatal);
    });
}
