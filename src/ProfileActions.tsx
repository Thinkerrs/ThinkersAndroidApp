import React, { useState } from 'react';
import { Pressable, Text, TextInput, View, StyleSheet } from 'react-native';
import { getMessageContacts, createPost } from './api';
import type { Contact, Publication } from './api';
import { PostSheet, Submit, useSubmission } from './PostForms';
import { useInboxState } from './LiveInbox';
import { shareText } from './chatModel';
import { More, usePages } from './usePages';
import { RequestState } from './RequestState';
import { audiences } from './publishing';
import { colors } from './theme';

function Option({
  label,
  onPress,
  selected,
  disabled,
}: {
  label: string;
  onPress: () => void;
  selected?: boolean;
  disabled?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected, disabled }}
      disabled={disabled}
      onPress={onPress}
      style={[s.button, selected && s.selected]}
    >
      <Text style={[s.label, selected && s.inverse]}>{label}</Text>
    </Pressable>
  );
}
export function ProfileActions({
  person,
  token,
  onPublish,
  shareable,
}: {
  person: Contact;
  token: string;
  onPublish: () => void;
  shareable: boolean;
}) {
  const { userId, go } = useInboxState();
  const [mode, setMode] = useState<'choose' | 'contacts' | 'post'>();
  const [caption, setCaption] = useState('');
  const [visibility, setVisibility] =
    useState<Publication['visibility']>('Friends/Followers');
  const [published, setPublished] = useState(false);
  const task = useSubmission();
  const contacts = usePages(
    userId,
    async page => {
      const result = await getMessageContacts(token, page);
      return { rows: result.contacts, pagination: result.pagination };
    },
    contact => contact.id,
    { enabled: mode === 'contacts' },
  );
  const list = (contacts.data || []).filter(
    c => c.id !== userId && c.id !== person.id,
  );
  function close() {
    setMode(undefined);
    task.clear();
    setCaption('');
    setVisibility('Friends/Followers');
  }
  function publish() {
    if (!shareable) return;
    task.run(async () => {
      const result = await createPost(token, {
        user_id: userId,
        type: 'Post',
        content: shareText(person.id, caption),
        title: '',
        visibility,
      });
      if (result?.status !== 'success')
        throw Error(result?.message || 'Unable to publish this profile.');
      close();
      setPublished(true);
      onPublish();
    });
  }
  return (
    <>
      <View style={s.row}>
        {userId !== person.id && (
          <Option
            label="Message"
            onPress={() => go('messages', person.id, undefined, person)}
          />
        )}
        {shareable && (
          <Option
            label="Spread profile"
            onPress={() => {
              setPublished(false);
              setMode('choose');
            }}
          />
        )}
      </View>
      {published && (
        <Text accessibilityLiveRegion="polite" style={s.label}>
          Profile shared in a post.
        </Text>
      )}
      {mode && shareable && (
        <PostSheet
          title="Spread Profile"
          closeLabel="Close profile sharing"
          busy={task.busy}
          onClose={close}
        >
          <Text style={s.title}>
            {userId === person.id ? 'Your profile' : person.fullName}
          </Text>
          <Text style={s.help}>
            Only a link is shared. Your audience sees the information available
            to them.
          </Text>
          <View style={s.row}>
            <Option
              label="By message"
              selected={mode === 'contacts'}
              disabled={task.busy}
              onPress={() => setMode('contacts')}
            />
            <Option
              label="As a post"
              selected={mode === 'post'}
              disabled={task.busy}
              onPress={() => setMode('post')}
            />
          </View>
          {mode === 'contacts' && (
            <>
              <Text style={s.title}>Choose a recipient</Text>
              <RequestState state={contacts} subject="contacts" />
              {contacts.data && !list.length && !contacts.hasMore && (
                <Text style={s.help}>No other contacts available.</Text>
              )}
              {list.map(c => (
                <Option
                  key={c.id}
                  label={'Send to ' + (c.fullName || 'Thinkers member')}
                  onPress={() => {
                    close();
                    go('messages', c.id, person.id, c);
                  }}
                />
              ))}
              <More list={contacts} label="Load more contacts" />
            </>
          )}
          {mode === 'post' && (
            <>
              <TextInput
                multiline
                value={caption}
                editable={!task.busy}
                maxLength={2000}
                placeholder="Add a caption"
                accessibilityLabel="Profile post caption"
                style={s.input}
                onChangeText={setCaption}
              />
              <Text style={s.title}>Who can see this post?</Text>
              {audiences.map(a => (
                <Option
                  key={a.value}
                  label={a.label}
                  disabled={task.busy}
                  selected={visibility === a.value}
                  onPress={() => setVisibility(a.value)}
                />
              ))}
              {!!task.error && (
                <Text accessibilityRole="alert" style={s.help}>
                  {task.error}
                </Text>
              )}
              <Submit
                label="Publish profile post"
                busy={task.busy}
                onPress={publish}
              />
            </>
          )}
        </PostSheet>
      )}
    </>
  );
}
const s = StyleSheet.create({
  row: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: 8,
  },
  button: {
    minHeight: 44,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 16,
    borderWidth: 1,
    borderColor: colors.primary,
    borderRadius: 12,
    marginVertical: 4,
  },
  selected: { backgroundColor: colors.primaryDark },
  inverse: { color: colors.surface },
  label: { fontSize: 15, color: colors.primaryDark, fontWeight: '700' },
  title: {
    fontSize: 16,
    fontWeight: '700',
    color: colors.text,
    marginVertical: 8,
  },
  help: { color: colors.text, marginBottom: 8 },
  input: {
    minHeight: 80,
    borderRadius: 12,
    padding: 12,
    textAlignVertical: 'top',
    backgroundColor: colors.background,
    color: colors.text,
  },
});
