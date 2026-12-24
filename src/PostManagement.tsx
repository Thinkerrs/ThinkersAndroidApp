import React, {
  createContext,
  useContext,
  useMemo,
  useRef,
  useState,
} from 'react';
import type { ReactNode } from 'react';
import {
  Alert,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { deletePost, updatePostVisibility } from './api';
import { useRouteState } from './navigation';
import { ActivityProvider } from './postActivity';
import { colors } from './theme';

type PostId = {
  postId?: string;
  _id?: string;
  post_id?: string;
  originalPostId?: string;
  original_user?: { original_user?: { post_id?: string } };
};
type Deletions = { ids: ReadonlySet<string>; remove: (id: string) => void };
const DeletedPosts = createContext<Deletions | null>(null);

// A late response from a different page must not restore a confirmed deletion.
// This state is scoped to one login, never written to the device.
export function PostSession({ children }: { children: ReactNode }) {
  const [ids, setIds] = useState<ReadonlySet<string>>(() => new Set());
  const changes = useMemo(
    () => ({
      ids,
      remove: (id: string) => setIds(prev => new Set(prev).add(id)),
    }),
    [ids],
  );
  return (
    <ActivityProvider>
      <DeletedPosts.Provider value={changes}>{children}</DeletedPosts.Provider>
    </ActivityProvider>
  );
}
export function useDeletions() {
  const context = useContext(DeletedPosts);
  if (!context) throw new Error('Post list requires a signed-in session.');
  return context;
}

export function usePostList<T extends PostId>() {
  const [items, setItems] = useRouteState<T[]>('posts', []);
  return [useVisiblePosts(items), setItems] as const;
}

export function useVisiblePosts<T extends PostId>(items: T[]) {
  const { ids } = useDeletions();
  return useMemo(
    () =>
      ids.size
        ? items.filter(
            item =>
              !ids.has(item.postId || item._id || item.post_id || '') &&
              !ids.has(
                item.originalPostId ||
                  item.original_user?.original_user?.post_id ||
                  '',
              ),
          )
        : items,
    [items, ids],
  );
}

const audiences = [
  { value: 'Public', description: 'Anyone can see this post.' },
  {
    value: 'Friends/Followers',
    description: 'Limit this post to your friends and followers.',
  },
  { value: 'Lock', description: 'Only you can see this post.' },
] as const;
type Audience = (typeof audiences)[number]['value'];

type Props = {
  token: string;
  postId: string;
  visibility?: string;
  onSaved: (value: Audience) => void;
  onBusy: (busy: boolean) => void;
  onDeleted?: () => void;
};

export function OwnerActions({
  token,
  postId,
  visibility,
  onSaved,
  onBusy,
  onDeleted,
}: Props) {
  const { remove } = useDeletions();
  const [editing, setEditing] = useState(false);
  const [selected, setSelected] = useState<Audience>();
  const [busy, setBusy] = useState<'save' | 'delete'>();
  const [error, setError] = useState('');
  const pending = useRef(false);
  const current = audiences.find(item => item.value === visibility)?.value;
  const canSave = !!selected && selected !== current && !busy;
  function open() {
    if (pending.current) return;
    setSelected(current);
    setError('');
    setEditing(true);
  }
  function cancel() {
    if (!pending.current) setEditing(false);
  }
  async function save() {
    if (!selected || !canSave || pending.current) return;
    pending.current = true;
    setBusy('save');
    onBusy(true);
    setError('');
    try {
      const result = await updatePostVisibility(token, postId, selected);
      if (result?.status !== 'success')
        throw new Error(
          result?.message || 'Visibility change was not confirmed.',
        );
      setEditing(false);
      onSaved(selected);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Please try again.');
    } finally {
      pending.current = false;
      setBusy(undefined);
      onBusy(false);
    }
  }
  async function confirmDelete() {
    if (pending.current) return;
    pending.current = true;
    setBusy('delete');
    onBusy(true);
    try {
      const result = await deletePost(token, postId);
      if (result?.status !== 'success')
        throw new Error(result?.message || 'Deletion was not confirmed.');
      remove(postId);
      onDeleted?.();
    } catch (e) {
      Alert.alert(
        'Delete failed',
        e instanceof Error ? e.message : 'Please try again.',
      );
    } finally {
      pending.current = false;
      setBusy(undefined);
      onBusy(false);
    }
  }
  function askToDelete() {
    if (pending.current) return;
    Alert.alert(
      'Delete this post?',
      'This removes your post from ThinkerSocial. You cannot undo this in the app.',
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Delete post', style: 'destructive', onPress: confirmDelete },
      ],
      { cancelable: true },
    );
  }
  return (
    <>
      <Pressable
        accessibilityRole="button"
        disabled={!!busy}
        onPress={open}
        style={s.menuRow}
      >
        <Text style={s.link}>Edit Visibility ({current || 'Unknown'})</Text>
      </Pressable>
      <Pressable
        accessibilityRole="button"
        disabled={!!busy}
        onPress={askToDelete}
        style={s.menuRow}
      >
        <Text style={s.delete}>
          {busy === 'delete' ? 'Deleting…' : 'Delete'}
        </Text>
      </Pressable>
      {editing && (
        <Modal visible transparent animationType="fade" onRequestClose={cancel}>
          <SafeAreaView style={s.backdrop}>
            <View style={s.dialog} accessibilityViewIsModal>
              <ScrollView contentContainerStyle={s.panel}>
                <Text accessibilityRole="header" style={s.heading}>
                  Who can see this post?
                </Text>
                <Text style={s.note}>
                  Current visibility · {current || 'Unknown'}
                </Text>
                <View accessibilityRole="radiogroup">
                  {audiences.map(({ value, description }) => {
                    const checked = selected === value;
                    return (
                      <Pressable
                        key={value}
                        accessibilityRole="radio"
                        accessibilityLabel={value}
                        accessibilityHint={description}
                        accessibilityState={{ checked, disabled: !!busy }}
                        disabled={!!busy}
                        onPress={() => {
                          setSelected(value);
                          setError('');
                        }}
                        style={[s.row, checked && s.active]}
                      >
                        <View style={[s.circle, checked && s.activeCircle]}>
                          {checked && <View style={s.dot} />}
                        </View>
                        <View style={s.text}>
                          <Text style={s.choice}>{value}</Text>
                          <Text style={s.detail}>{description}</Text>
                        </View>
                      </Pressable>
                    );
                  })}
                </View>
                {!!error && (
                  <Text accessibilityRole="alert" style={s.error}>
                    {error}
                  </Text>
                )}
                <View style={s.buttons}>
                  <Pressable
                    accessibilityRole="button"
                    disabled={!!busy}
                    onPress={cancel}
                    style={s.cancel}
                  >
                    <Text style={s.link}>Cancel</Text>
                  </Pressable>
                  <Pressable
                    accessibilityRole="button"
                    disabled={!canSave}
                    onPress={save}
                    style={[s.save, !canSave && s.disabled]}
                  >
                    <Text style={s.saveText}>
                      {busy === 'save' ? 'Saving…' : 'Save visibility'}
                    </Text>
                  </Pressable>
                </View>
              </ScrollView>
            </View>
          </SafeAreaView>
        </Modal>
      )}
    </>
  );
}

const s = StyleSheet.create({
  menuRow: { minHeight: 44, justifyContent: 'center' },
  link: { color: colors.primaryDark, fontSize: 14, fontWeight: '700' },
  delete: { color: '#B42318', fontSize: 14, fontWeight: '700' },
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(10,20,44,0.52)',
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 18,
  },
  dialog: {
    width: '100%',
    maxWidth: 440,
    maxHeight: '94%',
    backgroundColor: colors.surface,
    borderRadius: 20,
    overflow: 'hidden',
  },
  panel: { padding: 20 },
  heading: { fontSize: 20, fontWeight: '800', color: colors.navy },
  note: { marginTop: 5, marginBottom: 14, fontSize: 14, color: colors.muted },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 13,
    borderWidth: 1,
    borderRadius: 14,
    borderColor: colors.border,
    marginBottom: 9,
  },
  active: { borderColor: colors.primary, backgroundColor: '#F1F2FF' },
  circle: {
    borderWidth: 2,
    borderColor: colors.muted,
    borderRadius: 10,
    width: 20,
    height: 20,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  activeCircle: { borderColor: colors.primaryDark },
  dot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: colors.primaryDark,
  },
  text: { flex: 1 },
  choice: { color: colors.navy, fontWeight: '700', fontSize: 15 },
  detail: { color: colors.muted, fontSize: 13, marginTop: 3 },
  error: { color: '#B42318', marginVertical: 8 },
  buttons: {
    flexDirection: 'row',
    alignItems: 'stretch',
    marginTop: 10,
    gap: 12,
  },
  cancel: {
    justifyContent: 'center',
    alignItems: 'center',
    minHeight: 46,
    paddingHorizontal: 12,
  },
  save: {
    backgroundColor: colors.primaryDark,
    borderRadius: 12,
    padding: 12,
    minHeight: 46,
    alignItems: 'center',
    justifyContent: 'center',
    flex: 1,
  },
  disabled: { opacity: 0.55 },
  saveText: {
    color: colors.surface,
    fontWeight: '700',
    fontSize: 14,
    textAlign: 'center',
  },
});
