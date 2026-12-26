import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  useWindowDimensions,
} from 'react-native';
import type { useMessageThreads } from './useMessageThreads';
import { colors } from './theme';
import { changeSelection, marks } from './postFormatting';
import type { Range } from './postFormatting';
import { activeFormats, applyStyle, styleInsertion } from './messageFormatting';
import type { PendingStyle } from './messageFormatting';
import { InlinePreview } from './PostFields';
import { messageLimit } from './chatModel';

type Model = ReturnType<typeof useMessageThreads>;
const emoji = [
  '😀',
  '😂',
  '👍',
  '❤️',
  '🙏',
  '🎉',
  '😊',
  '👏',
  '🙌',
  '🤝',
  '😢',
  '🔥',
];
function Tool({
  name,
  icon,
  press,
  disabled,
  selected,
  expanded,
  stretch = false,
}: {
  name: string;
  icon?: string;
  press: () => void;
  disabled?: boolean;
  selected?: boolean;
  expanded?: boolean;
  stretch?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={name}
      accessibilityState={{ selected, expanded, disabled: !!disabled }}
      disabled={disabled}
      onPress={press}
      style={({ pressed }) => [
        s.tool,
        stretch && s.stretch,
        (pressed || expanded) && s.soft,
        selected && s.active,
        disabled && s.disabled,
      ]}
    >
      <Text
        style={[
          s.label,
          icon && s.icon,
          name === 'Message formatting' && s.bold,
          name === 'Bold' && s.bold,
          name === 'Italic' && s.italic,
          name === 'Underline' && s.underline,
          selected && s.onActive,
        ]}
      >
        {icon || name}
      </Text>
    </Pressable>
  );
}

export function ChatTools({
  model,
  recipient,
  sendButton,
}: {
  model: Model;
  recipient: string;
  sendButton: React.ReactNode;
}) {
  const { thread, edit, picking, attach, removeFile, cancel, removeShare } =
    model;
  const { draft, file, sending } = thread;
  const disabled = !!(sending || thread.private || picking);
  const { height, width } = useWindowDimensions();
  const compact = height < 450 || width < 350;
  const input = useRef<React.ComponentRef<typeof TextInput>>(null);
  const [panel, setPanel] = useState<'format' | 'emoji'>();
  const [preview, showPreview] = useState(false);
  const [selection, select] = useState<Range>();
  const [target, move] = useState<Range>();
  const [pending, arm] = useState<PendingStyle>();
  // Android may send several native revisions before the first formatted
  // value makes it back to the keyboard. Replay only those unmarked edits.
  const inserting = useRef<
    { draft: string; pending: PendingStyle } | undefined
  >(undefined);
  const [warning, warn] = useState('');
  const range = selection || { start: draft.length, end: draft.length };
  const active = panel === 'format' ? activeFormats(draft, range) : {};
  const styles = pending?.markers || [];
  const limit = model.textLimit;
  useEffect(() => {
    if (!draft) {
      inserting.current = undefined;
      select(undefined);
      showPreview(false);
      warn('');
    }
  }, [draft]);
  // A successful text send clears the editor. Keep drafts on failed sends
  // and when the user sends a file independently of the text.
  useEffect(() => {
    if (sending) {
      inserting.current = undefined;
      arm(undefined);
      setPanel(undefined);
      showPreview(false);
    }
  }, [sending]);
  useLayoutEffect(() => {
    if (!target) return;
    const node = input.current;
    node?.focus();
    const frame = requestAnimationFrame(() => {
      move(undefined);
    });
    return () => cancelAnimationFrame(frame);
  }, [target]);

  function update(value: string, next: Range) {
    if (value.length > limit && value.length > draft.length) {
      warn('Not enough space for this change. Shorten the message first.');
      return;
    }
    warn('');
    arm(undefined);
    if (value !== draft) edit(value);
    select(next);
    move(next);
  }
  function toggleStyle(mark: string) {
    inserting.current = undefined;
    if (disabled) return;
    if (range.start === range.end && !active[mark]) {
      const next = styles.includes(mark)
        ? styles.filter(item => item !== mark)
        : [
            ...styles.filter(
              item =>
                !(
                  (mark === '^' && item === '~') ||
                  (mark === '~' && item === '^')
                ),
            ),
            mark,
          ];
      arm(next.length ? { at: range.start, markers: next } : undefined);
      move({ ...range });
      return;
    }
    const result = applyStyle(draft, range, mark, active[mark]);
    update(result.value, result.range);
  }
  function type(value: string) {
    const request = pending ? { draft, pending } : inserting.current;
    if (request) {
      const inserted = styleInsertion(
        request.draft,
        value,
        request.pending,
        !pending,
      );
      if (inserted && inserted.value.length <= limit) {
        inserting.current = request;
        update(inserted.value, inserted.range);
        return;
      }
      warn(
        inserted
          ? 'Not enough space for formatting. Text kept as plain text.'
          : '',
      );
    } else warn('');
    inserting.current = undefined;
    arm(undefined);
    move(undefined);
    select(undefined);
    edit(value);
  }
  function insertEmoji(symbol: string) {
    inserting.current = undefined;
    const inserted = changeSelection(draft, range, symbol, true);
    const result =
      (pending && styleInsertion(draft, inserted.value, pending)) || inserted;
    setPanel(undefined);
    update(result.value, result.range);
  }
  const open = panel === 'format';
  const showEmoji = panel === 'emoji';
  const extra = warning || thread.pickError;
  return (
    <>
      {!!extra && (
        <Text accessibilityRole="alert" style={s.note}>
          {extra}
        </Text>
      )}
      {thread.share && (
        <View style={s.row}>
          <Text style={s.info}>Shared profile</Text>
          <Tool disabled={sending} name="Remove profile" press={removeShare} />
        </View>
      )}
      {file && (
        <View style={s.row}>
          <Text numberOfLines={2} style={s.info}>
            {file.name}
            {sending
              ? ' · ' + thread.progress + '%'
              : draft || thread.share
              ? ' · Text sends separately'
              : ''}
          </Text>
          {sending ? (
            <Tool name="Cancel upload" press={cancel} />
          ) : (
            <Tool name="Remove file" press={removeFile} />
          )}
        </View>
      )}
      {open && preview && !!draft && (
        <ScrollView
          style={[s.preview, compact && s.smallPreview]}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={s.previewContent}
          accessibilityLabel="Message preview"
          nestedScrollEnabled
        >
          <InlinePreview value={draft} />
        </ScrollView>
      )}
      {open && (
        <View style={s.bar}>
          {marks.map(([name, icon, mark]) => (
            <Tool
              key={mark}
              stretch
              name={name}
              icon={icon}
              disabled={disabled}
              selected={!!active[mark] || styles.includes(mark)}
              press={() => toggleStyle(mark)}
            />
          ))}
          <Tool
            name={preview ? 'Hide preview' : 'Preview'}
            expanded={preview}
            disabled={!draft || disabled}
            press={() => showPreview(value => !value)}
          />
        </View>
      )}
      {showEmoji && (
        <ScrollView
          keyboardShouldPersistTaps="handled"
          style={s.emojiTray}
          contentContainerStyle={s.emoji}
          nestedScrollEnabled
        >
          {emoji.map(symbol => (
            <Tool
              key={symbol}
              name={symbol}
              icon={symbol}
              disabled={disabled}
              press={() => insertEmoji(symbol)}
            />
          ))}
        </ScrollView>
      )}
      {draft.length >= limit - 200 && (
        <Text accessibilityLiveRegion="polite" style={s.counter}>
          {draft.length > limit
            ? 'Shorten your message by ' +
              (draft.length - limit) +
              ' characters'
            : draft.length + ' / ' + limit}
          {limit < messageLimit ? ' · Includes space for the profile link' : ''}
        </Text>
      )}
      <View style={s.compose}>
        <Tool
          name="Message formatting"
          icon="Aa"
          expanded={open}
          selected={open || !!pending}
          disabled={disabled}
          press={() => {
            setPanel(open ? undefined : 'format');
            if (open) arm(undefined);
          }}
        />
        <View style={s.field}>
          <TextInput
            ref={input}
            style={[s.input, compact && s.smallInput]}
            placeholder="Write a message"
            placeholderTextColor={colors.muted}
            accessibilityLabel={'Message for ' + recipient}
            multiline
            submitBehavior="newline"
            maxLength={messageLimit}
            value={draft}
            selection={target}
            onChangeText={type}
            onSelectionChange={event => {
              const next = event.nativeEvent.selection;
              if (
                pending &&
                next.end <= draft.length &&
                (next.start !== pending.at || next.end !== pending.at)
              )
                arm(undefined);
              select(next);
            }}
            editable={!disabled}
          />
          <Tool
            name="Emoji"
            icon="🙂"
            expanded={showEmoji}
            disabled={disabled}
            press={() => setPanel(showEmoji ? undefined : 'emoji')}
          />
        </View>
        <Tool
          name="Attach file"
          icon={picking ? '…' : '＋'}
          press={attach}
          disabled={disabled || !!file}
        />
        {sendButton}
      </View>
    </>
  );
}
const s = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  compose: { flexDirection: 'row', alignItems: 'flex-end', paddingVertical: 6 },
  field: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'flex-end',
    minHeight: 48,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.background,
    borderRadius: 21,
    marginLeft: 4,
  },
  input: {
    flex: 1,
    color: colors.text,
    fontSize: 16,
    lineHeight: 21,
    paddingVertical: 11,
    paddingLeft: 12,
    paddingRight: 0,
    minHeight: 46,
    maxHeight: 114,
  },
  smallInput: { maxHeight: 77 },
  tool: {
    minWidth: 44,
    minHeight: 46,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 14,
    paddingHorizontal: 4,
  },
  bar: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    backgroundColor: '#EDF0FF',
    borderRadius: 14,
    marginTop: 5,
    paddingHorizontal: 3,
  },
  stretch: { flexGrow: 1 },
  soft: { backgroundColor: '#DCE2FF' },
  active: { backgroundColor: colors.primaryDark },
  disabled: { opacity: 0.5 },
  label: { color: colors.primaryDark, fontSize: 14, fontWeight: '600' },
  icon: { fontSize: 18 },
  bold: { fontWeight: '800' },
  italic: { fontStyle: 'italic' },
  underline: { textDecorationLine: 'underline' },
  onActive: { color: colors.surface },
  emojiTray: { maxHeight: 100, marginTop: 4 },
  emoji: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center' },
  preview: {
    maxHeight: 92,
    backgroundColor: colors.background,
    borderLeftWidth: 3,
    borderLeftColor: colors.primary,
    borderRadius: 8,
    marginTop: 5,
  },
  smallPreview: { maxHeight: 58 },
  previewContent: { paddingVertical: 6, paddingHorizontal: 12 },
  note: { color: '#A32920', fontSize: 13 },
  counter: {
    textAlign: 'right',
    fontSize: 12,
    color: colors.muted,
    marginVertical: 2,
  },
  info: { flex: 1, color: colors.text },
});
