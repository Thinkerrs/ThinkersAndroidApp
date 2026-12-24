import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { getMessageContacts, getMessages, sendMessage } from './api';
import type { Message } from './api';

import { problemFor } from './RequestState';
import { hasNext, uniqueRows, useRoutePages } from './usePages';
import { useRouteState } from './navigation';

type Thread = {
  messages: Message[];
  draft: string;
  sending: boolean;
  sendError?: string;
  historyError?: boolean;
  private?: boolean;
  page?: number;
  hasOlder?: boolean;
  failedPage?: number;
  loading?: boolean;
};

const empty: Thread = { messages: [], draft: '', sending: false };

export function useMessageThreads(token: string, userId: string) {
  const contactState = useRoutePages(
    userId,
    async page => {
      const result = await getMessageContacts(token, page);
      return { rows: result.contacts, pagination: result.pagination };
    },
    contact => contact.id,
    { keepDepthOnRefresh: true },
  );
  const contacts = contactState.data || [];
  const [choice, setSelected] = useRouteState<string | undefined>(
    'contact',
    undefined,
  );
  const current =
    contacts.find(contact => contact.id === choice) ||
    (!choice ? contacts[0] : undefined);
  const selected = current?.id;
  const [threads, setThreads] = useState<Record<string, Thread>>({});
  const history = useRef(0);
  const reading = useRef(false);
  const pending = useRef(new Set<string>());
  const thread = selected ? threads[selected] || empty : empty;

  // Resolve each update against its own thread, including sends that finish
  // after the user has switched to another conversation.
  function update(id: string, change: (state: Thread) => Thread) {
    setThreads(prev => ({ ...prev, [id]: change(prev[id] || empty) }));
  }

  const read = useCallback(
    async (id: string, page: number) => {
      if (pending.current.has(id) || (page > 1 && reading.current)) return;
      const ticket = ++history.current;
      reading.current = true;
      update(id, prev => ({ ...prev, loading: true, historyError: false }));
      try {
        const response = await getMessages(token, userId, id, page);
        if (ticket !== history.current) return;
        if (!Array.isArray(response.messages)) throw Error('Missing messages');
        const hasOlder = hasNext(
          response.pagination,
          page,
          response.messages.length,
          50,
        );
        // The server returns each page oldest first, starting with the newest page.
        update(id, prev => ({
          ...prev,
          loading: false,
          private: false,
          failedPage: undefined,
          page,
          hasOlder,
          messages: uniqueRows(
            [...response.messages, ...(page === 1 ? [] : prev.messages)],
            message => message._id,
          ),
        }));
      } catch (error) {
        if (ticket !== history.current) return;
        const problem = problemFor(error);
        const hidden = problem === 'private' || problem === 'expired';
        update(id, prev => ({
          ...prev,
          loading: false,
          historyError: !hidden,
          failedPage: page,
          private: hidden,
          hasOlder: false,
          messages: hidden ? [] : prev.messages,
        }));
      } finally {
        if (ticket === history.current) reading.current = false;
      }
    },
    [token, userId],
  );

  const cancelHistory = useCallback(() => {
    history.current++;
    reading.current = false;
  }, []);
  useLayoutEffect(() => {
    if (selected) read(selected, 1);
    return cancelHistory;
  }, [selected, read, cancelHistory]);

  function edit(text: string) {
    if (!selected || pending.current.has(selected)) return;
    update(selected, prev => ({ ...prev, draft: text, sendError: undefined }));
  }

  const canSend =
    !!current &&
    !thread.private &&
    !!thread.draft.trim() &&
    !thread.sending &&
    !thread.loading;
  async function send() {
    if (!canSend || !current || pending.current.has(current.id)) return;
    const receiver = current.id;
    const text = thread.draft.trim();
    pending.current.add(receiver);
    update(receiver, prev => ({
      ...prev,
      sending: true,
      sendError: undefined,
    }));
    try {
      const result = await sendMessage(token, userId, receiver, text);
      if (result?.status !== 'success')
        throw new Error(result?.message || 'Delivery was not confirmed.');
      update(receiver, prev => ({
        ...prev,
        sending: false,
        draft: '',
        messages: [...prev.messages, { sender: userId, receiver, text }],
      }));
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : 'Check your connection and retry.';
      update(receiver, prev => ({
        ...prev,
        sending: false,
        sendError: message,
      }));
    } finally {
      pending.current.delete(receiver);
    }
  }
  return {
    contactState,
    contacts,
    current,
    thread,
    canSend,
    select: setSelected,
    edit,
    send,
    reload: () => {
      if (selected) read(selected, thread.failedPage || 1);
    },
    older: () => {
      if (selected && thread.hasOlder) read(selected, (thread.page || 1) + 1);
    },
    refresh: () => {
      contactState.refresh();
      if (selected) read(selected, 1);
    },
  };
}
