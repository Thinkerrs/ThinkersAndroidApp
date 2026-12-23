import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { ApiError } from './config';
import { colors } from './theme';

export type Problem = 'offline' | 'private' | 'unavailable' | 'expired';
export function problemFor(error: unknown): Problem {
  if (error instanceof ApiError) {
    if (error.status === 0) return 'offline';
    if (error.status === 403) return 'private';
    if (error.status === 401) return 'expired';
  }
  return 'unavailable';
}

type Result<T> = { key: string; data?: T; problem?: Problem; loading: boolean };
export function useResource<T>(
  key: string,
  read: () => Promise<T>,
  delay = 0,
  enabled = true,
) {
  const [result, setResult] = useState<Result<T>>({ key, loading: true });
  const [revision, setRevision] = useState(0);
  const latest = useRef(read);
  useLayoutEffect(() => {
    latest.current = read;
  }, [read]);
  useEffect(() => {
    if (!enabled) {
      setResult({ key, loading: false });
      return;
    }
    let live = true;
    const load = async () => {
      setResult(previous => ({
        key,
        loading: true,
        data: previous.key === key ? previous.data : undefined,
      }));
      try {
        const data = await latest.current();
        if (data == null) throw new Error('Missing response');
        if (live) setResult({ key, loading: false, data });
      } catch (error) {
        const problem = problemFor(error);
        if (live)
          setResult(prev => ({
            key,
            loading: false,
            problem,
            data:
              prev.key === key &&
              (problem === 'offline' || problem === 'unavailable')
                ? prev.data
                : undefined,
          }));
      }
    };
    if (!delay) load();
    const timer = delay ? setTimeout(load, delay) : null;
    return () => {
      live = false;
      if (timer !== null) clearTimeout(timer);
    };
  }, [key, revision, delay, enabled]);
  const state =
    result.key === key ? result : ({ key, loading: true } as Result<T>);
  return { ...state, retry: () => setRevision(old => old + 1) };
}

type Status = { loading: boolean; problem?: Problem; retry: () => void };
export function RequestState({
  state,
  subject,
}: {
  state: Status;
  subject: string;
}) {
  if (state.loading)
    return (
      <View style={s.panel}>
        <ActivityIndicator color={colors.primary} />
        <Text style={s.note}>Loading {subject}…</Text>
      </View>
    );
  if (!state.problem) return null;
  const message =
    state.problem === 'private'
      ? 'This section is private.'
      : state.problem === 'offline'
      ? 'Unable to connect. Check your internet connection.'
      : state.problem === 'expired'
      ? 'Your session has expired.'
      : 'Unable to load ' + subject + '.';
  return (
    <View style={s.panel}>
      <Text accessibilityRole="alert" style={s.note}>
        {message}
      </Text>
      {state.problem !== 'expired' && state.problem !== 'private' && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={'Retry ' + subject}
          style={s.button}
          onPress={state.retry}
        >
          <Text style={s.action}>Retry</Text>
        </Pressable>
      )}
    </View>
  );
}
const s = StyleSheet.create({
  panel: {
    padding: 12,
    marginVertical: 8,
    alignItems: 'center',
    backgroundColor: colors.surface,
    borderRadius: 12,
  },
  note: { color: colors.navy, fontSize: 14, textAlign: 'center', marginTop: 4 },
  button: { paddingHorizontal: 16, minHeight: 44, justifyContent: 'center' },
  action: { fontWeight: '700', color: colors.primaryDark },
});
