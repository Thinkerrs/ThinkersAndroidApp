import React, { useLayoutEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { colors } from './theme';
import { changeSelection, marks, postRuns } from './postFormatting';
import type { Range } from './postFormatting';

const symbols = [
  '😊',
  '😂',
  '😍',
  '👏',
  '💡',
  '🎉',
  '👍',
  '🙏',
  '❤️',
  '🔥',
  '🤝',
  '🙌',
];
const normal = '0123456789+-=()abcdefghijklmnopqrstuvwxyz';
const raised = '⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻⁼⁽⁾ᵃᵇᶜᵈᵉᶠᵍʰⁱʲᵏˡᵐⁿᵒᵖqʳˢᵗᵘᵛʷˣʸᶻ';
const lowered = '₀₁₂₃₄₅₆₇₈₉₊₋₌₍₎ₐbcdₑfgₕᵢⱼₖₗₘₙₒₚqᵣₛₜᵤᵥwₓyz';

export function runStyle(styles: string[]) {
  return [
    (styles.includes('**') || styles.includes('***')) && s.bold,
    (styles.includes('*') || styles.includes('_') || styles.includes('***')) &&
      s.italic,
    styles.includes('__') && s.underline,
    (styles.includes('^') || styles.includes('~')) && s.script,
  ];
}
export function scriptText(text: string, styles: string[]) {
  const glyphs = styles.includes('^')
    ? raised
    : styles.includes('~')
    ? lowered
    : '';
  if (!glyphs) return text;
  return text.replace(/[0-9a-z+=()-]/g, c => glyphs[normal.indexOf(c)]);
}

export function InlinePreview({ value, title = false }: { value: string; title?: boolean }) {
  if (!value) return null;
  return (
    <Text style={title ? s.title : s.previewText}>
      {postRuns(value).map((run, index) => (
        <Text key={index} style={[runStyle(run.marks), run.url && s.url]}>
          {scriptText(run.text, run.marks)}
        </Text>
      ))}
    </Text>
  );
}

type Props = {
  title: string;
  content: string;
  editing?: boolean;
  busy: boolean;
  onTitle: (value: string) => void;
  onContent: (value: string) => void;
};
type Field = 'title' | 'content';
export function PostFields({
  title,
  content,
  editing = false,
  busy,
  onTitle,
  onContent,
}: Props) {
  const titleRef = useRef<React.ComponentRef<typeof TextInput>>(null);
  const contentRef = useRef<React.ComponentRef<typeof TextInput>>(null);
  const [field, focus] = useState<Field>('content');
  const selection = useRef<Partial<Record<Field, Range>>>({});
  const [showEmoji, toggleEmoji] = useState(false);
  const [preview, showPreview] = useState(false);
  const [error, warn] = useState('');
  const [target, move] = useState<{ key: Field; range: Range } | null>(null);
  useLayoutEffect(() => {
    if (!target) return;
    const node = (target.key === 'title' ? titleRef : contentRef).current;
    node?.focus();
    const { start, end } = target.range;
    const frame = requestAnimationFrame(() => node?.setSelection?.(start, end));
    return () => cancelAnimationFrame(frame);
  }, [target]);
  function change(key: Field, value: string) {
    warn('');
    if (key === 'title') onTitle(value);
    else onContent(value);
  }
  function insert(token: string, emoji = false) {
    if (busy) return;
    const value = field === 'title' ? title : content;
    const range = selection.current[field] || {
      start: value.length,
      end: value.length,
    };
    const result = changeSelection(value, range, token, emoji);
    if (result.value.length > (field === 'title' ? 150 : 100000)) {
      warn(
        field === 'title'
          ? 'Keep the formatted title within 150 characters.'
          : 'Keep the formatted content within 100,000 characters.',
      );
      return;
    }
    selection.current[field] = result.range;
    change(field, result.value);
    move({ key: field, range: result.range });
    toggleEmoji(false);
  }
  function props(key: Field) {
    return {
      ref: key === 'title' ? titleRef : contentRef,
      editable: !busy,
      onFocus: () => focus(key),
      onChangeText: (value: string) => {
        selection.current[key] = undefined;
        focus(key);
        change(key, value);
      },
      onSelectionChange: (event: { nativeEvent: { selection: Range } }) => {
        selection.current[key] = event.nativeEvent.selection;
      },
    };
  }
  return (
    <>
      <Text style={s.label}>Title</Text>
      <TextInput
        {...props('title')}
        value={title}
        style={s.input}
        accessibilityLabel={editing ? 'Post title' : 'Title'}
        placeholder={editing ? 'Post title' : 'Give your content a clear title'}
      />
      <View style={s.row}>
        <Text style={s.label}>Content</Text>
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ expanded: preview }}
          onPress={() => showPreview(!preview)}
          style={s.previewButton}
          accessibilityLabel={preview ? 'Hide preview' : 'Preview post'}
        >
          <Text style={s.accent}>{preview ? 'Hide preview' : 'Preview'}</Text>
        </Pressable>
      </View>
      <View style={s.box}>
        <View style={s.tools}>
          {marks.map(([name, icon, token]) => (
            <Pressable
              key={name}
              accessibilityLabel={name}
              accessibilityRole="button"
              accessibilityHint={'Format the ' + field}
              disabled={busy}
              onPress={() => insert(token)}
              style={({ pressed }) => [s.tool, pressed && s.pressed]}
            >
              <Text
                style={[
                  s.symbol,
                  name === 'Bold' && s.bold,
                  name === 'Italic' && s.italic,
                  name === 'Underline' && s.underline,
                ]}
              >
                {icon}
              </Text>
            </Pressable>
          ))}
          <Pressable
            disabled={busy}
            accessibilityRole="button"
            accessibilityLabel="Insert emoji"
            accessibilityState={{ expanded: showEmoji }}
            style={[s.tool, showEmoji && s.pressed]}
            onPress={() => toggleEmoji(!showEmoji)}
          >
            <Text style={s.symbol}>😊</Text>
          </Pressable>
        </View>
        {showEmoji && (
          <View style={s.choices}>
            {symbols.map(icon => (
              <Pressable
                key={icon}
                style={s.tool}
                accessibilityRole="button"
                accessibilityLabel={'Insert ' + icon}
                disabled={busy}
                onPress={() => insert(icon, true)}
              >
                <Text style={s.symbol}>{icon}</Text>
              </Pressable>
            ))}
          </View>
        )}
        <TextInput
          {...props('content')}
          value={content}
          multiline
          textAlignVertical="top"
          style={s.content}
          accessibilityLabel={editing ? 'Post content' : 'Content'}
          placeholder={
            editing
              ? 'Post content'
              : 'Spread your ideas with the Thinkers community'
          }
        />
      </View>
      <Text style={s.hint}>
        {field === 'title' ? 'Formatting the title' : 'Formatting the content'}{' '}
        · Select text or place the cursor.
      </Text>
      {!!error && (
        <Text style={s.error} accessibilityRole="alert">
          {error}
        </Text>
      )}
      {preview && (
        <View style={s.preview}>
          <Text style={s.accent}>Post preview</Text>
          {!title && !content && (
            <Text style={s.hint}>Start typing to see your post here.</Text>
          )}
          <InlinePreview value={title} title />
          <InlinePreview value={content} />
        </View>
      )}
    </>
  );
}
const s = StyleSheet.create({
  label: { fontSize: 15, fontWeight: '700', color: colors.navy },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
  },
  previewButton: {
    minHeight: 44,
    paddingHorizontal: 6,
    justifyContent: 'center',
  },
  accent: { fontSize: 14, fontWeight: '700', color: colors.primaryDark },
  bold: { fontWeight: '800' },
  italic: { fontStyle: 'italic' },
  underline: { textDecorationLine: 'underline' },
  script: { fontSize: 13 },
  url: { color: colors.primaryDark, textDecorationLine: 'underline' },
  input: {
    color: colors.text,
    fontSize: 16,
    padding: 12,
    minHeight: 48,
    backgroundColor: colors.background,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: 10,
  },
  box: {
    borderWidth: 1,
    borderRadius: 12,
    borderColor: colors.border,
    overflow: 'hidden',
    backgroundColor: colors.background,
  },
  tools: {
    backgroundColor: '#EDF0FF',
    flexDirection: 'row',
    flexWrap: 'wrap',
    borderBottomColor: colors.border,
    borderBottomWidth: 1,
  },
  choices: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    backgroundColor: colors.surface,
  },
  tool: {
    flexGrow: 1,
    minWidth: 44,
    minHeight: 46,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pressed: { backgroundColor: '#D8DEFF' },
  symbol: { color: colors.navy, fontSize: 19, fontWeight: '500' },
  content: {
    minHeight: 124,
    maxHeight: 300,
    fontSize: 16,
    padding: 12,
    color: colors.text,
  },
  hint: { fontSize: 13, color: colors.muted, lineHeight: 18 },
  error: { color: '#A32920', fontSize: 14 },
  preview: {
    padding: 14,
    borderWidth: 1,
    borderRadius: 12,
    borderColor: colors.border,
    gap: 8,
  },
  title: { fontSize: 17, fontWeight: '700', color: colors.navy },
  previewText: { fontSize: 15, lineHeight: 22, color: colors.text },
});
