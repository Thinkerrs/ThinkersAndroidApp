import {authenticatedRequest} from './config';

export type PageInfo = {page?: number; limit?: number; total?: number; hasNextPage?: boolean};

export type RemotePost = {
  _id?: string;
  user_id?: string;
  post_id?: string;
  title?: string;
  content?: string;
  text?: string;
  type?: string;
  contentType?: string;
  videoDuration?: number;
  fullName?: string;
  username?: string;
  role?: string;
  user_role?: string;
  createdAt?: string;
  updated_at?: string;
  CreatedTimeStamp?: string;
  user?: {_id?: string; fullName?: string; username?: string; role?: string; user_role?: string; profilePicture?: string | null};
  profilePicture?: string | null;
  numSalute?: number;
  numSpread?: number;
  numSaved?: number;
  numCompliments?: number;
  isSaluted?: boolean;
  isSaved?: boolean;
  isHated?: boolean;
  isSpread?: boolean;
  numHate?: number;
  numTags?: number;
  tags?: unknown[];
  actions?: Array<{user_id?: string; action?: string}>;
  visibility?: string;
  original_user?: {original_user?: {post_id?: string; user_id?: string; username?: string; fullName?: string; user_role?: string; profilePicture?: string; role?: string}};
  metadata?: {media?: {filename?: string; mimetype?: string; originalname?: string}};
  created_at?: string;
};

export type Notification = {
  post_id?: string; type?: string; category?: string;
  _id?: string;
  title?: string;
  message?: string;
  created_at?: string;
  isRead?: boolean;
  actor_id?: string;
  actorDetail?: {fullName?: string; role?: string; profilePicture?: string; profileImage?: string; _id?: string; user_id?: string};
};

export type Message = {
  _id?: string;
  sender: string;
  receiver: string;
  text?: string;
  fileUrl?: string;
  fileName?: string;
  type?: string;
  timestamp?: string;
  isRead?: boolean;
};

export async function getPosts(token: string, userId: string, filters: {type?: string; contentType?: string; fromPage?: string; page?: number; limit?: number; ownerId?: string} = {}) {
  const params = new URLSearchParams({user_id_actions: userId, page: String(filters.page || 1), limit: String(filters.limit || 10)});
  if (filters.ownerId) params.set('user_id', filters.ownerId);
  if (filters.type) params.set('type', filters.type);
  if (filters.contentType) params.set('contentType', filters.contentType);
  if (filters.fromPage) params.set('fromPage', filters.fromPage);
  return authenticatedRequest<{status: string; posts: RemotePost[]; pagination?: {page: number; limit: number; total?: number; hasNextPage?: boolean}}>(`/api/post?${params.toString()}`, token);
}

// Both search routes treat queryString as a regular expression.
function literal(query: string) {
  return query.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export type PostSearch = {query: string; role: string; type: string; area: string; research: string};

export async function searchPosts(token: string, userId: string, filters: PostSearch, page: number) {
  const {query, role, type, area, research} = filters;
  const params = new URLSearchParams({user_id_actions: userId, selected: 'search', page: String(page), limit: '10'});
  if (query.trim()) params.set('queryString', literal(query));
  if (role !== 'all') params.set('selectedRole', role);
  if (type !== 'all') params.set('selectedType', type);
  // The search route only applies the duration boundary for contentType or activeTab.
  if (type === 'video' || type === 'document') params.set('contentType', type);
  if (type === 'small') params.set('activeTab', 'small');
  if (area) params.set('selectedArea', area);
  if (area && research) params.set('selectedResearch', research);
  return authenticatedRequest<{status: string; posts: RemotePost[]; pagination?: PageInfo}>('/api/post/search?' + params.toString(), token);
}

export async function getFeed(token: string, userId: string, page = 1) {
  return getPosts(token, userId, {page});
}

export type ListAction = 'salute' | 'hate' | 'spread' | 'saved';
export type Member = {user_id?: string; _id?: string; fullName?: string; username?: string; user_role?: string; role?: string; profilePicture?: string | null};
export type PostTag = {tagged_user?: Member; tagged_by?: Member; tagged_at?: string};

export async function getActionUsers(token: string, postId: string, action: ListAction, page = 1) {
  return authenticatedRequest<{status: string; users: Member[]; pagination?: {page?: number; hasNextPage?: boolean; total?: number}}>(`/api/post/action-users?post_id=${encodeURIComponent(postId)}&action=${action}&page=${page}&limit=20`, token);
}

export async function searchUsers(token: string, query: string, role = 'all', page = 1) {
  const params = new URLSearchParams({queryString: literal(query), selectedRole: role, page: String(page), limit: '20'});
  const result = await authenticatedRequest<{pagination?: PageInfo; users: Array<Member & {user_id: string; profileImage?: string | null}>}>(`/api/user/search?${params.toString()}`, token);
  // The search route calls this field profileImage, unlike post and profile routes.
  return {pagination: result.pagination, users: result.users.map(user => ({...user, profilePicture: user.profilePicture || user.profileImage}))};
}

export async function getNotifications(token: string, userId: string, page = 1, limit = 20) {
  return authenticatedRequest<{data: Notification[]; count: number; pagination?: PageInfo}>(`/api/notifications?user_id=${encodeURIComponent(userId)}&page=${page}&limit=${limit}`, token);
}

export async function getProfileTab(token: string, userId: string, tab: string) {
  return authenticatedRequest<{status: string; tab: string; role?: string; isOwner?: boolean; data?: Record<string, unknown>}>('/api/profile', token, {method: 'POST', body: JSON.stringify({user_id: userId, tab})});
}

export async function updateProfile(token: string, userId: string, tab: string, data: Record<string, unknown>) {
  return authenticatedRequest<{status: string; data?: Record<string, unknown>; message?: string}>('/api/profile', token, {method: 'PATCH', body: JSON.stringify({user_id: userId, tab, data}, (key, value) =>
    ['pitchDeck', 'projection', 'companyLogo', 'entityLogo'].includes(key) && typeof value === 'string' && value.startsWith('/uploads/profile-assets/')
      ? value.split('?')[0] : value)});
}

export type Compliment = {
  _id: string;
  user_id?: string;
  fullName?: string;
  profilePicture?: string | null;
  role?: string;
  user?: {fullName?: string; role?: string; profilePicture?: string | null};
  reply: string;
  complimented_at?: string;
  parent_compliment_id?: string;
  replies?: Compliment[];
};

export async function getPostComments(token: string, postId: string, page = 1) {
  return authenticatedRequest<{
    status?: string;
    compliments: Compliment[];
    pagination?: {page: number; limit: number; total: number; hasNextPage: boolean};
  }>(`/api/post/compliments?post_id=${encodeURIComponent(postId)}&page=${page}&limit=20`, token);
}

export async function toggleFollow(token: string, userId: string, targetUserId: string) {
  return authenticatedRequest<{status: string; isFollowing?: boolean; message?: string}>('/api/follow', token, {method: 'POST', body: JSON.stringify({user_id: userId, target_user_id: targetUserId})});
}

export async function getFollowStatus(token: string, userId: string, targetUserId: string) {
  return authenticatedRequest<{status: string; isFollowing: boolean}>(`/api/follow/isFollowing?user_id=${encodeURIComponent(userId)}&target_user_id=${encodeURIComponent(targetUserId)}`, token);
}

export async function getProfilePosts(token: string, viewerId: string, ownerId: string, type?: string, contentType?: string) {
  return getPosts(token, viewerId, {ownerId, fromPage: type === 'Blog' ? 'profileBlogs' : contentType ? `profile${contentType}` : 'profilePosts', type, contentType});
}

export async function getSavedPosts(token: string, viewerId: string, ownerId: string, page = 1) {
  return authenticatedRequest<{status: string; posts: RemotePost[]; pagination?: PageInfo}>(`/api/post/saved?user_id=${encodeURIComponent(ownerId)}&user_id_actions=${encodeURIComponent(viewerId)}&page=${page}&limit=10`, token);
}

export async function addPostComment(token: string, userId: string, postId: string, reply: string, parentId?: string) {
  return authenticatedRequest<{status: string; message?: string}>('/api/post/compliment', token, {method: 'POST', body: JSON.stringify({user_id: userId, post_id: postId, reply, parent_compliment_id: parentId})});
}

// Only coalesce concurrent reads of the same member for the same signed-in viewer.
// No resolved profile, failed request or credential remains in this map.
const pendingMembers = new Map<string,ReturnType<typeof readMember>>();
export function getUserDetail(token: string, userId: string, currentUserId = userId) {
  const key=JSON.stringify([token,currentUserId,userId]);
  const pending=pendingMembers.get(key);
  if (pending) return pending;
  const result=readMember(token,userId,currentUserId).finally(()=>pendingMembers.delete(key));
  pendingMembers.set(key,result);
  return result;
}
function readMember(token:string,userId:string,currentUserId:string) {
  return authenticatedRequest<{status?: string; user?: RemotePost & {user_id?: string; fullName?: string; username?: string; user_role?: string; country?: string; email?: string; phone?: string; countryCode?: string}; profile?: Record<string, unknown>}>(`/api/userdetail?user_id=${encodeURIComponent(userId)}&current_user_id=${encodeURIComponent(currentUserId)}`, token);
}

export async function toggleSalute(token: string, userId: string, postId: string, action: 'salute' | 'hate' = 'salute') {
  return authenticatedRequest<{status: string; message?: string}>('/api/post/salute', token, {method: 'POST', body: JSON.stringify({user_id: userId, post_id: postId, action})});
}

export async function toggleSave(token: string, userId: string, postId: string) {
  return authenticatedRequest<{status: string; message?: string}>('/api/post/save', token, {method: 'POST', body: JSON.stringify({user_id: userId, post_id: postId})});
}

export async function toggleSpread(token: string, postId: string) {
  return authenticatedRequest<{status: string; message?: string; spread?: boolean; numSpread?: number; insertedId?: string}>('/api/post/spread', token, {method: 'POST', body: JSON.stringify({post_id: postId})});
}

export const reportReasons = ['Spam', 'Harassment', 'Hate speech', 'False information', 'Inappropriate content', 'Copyright violation', 'Other'] as const;
export type ReportReason = (typeof reportReasons)[number];
export async function reportPost(token: string, postId: string, reason: ReportReason, description: string) {
  return authenticatedRequest<{status: string; message?: string}>('/api/post/report', token, {method: 'POST', body: JSON.stringify({post_id: postId, reason, description})});
}

export async function deletePost(token: string, postId: string) {
  return authenticatedRequest<{status: string; message?: string}>('/api/post/delete', token, {method: 'DELETE', body: JSON.stringify({post_id: postId})});
}

export async function updatePostVisibility(token: string, postId: string, visibility: 'Public' | 'Friends/Followers' | 'Lock') {
  return authenticatedRequest<{status: string; message?: string}>('/api/post/update', token, {method: 'PATCH', body: JSON.stringify({post_id: postId, visibility})});
}

export type PostEdit = {title?: string; content?: string};
export function editPost(token: string, postId: string, fields: PostEdit) {
  return authenticatedRequest<{status: string; message?: string}>('/api/post/update', token, {
    method: 'PATCH', body: JSON.stringify({post_id: postId, title: fields.title, content: fields.content}),
  });
}

export function getPostTags(token: string, postId: string) {
  return authenticatedRequest<{status?: string; tags: PostTag[]}>(`/api/post/tags?post_id=${encodeURIComponent(postId)}`, token);
}

export async function tagPost(token: string, postId: string, taggedUserId: string, taggedByUserId: string) {
  return authenticatedRequest<{status: string; message?: string}>('/api/post/tag', token, {method: 'POST', body: JSON.stringify({post_id: postId, tagged_user_id: taggedUserId, tagged_by_user_id: taggedByUserId})});
}

export type Relation = 'friends' | 'following' | 'followers';

export function memberId(value: unknown): string {
  if (typeof value === 'string') return value.trim();
  if (!value || typeof value !== 'object') return '';
  const nested = value as {_id?: unknown; id?: unknown; user_id?: unknown};
  const id = nested._id || nested.id || nested.user_id;
  return typeof id === 'string' ? id.trim() : '';
}
type Person = {profileImage?: string | null; fullName?: string; profilePicture?: string | null; role?: string; user_role?: string};
type RelationRecord = Person & {
  _id?: string;
  user_id?: string | (Person & {_id: string});
  target_user_id?: string | (Person & {_id: string});
  user_details?: Person;
};

export async function getConnections(token: string, userId: string, relation: Relation, page?: number) {
  const key = relation === 'following' ? 'followings' : relation;
  const result = await authenticatedRequest<Partial<Record<"followings" | "followers" | "friends", (RelationRecord | string)[]>> & {pagination?: PageInfo}>(
    `/api/follow/${relation}?user_id=${encodeURIComponent(userId)}${page ? `&page=${page}&limit=20` : ''}`, token,
  );
  if (!Array.isArray(result[key])) throw new Error('Missing connections');
  const seen = new Set<string>();
  const rows = result[key].flatMap(item => {
    if (!item) return [];
    const row: RelationRecord = typeof item === 'string' ? {_id: item} : item;
    // A follow record's _id identifies the relationship, not the member.
    const raw = relation === 'following' ? row.target_user_id : row.user_id;
    const id = memberId(raw) || (relation === 'friends' || typeof item === 'string' ? memberId(row._id) : '');
    if (!id || seen.has(id)) return [];
    seen.add(id);
    const person = {...row, ...(typeof raw === 'object' ? raw : {}),...row.user_details};
    return [{id, fullName: person.fullName, role: person.user_role || person.role, profilePicture: person.profilePicture || person.profileImage}];
  });
  return {rows, pagination: result.pagination};
}

export async function getRelationIds(token: string, userId: string, relation: Relation) {
  return (await getConnections(token, userId, relation)).rows.map(row => row.id);
}

export type UserTag = {
  _id: string;
  post: RemotePost;
  tagged_at?: string;
  tagged_to?: Person & {_id?: string};
  tagged_by?: Person & {_id?: string};
  isRead?: boolean;
};

export function getUserTags(token: string, userId: string, page?: number) {
  return authenticatedRequest<{received: UserTag[]; sent: UserTag[]; pagination?: {received?: PageInfo; sent?: PageInfo}}>(
    `/api/post/tags/user?user_id=${encodeURIComponent(userId)}${page ? `&page=${page}&limit=20` : ''}`, token,
  );
}

export function markTagRead(token: string, userId: string, tagId: string) {
  return authenticatedRequest<{status: string}>('/api/post/tag/read', token, {
    method: 'PATCH', body: JSON.stringify({tag_id: tagId, userId}),
  });
}

export async function getStats(token: string, userId: string) {
  return authenticatedRequest<{status: string; counts: Record<string, number>}>(`/api/user/stats?user_id=${encodeURIComponent(userId)}`, token);
}

export async function getPrivacy(token: string, userId: string) {
  const result = await authenticatedRequest<{success: boolean; data?: Record<string, unknown>; message?: string}>(`/api/settings/privacy/${encodeURIComponent(userId)}`, token);
  // The service returns success=false and an empty object for a new account.
  if (!result?.data || typeof result.data !== 'object' || Array.isArray(result.data) ||
    (result.success !== true && !(result.success === false && !result.message && !Object.keys(result.data).length))) {
    throw new Error('Privacy settings are unavailable.');
  }
  return result.data;
}

export async function getMessages(token: string, userId: string, otherUserId: string, page = 1, limit: 1 | 50 = 50, signal?: AbortSignal) {
  return authenticatedRequest<{messages: Message[]; pagination?: PageInfo}>(`/api/user/messages?user1=${encodeURIComponent(userId)}&user2=${encodeURIComponent(otherUserId)}&page=${page}&limit=${limit}`, token, {signal});
}

export type Contact = {id: string; lastMessageAt?: string | null; hasHistory?: boolean; isFollower?: boolean; isFollowing?: boolean; username?: string; fullName?: string; profilePicture?: string | null; role?: string; user_role?:string; isOnline?: boolean; unreadCount?: number};

export async function getMessageContacts(token: string, page: number | 'all' = 1) {
  return authenticatedRequest<{pagination?: PageInfo; contacts: Contact[]}>(page === 'all' ? '/api/user/message-contacts' : `/api/user/message-contacts?page=${page}&limit=20`, token);
}

export async function sendMessage(token: string, sender: string, receiver: string, text: string) {
  return authenticatedRequest<{status: string; message?: string}>('/api/user/messages', token, {
    method: 'POST',
    body: JSON.stringify({sender, receiver, text}),
  });
}

export type Publication = {user_id: string; title: string; content: string; visibility: 'Public' | 'Friends/Followers' | 'Lock'; type: 'Post' | 'Blog'};
export type Published = {status: string; message?: string; insertedId?: string};
export function createPost(token: string, data: Publication) {
  return authenticatedRequest<Published>('/api/post', token, {
    method: 'POST', body: JSON.stringify(data),
  });
}

export async function uploadProfileImage(token: string, asset: {uri: string; name: string; type: string}) {
  const body = new FormData();
  body.append('profileImage', asset as unknown as Blob);
  return authenticatedRequest<{status: string; profilePicture?: string}>('/api/upload-profile-pic', token, {
    method: 'POST',
    body,
    headers: {},
  });
}

export async function uploadProfileAsset(token: string, asset: {uri: string; name: string; type: string}, assetType: 'entityLogo' | 'companyLogo' | 'pitchDeck' | 'projection') {
  const body = new FormData();
  body.append('asset', asset as unknown as Blob);
  body.append('assetType', assetType);
  return authenticatedRequest<{status: string; url?: string}>('/api/profile/upload-asset', token, {
    method: 'POST',
    body,
    headers: {},
  });
}

export async function unreadMessages(token: string, receiver: string) {
  const result = await authenticatedRequest<{status: string; unreadCounts: Record<string, number>}>(
    '/api/user/messages/unread-counts?receiver=' + encodeURIComponent(receiver), token,
  );
  if (result?.status !== 'success' || !result.unreadCounts || typeof result.unreadCounts !== 'object') throw Error('Unread counts unavailable.');
  return Object.fromEntries(Object.entries(result.unreadCounts).filter(([, n]) => Number.isSafeInteger(n) && n > 0));
}

export async function markMessagesRead(token: string, receiver: string, sender: string) {
  const result = await authenticatedRequest<{status: string}>('/api/user/messages/read', token, {
    method: 'PATCH', body: JSON.stringify({sender, receiver}),
  });
  if (result?.status !== 'success') throw Error('The conversation is still unread.');
}

export async function markAlertRead(token: string, userId: string, id: string) {
  const result = await authenticatedRequest<{status: string}>('/api/notifications/read', token, {
    method: 'PATCH', body: JSON.stringify({notification_id: id, user_id: userId}),
  });
  if (result?.status !== 'success') throw Error('Could not mark notification as read.');
}

export async function notificationPost(token: string, id: string) {
  const result = await authenticatedRequest<{data: RemotePost}>('/api/post/single?post_id=' + encodeURIComponent(id), token);
  if (!result?.data || (result.data._id || result.data.post_id) !== id) throw Error('Post unavailable.');
  return result.data;
}
