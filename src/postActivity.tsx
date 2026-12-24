import React, {
  createContext,
  useContext,
  useState,
  useSyncExternalStore,
} from 'react';
import { memberId, toggleSalute, toggleSpread, toggleSave } from './api';
import type { RemotePost, PostEdit } from './api';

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
type Entry = Partial<Activity> &
  PostEdit & {
    revision: number;
    reacting?: boolean;
    saved?: boolean;
    saves?: number;
    saving?: boolean;
    tags?: number;
    spread?: boolean;
    spreads?: number;
    spreading?: boolean;
  };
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
  // A Spread is keyed by the source post, but removing it must hide only
  // the viewer's own copy from the feed and cached profile screens.
  const copies = new Map<string, string>();
  const readTags = new Set<string>();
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
    tagRead: (id: string) => readTags.has(id),
    markRead(id: string) {
      readTags.add(id);
      notify();
    },
    tagTotal(id: string, count: number) {
      if (changes.get(id)?.tags !== count) patch(id, { tags: count });
    },
    edited(id: string, fields: PostEdit) {
      patch(id, fields);
    },
    removedSpread(source: string, previous: number) {
      copies.delete(source);
      patch(source, { spread: false, spreads: Math.max(0, previous - 1) });
    },
    async spread(
      token: string,
      postId: string,
      source: string,
      remove: (id: string) => void,
    ) {
      const current = changes.get(source);
      if (current?.spreading) return false;
      patch(source, { spreading: true });
      try {
        const result = await toggleSpread(token, postId);
        if (
          result?.status !== 'success' ||
          typeof result.spread !== 'boolean' ||
          typeof result.numSpread !== 'number'
        )
          throw new Error(
            'Spread was not confirmed. Refresh the feed to check.',
          );
        if (!result.spread) {
          const mine = copies.get(source);
          if (mine) remove(mine);
          copies.delete(source);
        } else if (result.insertedId) copies.set(source, result.insertedId);
        patch(source, {
          spread: result.spread,
          spreads: result.numSpread,
          spreading: false,
        });
        return true;
      } catch (error) {
        patch(source, { spreading: false });
        throw error;
      }
    },
    async save(
      token: string,
      viewer: string,
      id: string,
      saved: boolean,
      count: number,
    ) {
      if (changes.get(id)?.saving) return;
      patch(id, { saving: true });
      try {
        const result = await toggleSave(token, viewer, id);
        if (result?.status !== 'success')
          throw new Error('Save was not confirmed.');
        patch(id, {
          saved: !saved,
          saves: Math.max(0, count + (saved ? -1 : 1)),
          saving: false,
        });
      } catch (error) {
        patch(id, { saving: false });
        throw error;
      }
    },
    accept(posts: RemotePost[], viewer: string, started: number) {
      for (const post of posts) {
        const id = post._id || post.post_id;
        if (!id) continue;
        const source = post.original_user?.original_user?.post_id || id;
        const root = changes.get(source);
        if (!root?.spreading && (root?.revision ?? 0) <= started) {
          if (source !== id && memberId(post.user_id) === viewer)
            copies.set(source, id);
          if (
            root?.spread !== undefined &&
            post.isSpread !== undefined &&
            post.numSpread !== undefined
          ) {
            patch(source, { spread: post.isSpread, spreads: post.numSpread });
          }
        }
        // Only replace local edits with newer reads of the original.
        const stored = source === id ? root : changes.get(id);
        if (stored && !stored.reacting && stored.revision <= started) {
          const fields: Partial<Entry> = activityFor(post, viewer);
          if (stored.tags !== undefined && post.numTags !== undefined)
            fields.tags = post.numTags;
          if (
            !stored.saving &&
            stored.saved !== undefined &&
            post.isSaved !== undefined &&
            post.numSaved !== undefined
          ) {
            fields.saved = post.isSaved;
            fields.saves = post.numSaved;
          }
          if (stored.title !== undefined && post.title !== undefined)
            fields.title = post.title;
          if (stored.content !== undefined && post.content !== undefined)
            fields.content = post.content;
          patch(id, fields);
        }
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

export function useReadTag(id: string) {
  const store = useActivity();
  return useSyncExternalStore(store.subscribe, () => store.tagRead(id));
}
