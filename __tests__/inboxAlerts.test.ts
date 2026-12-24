import { NativeModules, PermissionsAndroid } from 'react-native';
import { getNotifications, unreadMessages } from '../src/api';
import { readProtectedSession } from '../src/auth';
import {
  checkInBackground,
  setAlerts,
  disableAlerts,
  unreadActivity,
} from '../src/inboxAlerts';
jest.mock('react-native', () => ({
  NativeModules: {
    ThinkerInbox: {
      enabled: jest.fn(),
      configure: jest.fn(),
      update: jest.fn(),
    },
  },
  Platform: { OS: 'android', Version: 36 },
  PermissionsAndroid: {
    PERMISSIONS: { POST_NOTIFICATIONS: 'post' },
    RESULTS: { GRANTED: 'granted' },
    request: jest.fn(),
  },
}));
jest.mock('../src/api', () => ({
  getNotifications: jest.fn(),
  unreadMessages: jest.fn(),
}));
jest.mock('../src/auth', () => ({ readProtectedSession: jest.fn() }));
const native = NativeModules.ThinkerInbox;
const session = {
  userId: 'local',
  token: 'synthetic',
  role: 'Socializer' as const,
  username: 'Test',
};
const page = {
  data: [
    { _id: 'one', isRead: false, message: 'private' },
    { _id: 'two', isRead: true },
  ],
  count: 2,
};
beforeEach(() => {
  jest.resetAllMocks();
  jest.mocked(readProtectedSession).mockResolvedValue(session);
  native.enabled.mockResolvedValue(true);
  jest.mocked(unreadMessages).mockResolvedValue({ first: 2, other: 3 });
  jest.mocked(getNotifications).mockResolvedValue(page);
});
test('permission denial does not schedule background checks', async () => {
  jest.mocked(PermissionsAndroid.request).mockResolvedValue('denied');
  await expect(setAlerts('local', true)).rejects.toThrow('Allow notifications');
  expect(native.configure).not.toHaveBeenCalled();
});
test('explicit opt-in requests permission once and logout can disable without prompting', async () => {
  jest.mocked(PermissionsAndroid.request).mockResolvedValue('granted');
  native.configure.mockResolvedValue(true);
  await setAlerts('local', true);
  await disableAlerts('local');
  expect(native.configure.mock.calls).toEqual([
    ['local', true],
    ['local', false],
  ]);
  expect(PermissionsAndroid.request).toHaveBeenCalledTimes(1);
});
test('a scheduled check only sends totals and an activity cursor to Android', async () => {
  await checkInBackground();
  expect(native.update.mock.calls).toEqual([['local', 5, 1, 'one', true]]);
  expect(PermissionsAndroid.request).not.toHaveBeenCalled();
});
test('no background requests after sign-out or when opted out', async () => {
  jest.mocked(readProtectedSession).mockResolvedValueOnce(null);
  await checkInBackground();
  native.enabled.mockResolvedValueOnce(false);
  await checkInBackground();
  expect(unreadMessages).not.toHaveBeenCalled();
  expect(getNotifications).not.toHaveBeenCalled();
  expect(native.update).not.toHaveBeenCalled();
});
test('a logout during the request suppresses stale alerts', async () => {
  jest
    .mocked(readProtectedSession)
    .mockResolvedValueOnce(session)
    .mockResolvedValueOnce(null);
  await checkInBackground();
  expect(native.update).not.toHaveBeenCalled();
});
test('unavailable activity does not reset the stored count', async () => {
  jest.mocked(getNotifications).mockRejectedValueOnce(Error('offline'));
  await checkInBackground();
  expect(native.update).toHaveBeenCalledWith('local', 5, -1, '', true);
});
test('the foreground activity badge counts unique unread items across pages', async () => {
  jest
    .mocked(getNotifications)
    .mockResolvedValueOnce({
      ...page,
      pagination: { page: 1, hasNextPage: true },
    })
    .mockResolvedValueOnce({
      data: [page.data[0], { _id: 'older', isRead: false }],
      count: 2,
    });
  await expect(unreadActivity(session.token, session.userId)).resolves.toEqual({
    count: 2,
    latest: 'one',
  });
  expect(getNotifications).toHaveBeenLastCalledWith(
    session.token,
    session.userId,
    2,
    50,
  );
});
