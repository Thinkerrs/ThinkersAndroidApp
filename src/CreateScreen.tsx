import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { createPost } from './api';
import { useExitGuard } from './navigation';
import { PostSheet, Submit } from './PostForms';
import { RequestState, useResource } from './RequestState';
import { readDrafts, writeDrafts, Draft } from './drafts';
import {
  audiences,
  chooseFile,
  Composition,
  empty,
  formatSize,
  getLimits,
  kinds,
  Kind,
  postFields,
  Progress,
  publicationError,
  releaseFile,
  uploadPost,
  validateAttachment,
  wordCount,
  Cancelled,
} from './publishing';
import { colors } from './theme';

type Props = { token: string; userId: string; onPublish: () => void };
type Operation = 'selecting' | 'saving' | 'publishing';
const message = (error: unknown) =>
  error instanceof Error ? error.message : 'Please try again.';
export function CreateScreen({ token, userId, onPublish }: Props) {
  const [item, setItem] = useState<Composition>(empty);
  const [draftId, setDraftId] = useState<string>();
  const [dirty, setDirty] = useState(false);
  const [items, setItems] = useState<Draft[]>([]);
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState<Operation>();
  const [problem, setProblem] = useState('');
  const [notice, setNotice] = useState('');
  const [retry, setRetry] = useState(false);
  const [progress, setProgress] = useState<Progress>();
  const storage = useResource(userId, () => readDrafts(userId));
  const loaded = !!storage.data;
  const canAttach = item.type !== 'Text';
  const policy = useResource('post-policy', getLimits, 0, canAttach);
  const audience = audiences.find(a => a.value === item.visibility)!;
  const error = publicationError(item);
  const pending = useRef(false);
  const upload = useRef<AbortController | undefined>(undefined);
  const alive = useRef(true);
  const files = useRef({ drafts: [] as Draft[], current: '' });

  useEffect(() => {
    if (storage.data) {
      files.current.drafts = storage.data;
      setItems(storage.data);
    }
  }, [storage.data]);
  const releaseUnused = useCallback((uri: string) => {
    if (
      uri &&
      !files.current.drafts.some(d => d.file?.uri === uri) &&
      files.current.current !== uri
    )
      releaseFile(uri);
  }, []);
  useEffect(() => {
    alive.current = true;
    const tracked = files.current;
    return () => {
      alive.current = false;
      upload.current?.abort();
      const uri = tracked.current;
      tracked.current = '';
      releaseUnused(uri);
    };
  }, [releaseUnused]);

  function update(next: Composition, changed = true) {
    const previous = files.current.current;
    files.current.current = next.file?.uri || '';
    releaseUnused(previous);
    setItem(next);
    setDirty(changed);
    setRetry(false);
    setProblem('');
    setNotice('');
    setProgress(undefined);
  }
  function begin(action: Operation) {
    if (pending.current || !alive.current) return false;
    pending.current = true;
    setBusy(action);
    setProblem('');
    setNotice('');
    setRetry(false);
    return true;
  }
  function end() {
    pending.current = false;
    if (alive.current) setBusy(undefined);
  }
  function leave(accept: () => void) {
    if (pending.current) {
      Alert.alert(
        'Operation in progress',
        upload.current
          ? 'Cancel the upload before leaving.'
          : 'Please wait for this operation to finish.',
      );
      return;
    }
    if (!dirty) return accept();
    Alert.alert(
      'Discard unsaved changes?',
      'Save a draft first to keep your changes.',
      [
        { text: 'Keep editing', style: 'cancel' },
        { text: 'Discard', style: 'destructive', onPress: accept },
      ],
    );
  }
  useExitGuard(leave);

  function changeType(type: Kind) {
    if (type === item.type || pending.current) return;
    const retain = type === 'Blog' || type === item.file?.kind;
    const change = () =>
      update({ ...item, type, file: retain ? item.file : undefined });
    if (item.file && !retain) {
      Alert.alert(
        'Remove the attachment?',
        'Changing type will remove this file from the editor.',
        [
          { text: 'Cancel', style: 'cancel' },
          { text: 'Change type', onPress: change },
        ],
      );
    } else change();
  }
  async function select() {
    if (item.type === 'Text' || !policy.data || !begin('selecting')) return;
    try {
      const file = await chooseFile(item.type, policy.data, releaseUnused);
      if (file) {
        if (alive.current) update({ ...item, file });
        else releaseUnused(file.uri);
      }
    } catch (e) {
      if (alive.current) setProblem(message(e));
    } finally {
      end();
    }
  }
  async function persist(next: Draft[]) {
    await writeDrafts(userId, next);
    const previous = files.current.drafts;
    files.current.drafts = next;
    for (const old of previous) if (old.file) releaseUnused(old.file.uri);
    if (alive.current) setItems(next);
  }
  async function save() {
    if (!loaded || !begin('saving')) return;
    const now = Date.now();
    const id = draftId || 'draft-' + now + '-' + items.length;
    try {
      await persist([
        { ...item, id, updated: now },
        ...items.filter(d => d.id !== id),
      ]);
      if (!alive.current) return;
      setDirty(false);
      setDraftId(id);
      setNotice('Draft saved on this device.');
    } catch {
      if (alive.current)
        setProblem('Draft could not be saved. Your changes are still here.');
    } finally {
      end();
    }
  }
  function open(draft?: Draft) {
    leave(() => {
      setDraftId(draft?.id);
      update(
        draft
          ? {
              type: draft.type,
              visibility: draft.visibility,
              title: draft.title,
              content: draft.content,
              file: draft.file,
            }
          : empty,
        false,
      );
      setShow(false);
    });
  }
  function remove(id: string) {
    Alert.alert(
      'Delete this draft?',
      'This removes the saved draft from this account on this device.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete draft',
          style: 'destructive',
          onPress: async () => {
            if (!begin('saving')) return;
            try {
              await persist(items.filter(d => d.id !== id));
              if (alive.current && draftId === id) {
                setDraftId(undefined);
                if (!dirty) update(empty, false);
              }
            } catch {
              if (alive.current)
                Alert.alert('Draft could not be deleted', 'Please try again.');
            } finally {
              end();
            }
          },
        },
      ],
    );
  }
  async function publish() {
    if (error || (item.file && !policy.data) || !begin('publishing')) return;
    let sent = false;
    try {
      const data = postFields(item, userId);
      const file = item.file;
      const sendFile = () => {
        if (!file || !policy.data || item.type === 'Text')
          throw Error('Select a file again.');
        const checked = validateAttachment(file, item.type, policy.data);
        const controller = new AbortController();
        upload.current = controller;
        setProgress({ bytes: 0, total: file.size });
        return uploadPost(token, data, checked, controller.signal, setProgress);
      };
      const result = await (file ? sendFile() : createPost(token, data));
      if (result?.status !== 'success')
        throw Error(
          'Publication was not confirmed. Check Home before retrying.',
        );
      sent = true;
      upload.current = undefined;
      if (draftId) await persist(items.filter(d => d.id !== draftId));
    } catch (e) {
      if (alive.current && !sent) {
        setProblem(
          e instanceof Cancelled
            ? 'Upload cancelled. Your changes are still here. Check Home before retrying.'
            : message(e),
        );
        setRetry(true);
      }
      if (sent && alive.current)
        Alert.alert(
          'Post published',
          'The saved draft could not be removed. Delete the saved copy instead of publishing it again.',
        );
    } finally {
      upload.current = undefined;
      if (alive.current) {
        setProgress(undefined);
        if (sent) {
          update(empty, false);
          setDraftId(undefined);
          setNotice('Published · ' + audience.label);
          onPublish();
        }
      }
      end();
    }
  }
  const canPublish = !busy && !error && (!item.file || !!policy.data);
  const percent = progress
    ? Math.min(100, Math.floor((progress.bytes * 100) / progress.total))
    : 0;
  const hasInput = !!(item.file || item.content.trim() || item.title.trim());
  const file = item.file;
  const selectedLabel =
    item.type === 'Blog' ? 'attachment' : item.type.toLowerCase();
  return (
    <ScrollView
      contentContainerStyle={c.page}
      keyboardShouldPersistTaps="handled"
    >
      <View style={c.header}>
        <Text accessibilityRole="header" style={c.heading}>
          {draftId ? 'Edit draft' : 'Create'}
        </Text>
        <Pressable
          disabled={!!busy || !loaded}
          accessibilityRole="button"
          style={c.linkButton}
          onPress={() => setShow(true)}
        >
          <Text style={c.link}>Drafts ({items.length})</Text>
        </Pressable>
      </View>
      {storage.problem && <RequestState state={storage} subject="drafts" />}
      {!!notice && (
        <Text accessibilityLiveRegion="polite" style={c.notice}>
          {notice}
        </Text>
      )}
      <View style={c.card}>
        <Text style={c.label}>Post type</Text>
        <View style={c.choices}>
          {kinds.map(type => (
            <Choice
              key={type}
              label={type}
              disabled={!!busy}
              selected={item.type === type}
              onPress={() => changeType(type)}
            />
          ))}
        </View>
        <Text style={c.label}>Title</Text>
        <TextInput
          accessibilityLabel="Title"
          style={c.input}
          placeholder="Give your content a clear title"
          value={item.title}
          editable={!busy}
          onChangeText={title => update({ ...item, title })}
        />
        <Text style={c.label}>Content</Text>
        <TextInput
          accessibilityLabel="Content"
          style={[c.input, c.content]}
          placeholder="Spread your ideas with the Thinkers community"
          value={item.content}
          multiline
          textAlignVertical="top"
          editable={!busy}
          onChangeText={content => update({ ...item, content })}
        />
        {item.type === 'Blog' && (
          <Text style={c.help}>
            {wordCount(item.content)} words · 500–5,000 required
          </Text>
        )}
        {canAttach && (
          <>
            <RequestState state={policy} subject="upload settings" />
            {policy.data && (
              <Text style={c.help}>
                Up to {formatSize(policy.data.uploads.videoBytes)} for video and{' '}
                {formatSize(policy.data.uploads.fileBytes)} for other files.
              </Text>
            )}
            {file && (
              <View style={c.file}>
                <Text style={c.label}>{file.name}</Text>
                <Text style={c.help}>
                  {file.kind} · {formatSize(file.size)}
                </Text>
                <Text style={c.help}>
                  {file.temporary
                    ? 'Reselect this file if you reopen the draft.'
                    : 'Keep the file available on this device until publishing.'}
                </Text>
                <Pressable
                  disabled={!!busy}
                  style={c.linkButton}
                  accessibilityRole="button"
                  onPress={() => update({ ...item, file: undefined })}
                >
                  <Text style={c.danger}>Remove attachment</Text>
                </Pressable>
              </View>
            )}
            <Pressable
              disabled={!!busy || !policy.data}
              style={c.outline}
              accessibilityRole="button"
              onPress={select}
            >
              <Text style={c.link}>
                {file ? 'Replace attachment' : 'Choose ' + selectedLabel}
              </Text>
            </Pressable>
          </>
        )}
      </View>
      <View style={c.card}>
        <Text style={c.label}>Who can see this post?</Text>
        <View style={c.choices}>
          {audiences.map(option => (
            <Choice
              key={option.value}
              label={option.label}
              selected={option.value === item.visibility}
              disabled={!!busy}
              onPress={() => update({ ...item, visibility: option.value })}
            />
          ))}
        </View>
        <Text style={c.help}>
          {item.type === 'Text' && item.visibility === 'Public'
            ? 'Anyone can see this text post.'
            : audience.help}
        </Text>
      </View>
      {!!error && (hasInput || item.type !== 'Text') && (
        <Text style={c.danger}>{error}</Text>
      )}
      {!!problem && (
        <Text style={c.danger} accessibilityRole="alert">
          {problem}
        </Text>
      )}
      {progress ? (
        <View style={c.card}>
          <Text style={c.label} accessibilityLiveRegion="polite">
            {percent === 100
              ? 'Processing upload…'
              : 'Uploading ' + percent + '%'}
          </Text>
          <View
            style={c.track}
            accessibilityRole="progressbar"
            accessibilityValue={{ min: 0, max: 100, now: percent }}
          >
            <View style={[c.bar, { width: (percent + '%') as `${number}%` }]} />
          </View>
          <Text style={c.help}>
            {formatSize(progress.bytes)} of {formatSize(progress.total)}
          </Text>
          <Pressable
            accessibilityRole="button"
            style={c.outline}
            onPress={() => upload.current?.abort()}
          >
            <Text style={c.danger}>Cancel upload</Text>
          </Pressable>
        </View>
      ) : (
        <Submit
          disabled={!canPublish}
          busy={busy === 'publishing'}
          label={
            retry ? (file ? 'Retry upload' : 'Retry publish') : audience.action
          }
          onPress={publish}
        />
      )}
      <Pressable
        disabled={!!busy || !loaded || !hasInput}
        style={c.outline}
        accessibilityRole="button"
        onPress={save}
      >
        <Text style={c.link}>{draftId ? 'Update draft' : 'Save draft'}</Text>
      </Pressable>
      {!!draftId && (
        <Pressable
          disabled={!!busy}
          style={c.linkButton}
          accessibilityRole="button"
          onPress={() => open()}
        >
          <Text style={c.link}>New post</Text>
        </Pressable>
      )}
      {show && (
        <PostSheet
          title="Drafts"
          closeLabel="Close drafts"
          busy={!!busy}
          onClose={() => setShow(false)}
        >
          {!items.length && (
            <Text style={c.help}>No saved drafts on this device.</Text>
          )}
          {items.map(d => {
            const label =
              d.title.trim() ||
              d.content.trim().slice(0, 64) ||
              d.file?.name ||
              'Untitled';
            return (
              <View key={d.id} style={c.card}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={'Open draft ' + label}
                  onPress={() => open(d)}
                  disabled={!!busy}
                >
                  <Text style={c.label} numberOfLines={2}>
                    {label}
                  </Text>
                  <Text style={c.help}>
                    {d.type} ·{' '}
                    {d.visibility === 'Lock' ? 'Only me' : d.visibility}
                  </Text>
                  {!!d.file && (
                    <Text style={c.help} numberOfLines={1}>
                      {d.file.name}
                    </Text>
                  )}
                </Pressable>
                <View style={c.header}>
                  <Pressable
                    style={c.linkButton}
                    accessibilityRole="button"
                    onPress={() => open(d)}
                    disabled={!!busy}
                  >
                    <Text style={c.link}>Open draft</Text>
                  </Pressable>
                  <Pressable
                    style={c.linkButton}
                    accessibilityRole="button"
                    accessibilityLabel={'Delete draft ' + label}
                    onPress={() => remove(d.id)}
                    disabled={!!busy}
                  >
                    <Text style={c.danger}>Delete</Text>
                  </Pressable>
                </View>
              </View>
            );
          })}
        </PostSheet>
      )}
    </ScrollView>
  );
}

function Choice({
  label,
  selected,
  onPress,
  disabled,
}: {
  label: string;
  selected: boolean;
  onPress: () => void;
  disabled: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityState={{ checked: selected }}
      disabled={disabled}
      onPress={onPress}
      style={[c.chip, selected && c.active]}
    >
      <Text style={[c.choice, selected && c.chosen]}>{label}</Text>
    </Pressable>
  );
}

const c = StyleSheet.create({
  page: { padding: 16, paddingBottom: 30, gap: 12 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
  },
  heading: { fontWeight: '800', fontSize: 24, color: colors.navy },
  card: {
    padding: 14,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    borderRadius: 16,
    gap: 10,
  },
  label: { color: colors.navy, fontSize: 15, fontWeight: '700' },
  input: {
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: 10,
    minHeight: 48,
    padding: 12,
    fontSize: 16,
    backgroundColor: colors.background,
    color: colors.text,
  },
  content: { minHeight: 124, maxHeight: 300 },
  choices: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  chip: {
    borderRadius: 14,
    borderColor: colors.border,
    borderWidth: 1,
    justifyContent: 'center',
    paddingHorizontal: 11,
    minHeight: 44,
  },
  choice: { fontWeight: '600', fontSize: 14, color: colors.navy },
  active: {
    backgroundColor: colors.primaryDark,
    borderColor: colors.primaryDark,
  },
  chosen: { color: colors.surface },
  linkButton: {
    minHeight: 44,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 6,
  },
  link: { fontWeight: '700', color: colors.primaryDark, fontSize: 15 },
  help: { fontSize: 14, lineHeight: 20, color: colors.muted },
  notice: { color: '#146C43', fontWeight: '700' },
  danger: { color: '#B42318', fontSize: 14, fontWeight: '600' },
  outline: {
    borderColor: colors.border,
    borderWidth: 1,
    backgroundColor: colors.surface,
    borderRadius: 12,
    minHeight: 48,
    alignItems: 'center',
    justifyContent: 'center',
  },
  file: {
    backgroundColor: colors.background,
    padding: 12,
    borderRadius: 10,
    gap: 5,
  },
  track: {
    height: 8,
    backgroundColor: colors.border,
    borderRadius: 4,
    overflow: 'hidden',
  },
  bar: { backgroundColor: colors.primaryDark, height: 8 },
});
