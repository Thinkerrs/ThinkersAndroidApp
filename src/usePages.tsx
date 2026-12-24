import React, { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text } from 'react-native';
import type { PageInfo } from './api';
import { problemFor, Problem } from './RequestState';
import { useRouteState } from './navigation';
import { colors } from './theme';

type Page<T> = { rows: T[]; pagination?: PageInfo; accept?: () => void };
type State<T> = {
  key: string;
  data?: T[];
  loading: boolean;
  page: number;
  hasMore: boolean;
  refreshing?: boolean;
  problem?: Problem;
  revision: number;
};
type Options = {
  delay?: number;
  enabled?: boolean;
  size?: number;
  keepDepthOnRefresh?: boolean;
};
type Bookmark = { key: string; depth: number };

export function hasNext(
  info: PageInfo | undefined,
  page: number,
  count: number,
  size: number,
) {
  if (info?.page != null && info.page !== page)
    throw Error('Wrong result page');
  if (info?.hasNextPage != null) return info.hasNextPage;
  if (info?.total != null) return page * (info.limit || size) < info.total;
  return count === (info?.limit || size);
}

export function uniqueRows<T>(rows: T[], id: (row: T) => string | undefined) {
  const seen = new Set<string>();
  return rows.filter(row => {
    const value = id(row);
    if (!value) return true;
    if (seen.has(value)) return false;
    seen.add(value);
    return true;
  });
}

// Back navigation restores how far the user got. Re-read permissions and rows
// rather than keeping a second copy of potentially private results on the stack.
export function useRoutePages<T>(
  key: string,
  read: (page: number) => Promise<Page<T>>,
  id: (row: T) => string | undefined,
  options: Options = {},
) {
  const [bookmark, save] = useRouteState<Bookmark>('pages', { key, depth: 1 });
  return usePages(key, read, id, options, { bookmark, save });
}

export function usePages<T>(
  key: string,
  read: (page: number) => Promise<Page<T>>,
  id: (row: T) => string | undefined,
  {
    delay = 0,
    enabled = true,
    size = 20,
    keepDepthOnRefresh = false,
  }: Options = {},
  route?: { bookmark: Bookmark; save: (value: Bookmark) => void },
) {
  function blank(): State<T> {
    return { key, loading: enabled, page: 0, hasMore: false, revision: 0 };
  }
  const [result, setResult] = useState(blank);
  const latest = useRef({ read, id, route });
  const generation = useRef(0);
  const current = useRef(result);
  const retryPage = useRef(1);
  useLayoutEffect(() => {
    latest.current = { read, id, route };
  });
  const load = useCallback(
    async (start: number, depth = start) => {
      const ticket = ++generation.current;
      function update(state: State<T>) {
        current.current = state;
        setResult(state);
      }
      update({
        ...current.current,
        loading: true,
        refreshing: start === 1 && !!current.current.data,
        problem: undefined,
      });
      for (let page = start; page <= depth; page++) {
        const { read: fetchPage, id: identify, route: entry } = latest.current;
        try {
          const response = await fetchPage(page);
          if (ticket !== generation.current) return;
          if (!Array.isArray(response.rows)) throw Error('Missing results');
          const hasMore = hasNext(
            response.pagination,
            page,
            response.rows.length,
            size,
          );
          const previous = current.current;
          const data = uniqueRows(
            page === 1
              ? response.rows
              : [...(previous.data || []), ...response.rows],
            identify,
          );
          response.accept?.();
          entry?.save({ key, depth: page });
          update({
            key,
            page,
            data,
            hasMore,
            loading: hasMore && page < depth,
            revision: previous.revision + Number(page === 1),
          });
          if (!hasMore) break;
        } catch (error) {
          if (ticket !== generation.current) return;
          const problem = problemFor(error);
          const hidden = problem === 'private' || problem === 'expired';
          retryPage.current = hidden ? 1 : page;
          if (hidden) entry?.save({ key, depth: 1 });
          update({
            ...current.current,
            problem,
            loading: false,
            refreshing: false,
            hasMore: false,
            data: hidden ? undefined : current.current.data,
          });
          break;
        }
      }
    },
    [key, size],
  );
  const invalidate = useCallback(() => {
    generation.current++;
  }, []);
  useLayoutEffect(() => {
    const { bookmark } = latest.current.route || {};
    const depth = bookmark?.key === key ? bookmark.depth : 1;
    const state: State<T> = {
      key,
      loading: enabled,
      page: 0,
      hasMore: false,
      revision: 0,
    };
    current.current = state;
    setResult(state);
    const ticket = ++generation.current;
    const start = () => {
      if (ticket === generation.current) load(1, depth);
    };
    const timer = enabled && delay ? setTimeout(start, delay) : undefined;
    if (enabled && !delay) start();
    return () => {
      invalidate();
      if (timer !== undefined) clearTimeout(timer);
    };
  }, [key, delay, enabled, load, invalidate]);
  const state = result.key === key ? result : blank();
  return {
    ...state,
    refresh: () => {
      if (enabled)
        load(1, keepDepthOnRefresh ? Math.max(1, current.current.page) : 1);
    },
    more: () => {
      const prev = current.current;
      if (prev.hasMore && !prev.loading) load(prev.page + 1);
    },
    retry: () => {
      if (!current.current.loading) load(retryPage.current);
    },
  };
}

export function More({
  list,
  label,
}: {
  list: { loading: boolean; hasMore: boolean; more: () => void };
  label: string;
}) {
  if (list.loading || !list.hasMore) return null;
  return (
    <Pressable
      style={styles.more}
      accessibilityRole="button"
      onPress={list.more}
    >
      <Text style={styles.label}>{label}</Text>
    </Pressable>
  );
}
const styles = StyleSheet.create({
  more: {
    minHeight: 48,
    marginVertical: 8,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surface,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.border,
  },
  label: { fontSize: 15, fontWeight: '700', color: colors.primaryDark },
});
