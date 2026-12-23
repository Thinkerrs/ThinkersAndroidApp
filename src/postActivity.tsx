import React, {
  createContext,
  useContext,
  useState,
  useSyncExternalStore,
} from 'react';
import { memberId, toggleSalute } from './api';
import type { RemotePost } from './api';

type Reaction = 'salute' | 'hate';
type Reactions = {
  salutes: number;
  hates: number;
  saluted: boolean;
  hated: boolean;
};
export type Activity = Reactions & { compliments: number };

export function activityFor(post: RemotePost, viewer: string): Activity {
  const compliments = post.numCompliments ?? 0;
  // Older payloads can omit actions. An explicit empty array always wins.
  if (!Array.isArray(post.actions)) {
    return {
      compliments,
      salutes: post.numSalute ?? 0,
      hates: post.numHate ?? 0,
      saluted: !!post.isSaluted,
      hated: !!post.isHated && !post.isSaluted,
    };
  }
  let salutes = 0,
    hates = 0,
    mine: Reaction | undefined;
  for (const item of post.actions) {
    if (item?.action === 'salute') salutes++;
    else if (item?.action === 'hate') hates++;
    else continue;
    if (memberId(item.user_id) === viewer) mine = item.action;
  }
  return {
    salutes,
    hates,
    compliments,
    saluted: mine === 'salute',
    hated: mine === 'hate',
  };
}
function changeReaction(current: Reactions, action: Reaction): Reactions {
  const saluted = action === 'salute' && !current.saluted;
  const hated = action === 'hate' && !current.hated;
  return {
    saluted,
    hated,
    salutes: Math.max(
      0,
      current.salutes - Number(current.saluted) + Number(saluted),
    ),
    hates: Math.max(0, current.hates - Number(current.hated) + Number(hated)),
  };
}

// Only edited posts need an override. Cached screens see the same confirmed
// change on Back. An older in-flight feed response cannot reverse a write.
type Entry = Partial<Activity> & { revision: number; reacting?: boolean };
type Composer = {
  drafts: Record<string, string>;
  sending: boolean;
  revision: number;
};
const blank: Composer = { drafts: {}, sending: false, revision: 0 };
function makeStore() {
  const composers = new Map<string, Composer>();
  const composer = (id: string) => composers.get(id) ?? blank;
  function write(id: string, next: Composer) {
    composers.set(id, next);
    notify();
  }
  const changes = new Map<string, Entry>();
  const listeners = new Set<() => void>();
  let revision = 0;
  let relationships = 0;
  function notify() {
    listeners.forEach(fn => fn());
  }
  function patch(id: string, update: Partial<Entry>) {
    changes.set(id, { ...changes.get(id), ...update, revision: ++revision });
    notify();
  }
  return {
    subscribe(fn: () => void) {
      listeners.add(fn);
      return () => {
        listeners.delete(fn);
      };
    },
    composer,
    editDraft(id: string, key: string, value: string) {
      const state = composer(id);
      if (!state.sending)
        write(id, { ...state, drafts: { ...state.drafts, [key]: value } });
    },
    // Keep the in-flight guard across closing, reopening and switching screens.
    beginSend(id: string) {
      const state = composer(id);
      if (state.sending) return false;
      write(id, { ...state, sending: true });
      return true;
    },
    endSend(id: string, sentKey?: string) {
      const state = composer(id);
      if (!sentKey) {
        write(id, { ...state, sending: false });
        return;
      }
      const drafts = { ...state.drafts };
      delete drafts[sentKey];
      write(id, { drafts, sending: false, revision: state.revision + 1 });
    },
    read: (id: string) => changes.get(id),
    startRead: () => revision,
    relationships: () => relationships,
    connectionsChanged() {
      relationships++;
      notify();
    },
    accept(posts: RemotePost[], viewer: string, started: number) {
      for (const post of posts) {
        const id = post._id || post.post_id;
        const stored = id && changes.get(id);
        if (id && stored && !stored.reacting && stored.revision <= started)
          patch(id, activityFor(post, viewer));
      }
    },
    total(id: string, count: number) {
      if (changes.get(id)?.compliments !== count)
        patch(id, { compliments: count });
    },
    async react(
      token: string,
      viewer: string,
      id: string,
      initial: Activity,
      action: Reaction,
    ) {
      const cached = changes.get(id);
      if (!id || cached?.reacting) return;
      const current = { ...initial, ...cached };
      patch(id, { reacting: true });
      try {
        const result = await toggleSalute(token, viewer, id, action);
        if (result?.status !== 'success')
          throw new Error('Reaction was not confirmed. Please try again.');
        patch(id, { ...changeReaction(current, action), reacting: false });
      } catch (error) {
        patch(id, { reacting: false });
        throw error;
      }
    },
  };
}
const Store = createContext<ReturnType<typeof makeStore> | null>(null);
export function ActivityProvider({ children }: { children: React.ReactNode }) {
  const [store] = useState(makeStore);
  return <Store.Provider value={store}>{children}</Store.Provider>;
}
export function useActivity() {
  const store = useContext(Store);
  if (!store) throw new Error('Signed-in session required.');
  return store;
}
export function usePostChanges(id: string) {
  const store = useActivity();
  return useSyncExternalStore(store.subscribe, () => store.read(id));
}
export function useConnectionVersion() {
  const store = useActivity();
  return useSyncExternalStore(store.subscribe, store.relationships);
}
export function useComposer(id: string) {
  const store = useActivity();
  return useSyncExternalStore(store.subscribe, () => store.composer(id));
}
