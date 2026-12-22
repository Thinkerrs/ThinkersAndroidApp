import { useEffect, useRef, useState } from 'react';
import { getMessageContacts, getMessages, sendMessage } from './api';
import type { Message } from './api';

type Contact = Awaited<
  ReturnType<typeof getMessageContacts>
>['contacts'][number];
type Thread = {
  messages: Message[];
  draft: string;
  sending: boolean;
  sendError?: string;
  historyError?: boolean;
  loading?: boolean;
};

const empty: Thread = { messages: [], draft: '', sending: false };

export function useMessageThreads(token: string, userId: string) {
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [selected, setSelected] = useState<string>();
  const [threads, setThreads] = useState<Record<string, Thread>>({});
  const [refresh, setRefresh] = useState(0);
  const pending = useRef(new Set<string>());
  const current = contacts.find(contact => contact.id === selected);
  const thread = selected ? threads[selected] || empty : empty;

  useEffect(() => {
    let active = true;
    getMessageContacts(token)
      .then(response => {
        if (!active) return;
        const items = response.contacts || [];
        setContacts(items);
        setSelected(items[0]?.id);
      })
      .catch(() => {
        if (active) setContacts([]);
      });
    return () => {
      active = false;
    };
  }, [token]);

  // Resolve each update against its own thread, including sends that finish
  // after the user has switched to another conversation.
  function update(id: string, change: (state: Thread) => Thread) {
    setThreads(prev => ({ ...prev, [id]: change(prev[id] || empty) }));
  }

  useEffect(() => {
    if (!selected || pending.current.has(selected)) return;
    let active = true;
    update(selected, prev => ({ ...prev, loading: true, historyError: false }));
    getMessages(token, userId, selected)
      .then(response => {
        if (!active) return;
        update(selected, prev => ({
          ...prev,
          loading: false,
          messages: response.messages || [],
        }));
      })
      .catch(() => {
        if (active)
          update(selected, prev => ({
            ...prev,
            loading: false,
            historyError: true,
          }));
      });
    return () => {
      active = false;
    };
  }, [selected, token, userId, refresh]);

  function edit(text: string) {
    if (!selected || pending.current.has(selected)) return;
    update(selected, prev => ({ ...prev, draft: text, sendError: undefined }));
  }

  const canSend =
    !!current && !!thread.draft.trim() && !thread.sending && !thread.loading;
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
    contacts,
    current,
    thread,
    canSend,
    select: setSelected,
    edit,
    send,
    reload: () => setRefresh(n => n + 1),
  };
}
