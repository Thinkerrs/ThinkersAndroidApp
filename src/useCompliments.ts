import { useEffect, useState, useRef, useCallback } from 'react';
import { addPostComment, getPostComments } from './api';
import type { Compliment } from './api';
import { problemFor, Problem } from './RequestState';
import { useActivity, useComposer } from './postActivity';

type Load = { page: number; depth: number };
type Thread = { rows: Compliment[]; page: number; more: boolean };
const empty: Thread = { rows: [], page: 0, more: false };

// The API returns newest pages first, in chronological order within a page.
// Prepend older pages and keep the newer copy when a page boundary moves.
function prepend(older: Compliment[], newer: Compliment[]) {
  const byId = new Map<string, Compliment>();
  for (const row of [...older, ...newer]) {
    if (!row?._id || row.parent_compliment_id) continue;
    byId.set(row._id, row);
  }
  return Array.from(byId.values());
}

export function useCompliments(
  token: string,
  userId: string,
  postId: string,
  total: number,
) {
  const activity = useActivity();
  const [thread, setThread] = useState<Thread>(empty);
  const [loading, setLoading] = useState(true);
  const [failure, setFailure] = useState<{ problem: Problem; request: Load }>();
  const [notice, setNotice] = useState('');
  const { drafts, sending, revision } = useComposer(postId);
  const [parent, setParent] = useState<string>();

  const [sendError, setSendError] = useState('');
  const generation = useRef(0);
  const visiblePages = useRef(1);

  const load = useCallback(
    async (request: Load, existing: Thread = empty) => {
      const version = ++generation.current;
      setLoading(true);
      setFailure(undefined);
      try {
        let rows = existing.rows;
        let more = false;
        let page = request.page;
        let count: number | undefined;
        for (;;) {
          const result = await getPostComments(token, postId, page);
          if (version !== generation.current) return;
          if (
            !Array.isArray(result?.compliments) ||
            (result.pagination?.page != null && result.pagination.page !== page)
          )
            throw new Error('Invalid compliment page.');
          rows = prepend(result.compliments, rows);
          count = result.pagination?.total ?? count;
          more =
            result.pagination?.hasNextPage ?? result.compliments.length === 20;
          if (!more || page >= request.depth) break;
          page++;
        }
        visiblePages.current = page;
        setThread({ page, rows, more });
        setNotice('');
        if (typeof count === 'number') activity.total(postId, count);
        else if (!more) activity.total(postId, rows.length);
      } catch (error) {
        if (version !== generation.current) return;
        const problem = problemFor(error);
        if (problem === 'expired' || problem === 'private') setThread(empty);
        setFailure({ problem, request });
      } finally {
        if (version === generation.current) setLoading(false);
      }
    },
    [token, postId, activity],
  );

  const cancel = useCallback(() => {
    generation.current += 1;
  }, []);
  useEffect(() => {
    load({ page: 1, depth: visiblePages.current });
    return cancel;
  }, [load, cancel, revision]);

  const key = parent || 'root';
  const value = drafts[key] || '';
  const text = value.trim();
  const canSend =
    !loading && !sending && !failure && !!text && text.length <= 1000;
  function edit(next: string) {
    if (sending) return;
    activity.editDraft(postId, key, next);
    setSendError('');
  }
  function replyTo(id?: string) {
    if (sending) return;
    if (id && !thread.rows.some(row => row._id === id)) return;
    setParent(id);
    setSendError('');
  }
  async function submit() {
    if (!canSend || !activity.beginSend(postId)) return;
    setSendError('');
    const version = generation.current;
    try {
      const result = await addPostComment(token, userId, postId, text, parent);
      if (result?.status !== 'success')
        throw new Error('The post was not confirmed. Please try again.');
      if (!parent) activity.total(postId, total + 1);
      if (version === generation.current) {
        setParent(undefined);
        setNotice(parent ? 'Reply sent.' : 'Compliment sent.');
        // POST returns only an acknowledgement. Reload the visible range to
        // obtain server IDs, author details, reply order and the exact total.
        visiblePages.current = Math.max(
          1,
          thread.page,
          Math.ceil((thread.rows.length + (parent ? 0 : 1)) / 20),
        );
      }
      activity.endSend(postId, key);
    } catch (error) {
      activity.endSend(postId);
      if (version === generation.current)
        setSendError(
          error instanceof Error
            ? error.message
            : 'Unable to send. Please try again.',
        );
    }
  }
  function older() {
    if (loading || sending || failure || !thread.more) return;
    const page = thread.page + 1;
    load({ page, depth: page }, thread);
  }
  function retry() {
    if (failure)
      load(failure.request, failure.request.page === 1 ? empty : thread);
  }
  return {
    thread,
    loading,
    problem: failure?.problem,
    notice,
    sendError,
    parent,
    value,
    edit,
    canSend,
    sending,
    replyTo,
    submit,
    older,
    retry,
    refresh: () => {
      if (!loading && !sending && !parent)
        load({ page: 1, depth: visiblePages.current });
    },
  };
}
