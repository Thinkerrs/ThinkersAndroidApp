import React, { useRef, useState } from 'react';
import {
  KeyboardAvoidingView,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { editPost, reportPost, reportReasons } from './api';
import type { PostEdit, ReportReason } from './api';
import { useActivity } from './postActivity';
import { colors } from './theme';

export function PostSheet({
  title,
  closeLabel,
  onClose,
  busy,
  children,
}: {
  title: string;
  closeLabel: string;
  onClose: () => void;
  busy?: boolean;
  children: React.ReactNode;
}) {
  const insets = useSafeAreaInsets();
  function close() {
    if (!busy) onClose();
  }
  return (
    <Modal
      transparent
      visible
      statusBarTranslucent
      navigationBarTranslucent
      animationType="slide"
      onRequestClose={close}
    >
      <KeyboardAvoidingView
        style={[s.backdrop, { paddingTop: insets.top + 16 }]}
        behavior="padding"
      >
        <View
          style={[
            s.sheet,
            {
              paddingBottom: insets.bottom + 16,
              paddingLeft: insets.left + 18,
              paddingRight: insets.right + 18,
            },
          ]}
        >
          <View style={s.header}>
            <Text style={s.heading} accessibilityRole="header">
              {title}
            </Text>
            <Pressable
              disabled={busy}
              accessibilityRole="button"
              accessibilityLabel={closeLabel}
              style={s.close}
              onPress={close}
            >
              <Text style={s.closeText}>×</Text>
            </Pressable>
          </View>
          <ScrollView
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={s.body}
          >
            {children}
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

export function Submit({
  label,
  disabled,
  busy,
  onPress,
}: {
  label: string;
  disabled?: boolean;
  busy: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      disabled={busy || disabled}
      accessibilityState={{ busy, disabled: busy || !!disabled }}
      style={[s.submit, (busy || disabled) && s.disabled]}
      onPress={onPress}
    >
      <Text style={s.submitText}>{busy ? 'Sending…' : label}</Text>
    </Pressable>
  );
}
export function useSubmission() {
  const pending = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function run(task: () => Promise<void>) {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    setError('');
    try {
      await task();
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : 'Unable to complete this request. Please try again.',
      );
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }
  return { run, busy, error, clear: () => setError('') };
}

type Props = { token: string; postId: string; onClose: () => void };
export function Editor({
  token,
  postId,
  title: originalTitle,
  content: originalContent,
  hasMedia,
  onClose,
}: Props & { title: string; content: string; hasMedia: boolean }) {
  const activity = useActivity();
  const [title, setTitle] = useState(originalTitle);
  const [content, setContent] = useState(originalContent);
  const { run, busy, error, clear } = useSubmission();
  const invalidTitle = !!originalTitle.trim() && !title.trim();
  const empty = !title.trim() && !content.trim() && !hasMedia;
  const changes: PostEdit = {};
  if (title.trim() !== originalTitle.trim() && title.trim())
    changes.title = title.trim();
  if (content !== originalContent) changes.content = content;
  const valid = !empty && !invalidTitle && Object.keys(changes).length > 0;
  function save() {
    if (!valid) return;
    run(async () => {
      const result = await editPost(token, postId, changes);
      if (result?.status !== 'success')
        throw new Error(result?.message || 'Your edits were not confirmed.');
      activity.edited(postId, changes);
      onClose();
    });
  }
  return (
    <PostSheet
      title="Edit post"
      closeLabel="Close editor"
      busy={busy}
      onClose={onClose}
    >
      <Text style={s.label}>Title</Text>
      <TextInput
        accessibilityLabel="Post title"
        placeholder="Post title"
        value={title}
        editable={!busy}
        onChangeText={value => {
          clear();
          setTitle(value);
        }}
        style={s.input}
      />
      <Text style={s.label}>Content</Text>
      <TextInput
        accessibilityLabel="Post content"
        placeholder="Post content"
        value={content}
        editable={!busy}
        multiline
        onChangeText={value => {
          clear();
          setContent(value);
        }}
        style={[s.input, s.bodyInput]}
      />
      {hasMedia && (
        <Text style={s.note}>Your attached media will stay on this post.</Text>
      )}
      {(invalidTitle || empty || !!error) && (
        <Text accessibilityRole="alert" style={s.error}>
          {invalidTitle
            ? 'Enter a title.'
            : empty
            ? 'Enter a title or content.'
            : error}
        </Text>
      )}
      <Submit
        label="Save changes"
        busy={busy}
        disabled={!valid}
        onPress={save}
      />
    </PostSheet>
  );
}

export function ReportForm({ token, postId, onClose }: Props) {
  const [reason, setReason] = useState<ReportReason>();
  const [description, setDescription] = useState('');
  const [submitted, setSubmitted] = useState(false);
  const { run, busy, error, clear } = useSubmission();
  const tooLong = description.length > 1000;
  function submit() {
    if (!reason || tooLong || submitted) return;
    run(async () => {
      const result = await reportPost(
        token,
        postId,
        reason,
        description.trim(),
      );
      if (result?.status !== 'success')
        throw new Error(result?.message || 'Report was not confirmed.');
      setSubmitted(true);
    });
  }
  return (
    <PostSheet
      title="Report post"
      closeLabel="Close report"
      onClose={onClose}
      busy={busy}
    >
      {submitted ? (
        <>
          <Text accessibilityLiveRegion="polite" style={s.label}>
            Your report was received and will be reviewed.
          </Text>
          <Submit label="Done" busy={false} onPress={onClose} />
        </>
      ) : (
        <>
          <Text style={s.label}>Why are you reporting this post?</Text>
          <View style={s.reasons}>
            {reportReasons.map(item => (
              <Pressable
                key={item}
                accessibilityRole="radio"
                accessibilityState={{ checked: reason === item }}
                disabled={busy}
                style={[s.choice, item === reason && s.active]}
                onPress={() => {
                  clear();
                  setReason(item);
                }}
              >
                <Text style={[s.reason, item === reason && s.selected]}>
                  {item}
                </Text>
              </Pressable>
            ))}
          </View>
          <Text style={s.label}>Details (optional)</Text>
          <TextInput
            accessibilityLabel="Report details"
            placeholder="Report details"
            multiline
            editable={!busy}
            value={description}
            onChangeText={v => {
              clear();
              setDescription(v);
            }}
            style={[s.input, s.bodyInput]}
          />
          <Text style={tooLong ? s.error : s.note}>
            {description.length}/1000
          </Text>
          {!!error && (
            <Text accessibilityRole="alert" style={s.error}>
              {error}
            </Text>
          )}
          <Submit
            label="Submit report"
            disabled={!reason || tooLong}
            busy={busy}
            onPress={submit}
          />
        </>
      )}
    </PostSheet>
  );
}

export const s = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(15,23,42,0.48)',
    justifyContent: 'flex-end',
  },
  sheet: {
    maxHeight: '94%',
    backgroundColor: colors.surface,
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    paddingTop: 12,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingBottom: 10,
    borderBottomWidth: 1,
    borderColor: colors.border,
  },
  heading: { flex: 1, fontSize: 19, fontWeight: '800', color: colors.navy },
  close: {
    width: 48,
    height: 48,
    borderRadius: 22,
    backgroundColor: colors.background,
    alignItems: 'center',
    justifyContent: 'center',
  },
  closeText: { fontSize: 27, color: colors.primaryDark },
  body: { gap: 10, paddingVertical: 14 },
  label: { color: colors.navy, fontSize: 15, fontWeight: '700' },
  input: {
    borderRadius: 12,
    borderColor: colors.border,
    borderWidth: 1,
    minHeight: 48,
    color: colors.text,
    backgroundColor: colors.background,
    paddingHorizontal: 12,
    fontSize: 16,
  },
  bodyInput: { minHeight: 120, paddingVertical: 12, textAlignVertical: 'top' },
  note: { fontSize: 14, color: colors.muted },
  error: { color: '#B42318', fontSize: 14 },
  submit: {
    minHeight: 48,
    borderRadius: 12,
    padding: 12,
    backgroundColor: colors.primaryDark,
    alignItems: 'center',
    justifyContent: 'center',
  },
  submitText: { color: colors.surface, fontWeight: '700', fontSize: 16 },
  disabled: { opacity: 0.48 },
  reasons: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  choice: {
    paddingVertical: 10,
    paddingHorizontal: 13,
    borderRadius: 16,
    minHeight: 48,
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: colors.border,
  },
  active: {
    backgroundColor: colors.primaryDark,
    borderColor: colors.primaryDark,
  },
  reason: { color: colors.navy, fontSize: 14, fontWeight: '600' },
  selected: { color: colors.surface },
});
