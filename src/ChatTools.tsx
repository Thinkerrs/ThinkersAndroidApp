import React, { useRef, useState } from 'react';
import {
  Keyboard,
  Pressable,
  Text,
  View,
  StyleSheet,
  TextInput,
} from 'react-native';
import type { useMessageThreads } from './useMessageThreads';
import { colors } from './theme';

type Model = ReturnType<typeof useMessageThreads>;
const marks = [
  ['Bold', 'B', '**'],
  ['Italic', 'I', '*'],
  ['Underline', 'U', '__'],
];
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
export function Formatted({ value }: { value: string }) {
  // Interpret only the web composer's paired text markers. Never render HTML.
  const parts = value.split(
    /(\*\*\*[^*]+\*\*\*|\*\*[^*]+\*\*|__[^_]+__|\*[^*]+\*)/g,
  );
  return (
    <>
      {parts.map((part, i) => {
        if (i % 2 === 0) return part;
        const width = part.startsWith('***')
          ? 3
          : part.startsWith('**') || part.startsWith('__')
          ? 2
          : 1;
        const body = part.slice(width, -width);
        return (
          <Text
            key={i}
            style={
              part.startsWith('__')
                ? s.underline
                : width === 1
                ? s.italic
                : width === 3
                ? [s.bold, s.italic]
                : s.bold
            }
          >
            {body.includes('*') || body.includes('__') ? (
              <Formatted value={body} />
            ) : (
              body
            )}
          </Text>
        );
      })}
    </>
  );
}
function Tool({
  name,
  icon,
  press,
  disabled,
}: {
  name: string;
  icon?: string;
  press: () => void;
  disabled?: boolean;
}) {
  return (
    <Pressable
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={name}
      onPress={press}
      style={s.tool}
    >
      <Text
        style={[
          s.label,
          name === 'Bold' && s.bold,
          name === 'Italic' && s.italic,
          name === 'Underline' && s.underline,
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
  inputStyle,
}: {
  model: Model;
  recipient: string;
  sendButton: React.ReactNode;
  inputStyle: React.ComponentProps<typeof TextInput>['style'];
}) {
  const [open, toggle] = useState(false);
  const input = useRef<React.ComponentRef<typeof TextInput>>(null);
  const selection = useRef<{ start: number; end: number } | undefined>(
    undefined,
  );
  const { thread, edit, picking, attach, removeFile, cancel, removeShare } =
    model;
  const { draft, file, sending } = thread;
  const disabled = sending || thread.private || picking;
  function insert(symbol: string, format = false) {
    const sel = selection.current;
    const range = sel && sel.start !== sel.end;
    const start =
      format && !range ? 0 : Math.min(sel?.start ?? draft.length, draft.length);
    const end =
      format && !range
        ? draft.length
        : Math.min(sel?.end ?? draft.length, draft.length);
    const selected = draft.slice(start, end);
    const unwrap =
      format &&
      selected.length >= symbol.length * 2 &&
      selected.startsWith(symbol) &&
      selected.endsWith(symbol);
    const text = unwrap
      ? selected.slice(symbol.length, -symbol.length)
      : format
      ? symbol + selected + symbol
      : symbol;
    const cursor = start + (format && !selected ? symbol.length : text.length);
    edit(draft.slice(0, start) + text + draft.slice(end));
    toggle(false);
    selection.current = { start: cursor, end: cursor };
    input.current?.focus();
    requestAnimationFrame(() =>
      input.current?.setNativeProps({
        selection: { start: cursor, end: cursor },
      }),
    );
  }
  return (
    <>
      {thread.pickError && (
        <Text accessibilityRole="alert" style={s.note}>
          {thread.pickError}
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
      {open && (
        <View style={s.emoji}>
          {emoji.map(symbol => (
            <Tool
              disabled={disabled}
              key={symbol}
              name={symbol}
              press={() => insert(symbol)}
            />
          ))}
        </View>
      )}
      <View style={[s.row, s.wrap]}>
        {marks.map(([name, icon, marker]) => (
          <Tool
            key={name}
            disabled={disabled}
            name={name}
            icon={icon}
            press={() => insert(marker, true)}
          />
        ))}
        <Tool
          name="Emoji"
          icon="🙂"
          press={() => {
            if (!open) Keyboard.dismiss();
            toggle(!open);
          }}
          disabled={disabled}
        />
        <Tool
          name="Attach file"
          icon={picking ? '…' : '＋ File'}
          press={attach}
          disabled={disabled || !!file}
        />
      </View>
      <View style={s.row}>
        <TextInput
          ref={input}
          style={inputStyle}
          placeholder="Write a message"
          accessibilityLabel={'Message for ' + recipient}
          value={draft}
          onChangeText={text => {
            selection.current = undefined;
            edit(text);
          }}
          onSelectionChange={event => {
            selection.current = event.nativeEvent.selection;
          }}
          editable={!disabled}
        />
        {sendButton}
      </View>
    </>
  );
}
const s = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 4,
  },
  note: { color: colors.text },
  info: { flex: 1, color: colors.text },
  wrap: { flexWrap: 'wrap' },
  emoji: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center' },
  tool: {
    minHeight: 48,
    minWidth: 48,
    justifyContent: 'center',
    alignItems: 'center',
  },
  label: { color: colors.primaryDark, fontSize: 16 },
  bold: { fontWeight: '800' },
  italic: { fontStyle: 'italic' },
  underline: { textDecorationLine: 'underline' },
});
