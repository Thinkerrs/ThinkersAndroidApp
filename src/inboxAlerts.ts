import { NativeModules, PermissionsAndroid, Platform } from 'react-native';
import { readProtectedSession } from './auth';
import { getNotifications, unreadMessages } from './api';

type Alerts = {
  enabled(owner: string): Promise<boolean>;
  configure(owner: string, value: boolean): Promise<boolean>;
  update(
    owner: string,
    chats: number,
    notifications: number,
    latest: string,
    background: boolean,
  ): void;
};
const native = NativeModules.ThinkerInbox as Alerts | undefined;
export function alertsEnabled(id: string) {
  return native?.enabled(id) ?? Promise.resolve(false);
}
export async function disableAlerts(id: string) {
  try {
    await native?.configure(id, false);
  } catch {
    /* Logout must always clear the keychain. */
  }
}
export async function setAlerts(id: string, enable: boolean) {
  if (!native) throw Error('Android background alerts are unavailable.');
  if (enable && Platform.OS === 'android' && Number(Platform.Version) >= 33) {
    const permission = PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS;
    const result = await PermissionsAndroid.request(permission);
    if (result !== PermissionsAndroid.RESULTS.GRANTED)
      throw Error(
        'Allow notifications in Android settings to get background alerts.',
      );
  }
  const enabled = await native.configure(id, enable);
  if (enable && !enabled)
    throw Error(
      'Allow notifications in Android settings to get background alerts.',
    );
  return enabled;
}
export function total(counts: Record<string, number>) {
  return Object.values(counts).reduce((sum, n) => sum + n, 0);
}
// The service supplies a per-page count, not a total unread badge. Stop once
// the visible 99+ cap is reached. Only a cursor and counters reach Android.
export async function unreadActivity(
  token: string,
  userId: string,
  background = false,
) {
  const ids = new Set<string>();
  let page = 1,
    latest = '';
  while (true) {
    const result = await getNotifications(token, userId, page, 50);
    if (
      !Array.isArray(result?.data) ||
      (result.pagination?.page != null && result.pagination.page !== page)
    )
      throw Error('Invalid activity list');
    for (const row of result.data) {
      if (row._id && !row.isRead) {
        ids.add(row._id);
        if (!latest) latest = row._id;
      }
    }
    if (
      background ||
      ids.size >= 100 ||
      !result.pagination?.hasNextPage ||
      !result.data.length
    )
      break;
    page++;
  }
  return { count: ids.size, latest };
}
export function updateAlerts(
  id: string,
  chats: number,
  count: number,
  latest: string,
  background = false,
) {
  native?.update(id, chats, count, latest, background);
}
export async function checkInBackground() {
  try {
    const saved = await readProtectedSession();
    if (!saved || !(await alertsEnabled(saved.userId))) return;
    const { token, userId } = saved;
    const [messages, activity] = await Promise.all([
      unreadMessages(token, userId).catch(() => null),
      unreadActivity(token, userId, true).catch(() => null),
    ]);
    if ((await readProtectedSession())?.token !== token) return;
    updateAlerts(
      userId,
      messages ? total(messages) : -1,
      activity?.count ?? -1,
      activity?.latest || '',
      true,
    );
  } catch {
    /* Retry on the next scheduled run. Never log tokens or message contents. */
  }
}
