import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { newestMessage, useInboxPreviews } from './inboxPreviews';
import { total } from './inboxAlerts';
import { getMessageContacts, getMessages, getUserDetail } from './api';
import type { Contact, Message } from './api';
import { problemFor, useResource } from './RequestState';
import { messageTime, orderConversations } from './conversationOrder';
import type { InboxFilter } from './conversationOrder';
import { hasNext, useRoutePages, uniqueRows } from './usePages';
import { useChatScroll } from './useChatScroll';
import { useRouteState } from './navigation';
import { useInboxState, participant } from './LiveInbox';
import {
  deliver,
  mergeMessages,
  messageLimit,
  profileUrl,
  shareText,
} from './chatModel';
import { chooseMessageFile, uploadMessage, Cancelled } from './publishing';
import type { Attachment } from './publishing';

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
  pickError?: string;
  file?: Attachment;
  progress?: number;
  share?: string;
  receiptError?: boolean;
  readVersion?: number;
  ackVersion?: number;
};
const noContacts: Contact[] = [];
const empty: Thread = { messages: [], draft: '', sending: false };

export function useMessageThreads(
  token: string,
  userId: string,
  target?: Contact,
  share?: string,
) {
  const live = useInboxState();
  const {
    active,
    ready,
    socket,
    subscribe,
    livePeer,
    rememberMessage,
    confirmMessages,
    sync,
  } = live;
  const contactState = useRoutePages(
    userId,
    async page => {
      const result = await getMessageContacts(token, page);
      return { rows: result.contacts, pagination: result.pagination };
    },
    contact => contact.id,
    { keepDepthOnRefresh: true },
  );
  const [choice, setSelected] = useRouteState<string | undefined>(
    'contact',
    target?.id,
  );
  const [query, setQuery] = useRouteState('contactQuery', '');
  const [filter, setFilter] = useRouteState<InboxFilter>(
    'contactFilter',
    'All',
  );
  const searching = !!query.trim() || filter !== 'All';
  // Only ask for the unpaged directory when a filter must reach unloaded pages.
  // Changing search text doesn't send any names or trigger a request per key.
  const directory = useResource(
    userId + ':' + contactState.revision,
    async () => {
      const result = await getMessageContacts(token, 'all');
      if (!Array.isArray(result.contacts)) throw Error('Missing contacts');
      return uniqueRows(result.contacts, c => c.id);
    },
    0,
    searching && contactState.hasMore,
  );
  const rows = directory.data || contactState.data || noContacts;
  const { cache, rememberPreview, loadPreview } = useInboxPreviews(
    token,
    userId,
  );
  const [activity, setActivity] = useState<Record<string, number>>({});
  const noteActivity = useCallback(
    (id: string, row: Message, liveEvent = false) => {
      const time = messageTime(row.timestamp) || (liveEvent ? Date.now() : 0);
      rememberPreview(id, row, time);
      if (time)
        setActivity(prev =>
          (prev[id] || 0) >= time ? prev : { ...prev, [id]: time },
        );
    },
    [rememberPreview],
  );
  const [fromList, setFromList] = useRouteState('selectedInInbox', false);
  // A refresh may re-order or temporarily replace a page of contacts.
  // Retain the chosen recipient so that draft text never moves to another chat.
  const [remembered, remember] = useRouteState<Contact | undefined>(
    'recipient',
    target,
  );
  const fallback =
    remembered?.id === choice && remembered?.fullName ? remembered : undefined;
  const requested = useResource(
    target?.id || '',
    async () => {
      const user = (await getUserDetail(token, target!.id, userId)).user;
      if (!user) throw Error('Account unavailable');
      return {
        id: target!.id,
        fullName: user.fullName,
        profilePicture: user.profilePicture,
        role: user.user_role || user.role,
      };
    },
    0,
    !!target && !target.fullName && !rows.some(c => c.id === target.id),
  );
  const pinned: Contact | undefined =
    fallback || (target?.fullName ? target : requested.data);
  const { online, snapshot, unread } = live;
  const contacts = useMemo(
    () =>
      orderConversations(
        pinned && !rows.some(c => c.id === pinned.id)
          ? [pinned, ...rows]
          : rows,
        { online, snapshot, ready, unread },
        activity,
      ),
    [pinned, rows, online, snapshot, ready, unread, activity],
  );
  // Only an explicit selection or a targeted profile/notification may open
  // history. A list refresh must never acknowledge a different sender.
  const current = choice ? contacts.find(c => c.id === choice) : undefined;
  const selected = current?.id;
  useEffect(() => {
    if (
      current &&
      (!remembered?.fullName || current.id !== remembered.id) &&
      current.fullName
    )
      remember(current);
  }, [current, remembered, remember]);
  const [usedShare, consumeShare] = useRouteState('usedShare', false);
  // Keep unsent text while a profile or incoming notification temporarily
  // covers this route. No history, files, or texts in flight go on the stack.
  const [drafts] = useRouteState(
    'drafts',
    new Map<string, Pick<Thread, 'draft' | 'share'>>(),
  );
  const [threads, setThreads] = useState<Record<string, Thread>>(() => {
    const initial: Record<string, Thread> = {};
    for (const [id, draft] of drafts) initial[id] = { ...empty, ...draft };
    if (target && share && !usedShare) initial[target.id] = { ...empty, share };
    return initial;
  });
  useLayoutEffect(() => {
    drafts.clear();
    for (const [id, t] of Object.entries(threads)) {
      if ((t.draft || t.share) && (!t.sending || t.file) && !t.private)
        drafts.set(id, { draft: t.draft, share: t.share });
    }
  }, [threads, drafts]);
  useEffect(() => {
    if (share && !usedShare) consumeShare(true);
  }, [share, usedShare, consumeShare]);
  const privatePeers = useMemo(
    () => new Set(Object.keys(threads).filter(id => threads[id].private)),
    [threads],
  );
  const thread = selected ? threads[selected] || empty : empty;
  const timeline = useChatScroll(selected, thread.messages, thread.loading);
  const history = useRef(0);
  const reading = useRef(false);
  const arrivals = useRef<Message[]>([]);
  const pending = useRef(new Set<string>());
  const uploads = useRef(new Map<string, AbortController>());
  const latest = useRef({ contactState, selected, thread });
  useLayoutEffect(() => {
    latest.current = { contactState, selected, thread };
  });
  const update = useCallback((id: string, change: (prev: Thread) => Thread) => {
    setThreads(prev => ({ ...prev, [id]: change(prev[id] || empty) }));
  }, []);

  const read = useCallback(
    async (id: string, page: number) => {
      if (pending.current.has(id) || (page > 1 && reading.current)) return;
      const ticket = ++history.current;
      reading.current = true;
      arrivals.current = [];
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
        const buffered = arrivals.current;
        const pageRows = response.messages.filter(
          row =>
            !row.sender || !row.receiver || participant(row, userId) === id,
        );
        pageRows.forEach(rememberMessage);
        if (page === 1 && pageRows.length)
          noteActivity(id, newestMessage(pageRows));
        update(id, prev => ({
          ...prev,
          loading: false,
          private: false,
          failedPage: undefined,
          page,
          hasOlder,
          messages: mergeMessages(
            pageRows,
            page === 1 ? [] : prev.messages,
            buffered,
          ),
          readVersion: (prev.readVersion || 0) + 1,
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
        if (ticket === history.current) {
          reading.current = false;
          arrivals.current = [];
        }
      }
    },
    [token, userId, update, rememberMessage, noteActivity],
  );

  const cancelHistory = useCallback(() => {
    history.current++;
    reading.current = false;
    arrivals.current = [];
  }, []);
  useLayoutEffect(() => {
    if (selected && active) read(selected, 1);
    return cancelHistory;
  }, [selected, active, read, cancelHistory, sync]);
  useLayoutEffect(() => {
    livePeer(active && !thread.private ? selected : undefined);
    return () => livePeer(undefined);
  }, [active, selected, thread.private, livePeer]);
  useEffect(() => {
    if ((sync || live.contactRevision) && active)
      latest.current.contactState.refresh();
  }, [sync, active, live.contactRevision]);
  useEffect(
    () =>
      subscribe((message, id) => {
        const currentState = latest.current;
        noteActivity(id, message, true);
        if (!currentState.contactState.data?.some(c => c.id === id))
          currentState.contactState.refresh();
        if (id !== currentState.selected || currentState.thread.private) return;
        if (reading.current) arrivals.current.push(message);
        update(id, prev => ({
          ...prev,
          messages: mergeMessages(prev.messages, [message]),
          readVersion: (prev.readVersion || 0) + 1,
        }));
      }),
    [subscribe, update, noteActivity],
  );

  const unreadCount = current?.unreadCount;
  const needsRead = thread.messages.some(
    row =>
      row.sender === selected &&
      row.receiver === userId &&
      row.isRead === false,
  );
  const readingReceipt = useRef(new Set<string>());
  const acknowledge = useCallback(
    async (id: string) => {
      if (readingReceipt.current.has(id)) return;
      readingReceipt.current.add(id);
      const version = latest.current.thread.readVersion;
      try {
        await confirmMessages(id);
        update(id, prev => {
          if (prev.readVersion !== version)
            return { ...prev, readVersion: (prev.readVersion || 0) + 1 };
          return {
            ...prev,
            receiptError: false,
            ackVersion: version,
            messages: prev.messages.map(row =>
              row.sender === id ? { ...row, isRead: true } : row,
            ),
          };
        });
      } catch {
        update(id, prev => ({ ...prev, receiptError: true }));
      } finally {
        readingReceipt.current.delete(id);
      }
    },
    [confirmMessages, update],
  );
  useEffect(() => {
    if (
      selected &&
      active &&
      !timeline.away &&
      !thread.loading &&
      !thread.historyError &&
      !thread.private &&
      !thread.receiptError &&
      thread.readVersion &&
      thread.ackVersion !== thread.readVersion &&
      (needsRead || unreadCount)
    )
      acknowledge(selected);
  }, [
    selected,
    active,
    timeline.away,
    thread.loading,
    thread.historyError,
    thread.private,
    thread.readVersion,
    thread.receiptError,
    thread.ackVersion,
    needsRead,
    unreadCount,
    acknowledge,
  ]);

  // There is no server read-receipt event. Refresh the visible tail and receipt
  // flags without dropping older loaded pages, changing drafts or marking other chats.
  useEffect(() => {
    if (!active || !selected || thread.private) return;
    let disposed = false,
      running = false;
    const timer = setInterval(
      async () => {
        if (
          disposed ||
          running ||
          reading.current ||
          pending.current.has(selected)
        )
          return;
        running = true;
        const ticket = history.current;
        try {
          const page = await getMessages(token, userId, selected);
          if (
            disposed ||
            ticket !== history.current ||
            !Array.isArray(page.messages)
          )
            return;
          const items = page.messages.filter(
            row => participant(row, userId) === selected,
          );
          items.forEach(rememberMessage);
          if (items.length) noteActivity(selected, newestMessage(items));
          update(selected, prev => {
            // A REST send has no server id. Replace one local placeholder for each
            // matching confirmed sender copy, even for repeated identical text.
            const local = [...prev.messages];
            for (const row of items) {
              if (!row._id || local.some(m => m._id === row._id)) continue;
              const index = local.findIndex(
                m =>
                  !m._id &&
                  m.sender === userId &&
                  m.text === row.text &&
                  m.receiver === selected &&
                  !!m.text,
              );
              if (index >= 0) local[index] = row;
            }
            return {
              ...prev,
              messages: mergeMessages(local, items),
              readVersion: (prev.readVersion || 0) + 1,
            };
          });
        } catch (error) {
          if (
            !disposed &&
            ticket === history.current &&
            problemFor(error) === 'private'
          )
            update(selected, prev => ({
              ...prev,
              messages: [],
              private: true,
              hasOlder: false,
            }));
        } finally {
          running = false;
        }
      },
      ready ? 12000 : 4000,
    );
    return () => {
      disposed = true;
      clearInterval(timer);
    };
  }, [
    active,
    selected,
    token,
    userId,
    update,
    thread.private,
    ready,
    noteActivity,
    rememberMessage,
  ]);

  const typing = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const lastSignal = useRef(0);
  const stopTyping = useCallback(() => {
    if (typing.current !== undefined) {
      clearTimeout(typing.current);
      typing.current = undefined;
      lastSignal.current = 0;
      if (selected && socket?.connected)
        socket.emit('typing', { receiverId: selected, isTyping: false });
    }
  }, [selected, socket]);
  useEffect(() => stopTyping, [stopTyping, active, ready]);
  useEffect(() => {
    const tasks = uploads.current;
    return () => {
      tasks.forEach(controller => controller.abort());
      tasks.clear();
    };
  }, []);
  function edit(text: string) {
    if (!selected || pending.current.has(selected)) return;
    update(selected, prev => ({
      ...prev,
      draft: text,
      sendError: undefined,
      pickError: undefined,
    }));
    if (!text.trim()) {
      stopTyping();
      return;
    }
    if (!active || !socket?.connected || thread.private) return;
    if (
      typing.current === undefined ||
      Date.now() - lastSignal.current > 2500
    ) {
      socket.emit('typing', { receiverId: selected, isTyping: true });
      lastSignal.current = Date.now();
    }
    clearTimeout(typing.current);
    typing.current = setTimeout(stopTyping, 2200);
  }
  const [picking, setPicking] = useState(false);
  const pickerBusy = useRef(false);
  async function attach() {
    if (
      !selected ||
      pickerBusy.current ||
      pending.current.has(selected) ||
      thread.private
    )
      return;
    pickerBusy.current = true;
    setPicking(true);
    update(selected, prev => ({ ...prev, pickError: undefined }));
    try {
      const file = await chooseMessageFile();
      if (file)
        update(selected, prev => ({ ...prev, file, sendError: undefined }));
    } catch (error) {
      update(selected, prev => ({
        ...prev,
        pickError:
          error instanceof Error ? error.message : 'Unable to select file.',
      }));
    } finally {
      setPicking(false);
      pickerBusy.current = false;
    }
  }
  const outgoing = thread.share
    ? shareText(thread.share, thread.draft)
    : thread.draft.trim();
  const textLimit = thread.share
    ? messageLimit - profileUrl(thread.share).length - 1
    : messageLimit;
  const canSend =
    !!current &&
    !thread.private &&
    (!!thread.file || (!!outgoing && outgoing.length <= messageLimit)) &&
    !thread.sending &&
    !thread.loading &&
    !picking;
  async function send() {
    if (!canSend || !current || pending.current.has(current.id)) return;
    const receiver = current.id;
    const file = thread.file;
    pending.current.add(receiver);
    stopTyping();
    update(receiver, prev => ({
      ...prev,
      sending: true,
      sendError: undefined,
      progress: file ? 0 : undefined,
    }));
    try {
      let result: Message;
      if (file) {
        const controller = new AbortController();
        uploads.current.set(receiver, controller);
        result = await uploadMessage(
          token,
          userId,
          receiver,
          file,
          controller.signal,
          value =>
            update(receiver, prev => ({
              ...prev,
              progress: Math.round((value.bytes * 100) / value.total),
            })),
        );
      } else result = await deliver(socket, token, userId, receiver, outgoing);
      noteActivity(receiver, result, true);
      const list = latest.current.contactState;
      if (!list.data?.some(c => c.id === receiver)) list.refresh();
      update(receiver, prev => ({
        ...prev,
        sending: false,
        progress: undefined,
        file: undefined,
        draft: file ? prev.draft : '',
        share: file ? prev.share : undefined,
        messages: mergeMessages(prev.messages, [result]),
      }));
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : 'Check your connection and retry.';
      update(receiver, prev => ({
        ...prev,
        sending: false,
        progress: undefined,
        sendError: error instanceof Cancelled ? 'Upload cancelled.' : message,
      }));
    } finally {
      pending.current.delete(receiver);
      uploads.current.delete(receiver);
    }
  }
  return {
    contactState,
    contacts,
    directory,
    active,
    previews: cache,
    loadPreview,
    privatePeers,
    timeline,
    query,
    setQuery,
    filter,
    setFilter,
    hasDraft: (id: string) =>
      !!(threads[id]?.draft.trim() || threads[id]?.file || threads[id]?.share),
    otherUnread: unread
      ? total(unread) - (selected ? unread[selected] || 0 : 0)
      : contacts.reduce(
          (n, c) => n + (c.id === selected ? 0 : c.unreadCount),
          0,
        ),
    inChat: !!choice,
    backToList: !!choice && (!target || fromList),
    showList: () => {
      setSelected(undefined);
      setFromList(true);
    },
    current,
    thread,
    canSend,
    textLimit,
    select: (id: string) => {
      setFromList(true);
      remember(contacts.find(c => c.id === id));
      setSelected(id);
    },
    edit,
    send,
    picking,
    attach,
    ready,
    typing:
      active &&
      ready &&
      !!selected &&
      !thread.private &&
      live.typing === selected,
    requested,
    cancel: () => {
      if (selected) uploads.current.get(selected)?.abort();
    },
    removeFile: () => {
      if (selected && !thread.sending)
        update(selected, prev => ({
          ...prev,
          file: undefined,
          sendError: undefined,
        }));
    },
    removeShare: () => {
      if (selected && !thread.sending)
        update(selected, prev => ({
          ...prev,
          share: undefined,
          sendError: undefined,
        }));
    },
    retryRead: () => {
      if (selected) acknowledge(selected);
    },
    reload: () => {
      if (selected) read(selected, thread.failedPage || 1);
    },
    older: () => {
      if (selected && thread.hasOlder) read(selected, (thread.page || 1) + 1);
    },
    refresh: () => {
      contactState.refresh();
      live.refreshChats();
      if (selected) read(selected, 1);
    },
  };
}
