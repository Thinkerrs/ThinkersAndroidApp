import { getPosts, getRelationIds, memberId } from './api';
import type { RemotePost, Relation } from './api';
import type { FeedTab } from './types';

const pageSize = 10;
const relationships: Record<Exclude<FeedTab, 'Global'>, Relation> = {
  Friends: 'friends',
  Following: 'following',
  Followers: 'followers',
};

export function postOwnerId(post: RemotePost) {
  return memberId(post.user_id) || memberId(post.user);
}

export type FeedCursor = {
  filter: FeedTab;
  members?: ReadonlySet<string>;
  next: number;
  exhausted: boolean;
  remaining: RemotePost[];
  seen: ReadonlySet<string>;
  lastBatch?: string;
};

// The server can restrict a post query to one author. For larger connection
// lists, scan viewer-authorized batches in server order. Keep only matching
// rows beyond this page and never commit a partial scan on failure.
export async function readFeedPage(
  token: string,
  viewer: string,
  filter: FeedTab,
  previous: FeedCursor | undefined,
  deleted: ReadonlySet<string>,
  isCurrent: () => boolean,
) {
  const start = previous?.filter === filter ? previous : undefined;
  const members =
    filter === 'Global'
      ? undefined
      : start?.members ??
        new Set(await getRelationIds(token, viewer, relationships[filter]));
  if (!isCurrent()) return;
  const single = members?.size === 1 ? Array.from(members)[0] : undefined;
  const limit = members && !single ? 50 : pageSize;
  const seen = new Set(start?.seen);
  const rows = (start?.remaining || []).filter(
    row => !deleted.has(row._id || row.post_id || ''),
  );
  // Previously buffered rows may predate edits on a different screen.
  const buffered = rows.length;
  let next = start?.next ?? 1;
  let exhausted = start?.exhausted ?? members?.size === 0;
  let lastBatch = start?.lastBatch;
  while (!exhausted && rows.length < pageSize) {
    const result = await getPosts(token, viewer, {
      page: next,
      limit,
      ownerId: single,
    });
    if (!isCurrent()) return;
    if (!Array.isArray(result?.posts)) throw new Error('Missing posts');
    const { posts, pagination } = result;
    if (pagination?.page !== undefined && pagination.page !== next)
      throw new Error('Unexpected feed page.');
    const batch = posts.map(post => post._id || post.post_id).join(',');
    if (batch && batch === lastBatch && pagination?.hasNextPage)
      throw new Error('The feed did not advance.');
    lastBatch = batch;
    next++;
    const more = pagination?.hasNextPage ?? posts.length === limit;
    if (!posts.length && more) throw new Error('Incomplete feed page.');
    exhausted = !more;
    for (const post of posts) {
      if (members && !members.has(postOwnerId(post))) continue;
      const id = post._id || post.post_id;
      if (id && (deleted.has(id) || seen.has(id))) continue;
      if (id) seen.add(id);
      rows.push(post);
    }
    // Global already uses ten visible items per server page.
    if (!members) break;
  }
  const cursor: FeedCursor = {
    filter,
    members,
    next,
    exhausted,
    remaining: rows.slice(pageSize),
    seen,
    lastBatch,
  };
  return {
    posts: rows.slice(0, pageSize),
    fresh: rows.slice(buffered),
    hasMore: cursor.remaining.length > 0 || !exhausted,
    cursor,
  };
}
