import React, { useEffect, useRef, useState } from 'react';
import { Alert, Pressable, Text, TextInput, View } from 'react-native';
import {
  getActionUsers,
  getPostTags,
  getUserTags,
  markTagRead,
  memberId,
  searchUsers,
  tagPost,
} from './api';
import type { ListAction, Member, PostTag, UserTag } from './api';
import { useActivity, useReadTag } from './postActivity';
import { PostSheet, Submit, useSubmission, s } from './PostForms';
import { usePages, More } from './usePages';
import { RequestState, useResource } from './RequestState';

type PeopleProps = {
  token: string;
  postId: string;
  onClose: () => void;
  onOpenProfile?: (id: string) => void;
  renderPerson: (person: Member) => React.ReactNode;
};
function idOf(person?: Member) {
  return memberId(person?.user_id) || memberId(person?._id);
}
export function publicName(person: Member) {
  const name = person.fullName?.trim();
  return name && name !== person.username ? name : 'Thinkers member';
}
function ProfileLink({
  person,
  context,
}: {
  person: Member;
  context: PeopleProps;
}) {
  const id = idOf(person);
  return (
    <Pressable
      disabled={!id || !context.onOpenProfile}
      accessibilityRole="button"
      accessibilityLabel={'View profile of ' + publicName(person)}
      onPress={() => {
        context.onClose();
        context.onOpenProfile?.(id);
      }}
    >
      {context.renderPerson(person)}
    </Pressable>
  );
}

const verbs = {
  salute: 'saluted',
  hate: 'hated',
  spread: 'spread',
  saved: 'saved',
};
export function ActionUsers(props: PeopleProps & { action: ListAction }) {
  const { token, postId, action, onClose } = props;
  const list = usePages(
    postId + '/' + action,
    async page => {
      const result = await getActionUsers(token, postId, action, page);
      if (
        !Array.isArray(result?.users) ||
        (result.status && result.status !== 'success')
      )
        throw Error('Invalid people list.');
      return {
        rows: result.users.filter(person => idOf(person)),
        pagination: result.pagination,
      };
    },
    person => idOf(person),
  );
  const users = list.data || [];
  return (
    <PostSheet
      title={'People who ' + verbs[action] + ' this post'}
      closeLabel={'Close ' + action + ' users'}
      onClose={onClose}
    >
      {users.map(user => (
        <ProfileLink key={idOf(user)} person={user} context={props} />
      ))}
      <RequestState state={list} subject="people" />
      {list.data &&
        !list.loading &&
        !list.problem &&
        !users.length &&
        !list.hasMore && <Text style={s.note}>No people to show.</Text>}
      <More list={list} label="Load more people" />
      {list.data && !list.loading && (
        <Pressable
          accessibilityRole="button"
          style={s.choice}
          onPress={list.refresh}
        >
          <Text style={s.reason}>Refresh people</Text>
        </Pressable>
      )}
    </PostSheet>
  );
}

export function TagReadStatus({
  tag,
  token,
  viewerId,
}: {
  tag: UserTag;
  token: string;
  viewerId: string;
}) {
  const activity = useActivity();
  const updated = useReadTag(tag._id);
  const read = updated || !!tag.isRead;
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  async function mark() {
    if (!tag._id || pending.current || read) return;
    pending.current = true;
    setBusy(true);
    try {
      const result = await markTagRead(token, viewerId, tag._id);
      if (result?.status !== 'success')
        throw new Error('Could not confirm this update.');
      activity.markRead(tag._id);
    } catch {
      Alert.alert('Unable to mark as read', 'Please try again.');
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }
  return (
    <View>
      <Text style={s.note}>{read ? 'Read' : 'Unread'}</Text>
      {!read && !!tag._id && (
        <Submit busy={busy} onPress={mark} label="Mark as read" />
      )}
    </View>
  );
}

function MyTagStatus({
  token,
  postId,
  viewerId,
}: {
  token: string;
  postId: string;
  viewerId: string;
}) {
  // The public post list omits receipt IDs. Only query the signed-in recipient's inbox.
  const inbox = useResource(postId, async () =>
    (await getUserTags(token, viewerId)).received.filter(
      tag => (tag.post?._id || tag.post?.post_id) === postId,
    ),
  );
  return (
    <>
      <RequestState state={inbox} subject="your tag status" />
      {inbox.data?.map(tag => (
        <View key={tag._id}>
          <Text style={s.note}>
            You were tagged by {publicName(tag.tagged_by || {})}
          </Text>
          <TagReadStatus tag={tag} token={token} viewerId={viewerId} />
        </View>
      ))}
    </>
  );
}

async function readTags(token: string, id: string) {
  const result = await getPostTags(token, id);
  if (
    !Array.isArray(result?.tags) ||
    (result.status && result.status !== 'success')
  )
    throw Error('Unable to verify existing tags.');
  return result.tags;
}
function contains(rows: PostTag[], id: string) {
  return rows.some(tag => idOf(tag.tagged_user) === id);
}

export function TagPeople(props: PeopleProps & { viewerId: string }) {
  const { token, postId, viewerId, renderPerson } = props;
  const activity = useActivity();
  const current = useResource(postId, () => readTags(token, postId));
  const [confirmed, setConfirmed] = useState<PostTag[]>();
  const rows = confirmed ?? current.data;
  useEffect(() => {
    if (rows) activity.tagTotal(postId, rows.length);
  }, [rows, postId, activity]);
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<Member>();
  const [notice, setNotice] = useState('');
  const { busy, error, run, clear } = useSubmission();
  const term = query.trim();
  const search = usePages(
    term,
    async page => {
      const result = await searchUsers(token, term, 'all', page);
      if (!Array.isArray(result?.users)) throw Error('Invalid search result.');
      return {
        rows: result.users.filter(user => idOf(user)),
        pagination: result.pagination,
      };
    },
    person => idOf(person),
    { delay: 300, enabled: !!term && !selected && !!rows },
  );
  function send() {
    const target = selected;
    const id = idOf(target);
    if (!target || !id || !rows || contains(rows, id)) return;
    run(async () => {
      // The existing endpoint inserts a row on every call. Recheck just before
      // submitting so a retry after a lost acknowledgement cannot tag twice.
      const latest = await readTags(token, postId);
      if (contains(latest, id)) {
        setConfirmed(latest);
        setSelected(undefined);
        throw new Error('This person is already tagged.');
      }
      const result = await tagPost(token, postId, id, viewerId);
      if (result?.status !== 'success')
        throw Error(result?.message || 'Tag was not confirmed.');
      setConfirmed([...latest, { tagged_user: target }]);
      setQuery('');
      setSelected(undefined);
      setNotice(publicName(target) + ' was tagged.');
    });
  }
  return (
    <PostSheet
      title="Tag people"
      closeLabel="Close tags"
      busy={busy}
      onClose={props.onClose}
    >
      <RequestState state={current} subject="tags" />
      {rows && (
        <>
          {selected ? (
            <View>
              {renderPerson(selected)}
              <Submit busy={busy} label="Confirm tag" onPress={send} />
              <Pressable
                style={s.choice}
                disabled={busy}
                accessibilityRole="button"
                onPress={() => {
                  setSelected(undefined);
                  clear();
                }}
              >
                <Text style={s.reason}>Choose another person</Text>
              </Pressable>
            </View>
          ) : (
            <>
              <TextInput
                placeholder="Search by name"
                accessibilityLabel="Search by name"
                style={s.input}
                value={query}
                onChangeText={value => {
                  clear();
                  setQuery(value);
                  setNotice('');
                }}
              />
              {!!term && (
                <>
                  <RequestState state={search} subject="search results" />
                  {search.data?.length === 0 && (
                    <Text style={s.note}>No matching people.</Text>
                  )}
                  {search.data?.map(person => {
                    const id = idOf(person);
                    const exists = contains(rows, id);
                    return (
                      <Pressable
                        key={id}
                        accessibilityRole="button"
                        accessibilityLabel={'Tag ' + publicName(person)}
                        disabled={exists || busy}
                        onPress={() => {
                          clear();
                          setSelected(person);
                        }}
                      >
                        {renderPerson(person)}
                        {exists && <Text style={s.note}>Already tagged</Text>}
                      </Pressable>
                    );
                  })}
                  <More list={search} label="Load more people" />
                </>
              )}
            </>
          )}
          {!!error && (
            <Text accessibilityRole="alert" style={s.error}>
              {error}
            </Text>
          )}
          {!!notice && (
            <Text accessibilityLiveRegion="polite" style={s.label}>
              {notice}
            </Text>
          )}
          <Text style={s.label}>Tagged people ({rows.length})</Text>
          {!busy && !selected && !current.loading && !current.problem && (
            <Pressable
              accessibilityRole="button"
              style={s.choice}
              onPress={() => {
                setConfirmed(undefined);
                setNotice('');
                current.retry();
                if (term) search.refresh();
              }}
            >
              <Text style={s.reason}>Refresh tags</Text>
            </Pressable>
          )}
          {!rows.length && (
            <Text style={s.note}>Nobody has been tagged yet.</Text>
          )}
          {contains(rows, viewerId) && (
            <MyTagStatus token={token} viewerId={viewerId} postId={postId} />
          )}
          {rows.map((tag, index) => (
            <View key={idOf(tag.tagged_user) + '/' + index}>
              <ProfileLink person={tag.tagged_user || {}} context={props} />
              {tag.tagged_by && (
                <Text style={s.note}>
                  Tagged by {publicName(tag.tagged_by)}
                </Text>
              )}
            </View>
          ))}
        </>
      )}
    </PostSheet>
  );
}
