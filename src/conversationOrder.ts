import type { Contact } from './api';

export type InboxFilter = 'All' | 'Unread' | 'Online';
type Presence = {
  ready: boolean;
  snapshot: boolean;
  online: Record<string, boolean>;
  unread?: Record<string, number>;
};
export function messageTime(timestamp?: string | null) {
  if (!timestamp) return 0;
  const at = Date.parse(timestamp);
  return Number.isFinite(at) && at > 0 ? at : 0;
}

// The contact endpoint selects the correct page of people but returns its
// database lookup in arbitrary order. Sort the combined pages, not each page.
export function orderConversations(
  contacts: Contact[],
  live: Presence,
  activity: Record<string, number>,
) {
  const rows = contacts.map(contact => {
    const id = contact.id;
    const at = Math.max(messageTime(contact.lastMessageAt), activity[id] || 0);
    const unreadCount = live.unread
      ? live.unread[id] || 0
      : contact.unreadCount || 0;
    const isOnline =
      live.ready && (live.online[id] ?? (!live.snapshot && !!contact.isOnline));
    const hasHistory = !!(contact.hasHistory || at || unreadCount);
    const priority = hasHistory
      ? 0
      : isOnline
      ? 1
      : contact.isFollower
      ? 2
      : contact.isFollowing
      ? 3
      : 4;
    return { ...contact, isOnline, unreadCount, hasHistory, priority, at };
  });
  return rows.sort(
    (a, b) =>
      a.priority - b.priority ||
      b.at - a.at ||
      (a.fullName || '').localeCompare(b.fullName || '', undefined, {
        numeric: true,
        sensitivity: 'base',
      }) ||
      a.id.localeCompare(b.id),
  );
}

export function conversationTime(at: number, now = new Date()) {
  if (!at) return '';
  const date = new Date(at);
  if (date.toDateString() === now.toDateString())
    return date.toLocaleTimeString(undefined, {
      hour: 'numeric',
      minute: '2-digit',
    });
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (date.toDateString() === yesterday.toDateString()) return 'Yesterday';
  return date.toLocaleDateString(undefined, {
    day: 'numeric',
    month: 'short',
    year: date.getFullYear() !== now.getFullYear() ? '2-digit' : undefined,
  });
}
