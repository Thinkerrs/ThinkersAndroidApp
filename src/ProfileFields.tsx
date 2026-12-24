import React, { useRef } from 'react';
import {
  Alert,
  Image,
  Linking,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { colors } from './theme';
import { mediaUrl } from './config';
import { useMediaAccess } from './mediaAccess';
import {
  caption,
  entryFor,
  Fields,
  hidden,
  isRecord,
  profileTemplates,
} from './profileSchema';
import {
  assetUrl,
  freshAsset,
  chooseAttachment,
  isAsset,
  AssetType,
} from './profileAssets';

type Props = {
  token: string;
  tab: string;
  data: Fields;
  visitor?: boolean;
  editor?: {
    busy: boolean;
    lock: (v: boolean) => void;
    edit: (data: Fields) => void;
  };
};
type Change = (value: unknown) => void;
const keyLabel = (name: string, parent: string) =>
  name === 'value'
    ? parent === 'socialLink'
      ? 'Link'
      : 'Identifier'
    : name === 'type' && parent === 'socialLink'
    ? 'Platform'
    : caption(name);
function hasValue(value: unknown): boolean {
  if (Array.isArray(value)) return value.some(hasValue);
  if (isRecord(value))
    return 'query' in value || 'capitalQuery' in value
      ? hasValue(value.ans)
      : Object.values(value).some(hasValue);
  return value != null && String(value).trim().length > 0;
}
function openUrl(url: string) {
  Linking.openURL(url).catch(() =>
    Alert.alert('Unable to open', 'No application could open this link.'),
  );
}
function ProfileLogo({ token, path }: { token: string; path: string }) {
  const access = useMediaAccess(token, path);
  if (!access.uri)
    return (
      <Text style={s.note}>
        {access.busy ? 'Loading image…' : 'Image unavailable · Tap to retry'}
      </Text>
    );
  return (
    <Image
      source={{ uri: access.uri }}
      onError={access.failed}
      resizeMode="contain"
      style={s.logo}
    />
  );
}
function DisplayValue({
  value,
  name,
  token,
}: {
  value: string;
  name: string;
  token: string;
}) {
  const text = value.trim();
  if (isAsset(name)) {
    const relative = text.replace(/^https:\/\/api\.thinkersocial\.com/i, '');
    if (assetUrl(relative)) {
      async function open() {
        try {
          openUrl(mediaUrl(await freshAsset(token, relative)));
        } catch {
          Alert.alert(
            'Attachment unavailable',
            'Reload this profile section and try again.',
          );
        }
      }
      return (
        <Pressable
          accessibilityLabel={'Open ' + caption(name)}
          accessibilityRole="link"
          onPress={open}
        >
          {/Logo$/.test(name) ? (
            <ProfileLogo key={relative} token={token} path={relative} />
          ) : (
            <Text style={s.action}>
              Open {name === 'projection' ? 'spreadsheet' : 'PDF'} ↗
            </Text>
          )}
        </Pressable>
      );
    }
    return <Text style={s.note}>Attachment unavailable</Text>;
  }
  return (
    <Text selectable style={s.value}>
      {text
        .split(
          /((?:https?:\/\/|www\.)[^\s]+|\b[\w.-]+\.[a-z]{2,}(?:\/[^\s]*)?)/gi,
        )
        .map((part, index) => {
          const link = index % 2 === 1 && !text.includes('@');
          return link ? (
            <Text
              key={index}
              accessibilityRole="link"
              onPress={() =>
                openUrl(/^https?:\/\//i.test(part) ? part : 'https://' + part)
              }
              style={s.action}
            >
              {part}
            </Text>
          ) : (
            part
          );
        })}
    </Text>
  );
}
export function ProfileFields({ token, tab, data, visitor, editor }: Props) {
  const picking = useRef(false);
  const template = profileTemplates[tab] || {};
  const busy = !!editor?.busy;
  const action = (label: string, press: () => void, remove = false) => (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      disabled={busy}
      style={s.button}
      onPress={press}
    >
      <Text style={remove ? s.remove : s.action}>{label}</Text>
    </Pressable>
  );
  async function attach(kind: AssetType, change: Change) {
    if (!editor || picking.current || busy) return;
    picking.current = true;
    editor.lock(true);
    try {
      const url = await chooseAttachment(token, kind);
      if (url) change(url);
    } catch (error) {
      Alert.alert(
        'Upload failed',
        error instanceof Error ? error.message : 'Please try again.',
      );
    } finally {
      editor.lock(false);
      picking.current = false;
    }
  }

  function group(
    value: Fields,
    shape: Fields,
    change: Change,
    parent = '',
    depth = 0,
  ): React.ReactNode {
    const keys = Object.keys(editor ? { ...shape, ...value } : value);
    return keys.map(name => {
      if (hidden(name, !!visitor) || ['query', 'capitalQuery'].includes(name))
        return null;
      const model = shape[name];
      const val =
        value[name] ??
        (Array.isArray(model)
          ? isRecord(model[0]) &&
            ('query' in model[0] || 'capitalQuery' in model[0])
            ? model
            : []
          : model);
      if (!editor && !hasValue(val)) return null;
      const set: Change = next => change({ ...value, [name]: next });
      const prompt = value.query || value.capitalQuery;
      const label =
        name === 'ans' && typeof prompt === 'string'
          ? prompt
          : keyLabel(name, parent);
      const rowKey = parent + '-' + name;
      if (Array.isArray(val)) {
        const itemShape = entryFor(name, model);
        const fixed =
          isRecord(itemShape) &&
          ('query' in itemShape || 'capitalQuery' in itemShape);
        const addLabel = 'Add ' + label.toLowerCase();
        return (
          <View key={rowKey} style={s.group}>
            <Text style={s.groupTitle}>{label}</Text>
            {val.map((item, i) => {
              if (!editor && !hasValue(item)) return null;
              const update: Change = entry =>
                set(val.map((old, index) => (index === i ? entry : old)));
              const rowName = label + ' ' + (i + 1);
              return (
                <View key={i} style={s.row}>
                  {!fixed && <Text style={s.rowTitle}>{rowName}</Text>}
                  {isRecord(item) ? (
                    group(
                      item,
                      isRecord(itemShape) ? itemShape : {},
                      update,
                      name,
                      depth + 1,
                    )
                  ) : editor ? (
                    <TextInput
                      accessibilityLabel={rowName}
                      placeholder={label}
                      style={s.input}
                      value={String(item ?? '')}
                      editable={!busy}
                      onChangeText={update}
                    />
                  ) : (
                    <DisplayValue
                      token={token}
                      value={String(item)}
                      name={name}
                    />
                  )}
                  {editor &&
                    !fixed &&
                    action(
                      'Remove ' + label.toLowerCase() + ' ' + (i + 1),
                      () => set(val.filter((_, index) => index !== i)),
                      true,
                    )}
                </View>
              );
            })}
            {editor &&
              !fixed &&
              val.length < 100 &&
              action(addLabel, () => set([...val, itemShape]))}
          </View>
        );
      }
      if (isRecord(val))
        return (
          <View key={rowKey} style={s.group}>
            <Text style={s.groupTitle}>{label}</Text>
            {group(val, isRecord(model) ? model : {}, set, name, depth + 1)}
          </View>
        );
      const str = String(val ?? '');
      const readOnly =
        (depth === 0 &&
          ['role', 'fullName', 'username', 'user_name'].includes(name)) ||
        parent === 'contact';
      const long =
        /about|summary|description|discription|philosophy|ans|testimonials|address|abstract|journey|futureGoal/i.test(
          name,
        );
      const hint = /Date$/.test(name)
        ? 'YYYY-MM-DD'
        : /Year$/.test(name)
        ? 'YYYY'
        : label;
      return (
        <View key={rowKey} style={s.field}>
          <Text style={s.label}>{label}</Text>
          {isAsset(name) ? (
            <>
              {!!str && <DisplayValue token={token} value={str} name={name} />}
              {editor && (
                <>
                  <Text style={s.note}>
                    {name === 'pitchDeck'
                      ? 'PDF · 20 MB'
                      : name === 'projection'
                      ? 'XLSX · 20 MB'
                      : 'JPG, PNG, GIF or WebP · 5 MB'}
                  </Text>
                  {action(
                    (str ? 'Replace ' : 'Upload ') + label.toLowerCase(),
                    () => attach(name, set),
                  )}
                  {!!str &&
                    action(
                      'Remove ' + label.toLowerCase(),
                      () => set(''),
                      true,
                    )}
                </>
              )}
            </>
          ) : !editor || readOnly ? (
            <DisplayValue token={token} value={str} name={name} />
          ) : (
            <TextInput
              accessibilityLabel={label}
              editable={!busy}
              placeholder={hint}
              placeholderTextColor={colors.muted}
              style={[s.input, long && s.multiline]}
              value={str}
              onChangeText={set}
              multiline={long}
              autoCapitalize={
                /email|web/i.test(name) || parent === 'socialLink'
                  ? 'none'
                  : 'sentences'
              }
              keyboardType={
                /email/i.test(name)
                  ? 'email-address'
                  : /phone|mobile/i.test(name)
                  ? 'phone-pad'
                  : /year$/i.test(name)
                  ? 'number-pad'
                  : /web/i.test(name) || parent === 'socialLink'
                  ? 'url'
                  : 'default'
              }
            />
          )}
        </View>
      );
    });
  }
  const visible = Object.entries(data).some(
    ([key, v]) => !hidden(key, !!visitor) && hasValue(v),
  );
  if (!editor && !visible)
    return (
      <Text style={s.note}>
        No profile information has been added for this section.
      </Text>
    );
  return (
    <View>
      {!!editor && tab === 'personalInfo' && (
        <Text style={s.note}>
          Contact details come from your registered account.
        </Text>
      )}
      {group(data, template, v => {
        if (isRecord(v)) editor?.edit(v);
      })}
    </View>
  );
}
const s = StyleSheet.create({
  field: { marginTop: 10 },
  label: {
    fontWeight: '600',
    color: colors.muted,
    fontSize: 14,
    marginBottom: 4,
  },
  group: {
    borderTopWidth: 1,
    borderTopColor: colors.border,
    paddingTop: 12,
    marginTop: 16,
  },
  row: {
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  groupTitle: { fontWeight: '700', color: colors.navy, fontSize: 17 },
  rowTitle: {
    fontWeight: '600',
    color: colors.primaryDark,
    fontSize: 14,
    marginBottom: 5,
  },
  input: {
    backgroundColor: colors.surface,
    minHeight: 46,
    borderRadius: 10,
    padding: 10,
    borderWidth: 1,
    borderColor: colors.border,
    color: colors.text,
    fontSize: 15,
  },
  multiline: { minHeight: 90, textAlignVertical: 'top' },
  logo: { height: 110, width: '100%' },
  note: { fontSize: 14, lineHeight: 20, color: colors.muted, marginTop: 8 },
  value: { fontSize: 16, color: colors.navy, lineHeight: 23 },
  action: { fontWeight: '700', color: colors.primaryDark },
  remove: { fontWeight: '600', color: colors.danger },
  button: {
    minHeight: 44,
    justifyContent: 'center',
    alignSelf: 'flex-start',
    paddingHorizontal: 4,
  },
});
