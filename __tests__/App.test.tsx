import React from 'react';
import * as Keychain from 'react-native-keychain';
import {
  AppState,
  BackHandler,
  Alert,
  Pressable,
  TextInput,
  ScrollView,
} from 'react-native';
import { act, create } from 'react-test-renderer';
import type { ReactTestInstance, ReactTestRenderer } from 'react-test-renderer';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { launchImageLibrary } from 'react-native-image-picker';
import App from '../App';
import { RouteScroll } from '../src/navigation';
import { authenticatedRequest, onSessionExpired } from '../src/config';
import { restoreSession, login } from '../src/auth';
import { appConfig } from '../src/config';
import type { Role } from '../src/theme';

jest.mock('react-native/Libraries/Components/Pressable/Pressable', () => ({
  default: 'Pressable',
}));
jest.mock('react-native-image-picker', () => ({
  launchImageLibrary: jest.fn(),
}));
jest.mock('react-native-video', () => 'Video');
jest.mock('react-native-safe-area-context', () => ({
  SafeAreaProvider: 'SafeAreaProvider',
  SafeAreaView: 'SafeAreaView',
  useSafeAreaInsets: () => ({ top: 24, bottom: 18, left: 0, right: 0 }),
}));
jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(),
  setItem: jest.fn(),
  removeItem: jest.fn(),
}));
jest.mock('../src/socket', () => ({
  connectThinkerSocket: () => ({ on: jest.fn(), disconnect: jest.fn() }),
}));

jest.mock('react-native-keychain', () => ({
  ACCESSIBLE: { WHEN_UNLOCKED_THIS_DEVICE_ONLY: 'WhenUnlocked' },
  STORAGE_TYPE: { AES_GCM_NO_AUTH: 'AES_GCM_NO_AUTH' },
  getGenericPassword: jest.fn(),
  setGenericPassword: jest.fn(),
  resetGenericPassword: jest.fn(),
}));

const owner = { userId: 'me', username: 'Tester', token: 'test-session' };
const contacts = [
  { id: 'a', fullName: 'Alex', username: 'alex' },
  { id: 'b', fullName: 'Blair', username: 'blair' },
];
const post = {
  _id: 'first',
  user_id: 'me',
  user_role: 'Investor',
  fullName: 'Tester',
  content: 'A'.repeat(300),
  created_at: '2026-11-18T12:00:00Z',
  type: 'Post',
  contentType: 'picture',
  metadata: { media: { filename: 'photo.jpg' } },
};
function response(data: unknown, status = 200) {
  return {
    ok: status < 400,
    status,
    text: async () => JSON.stringify(data),
    json: async () => data,
  };
}
function delayed() {
  let resolve!: (value: ReturnType<typeof response>) => void;
  const promise = new Promise<ReturnType<typeof response>>(done => {
    resolve = done;
  });
  return { promise, resolve };
}
function section(tab: string, data: Record<string, unknown>) {
  return response({ status: 'success', isOwner: true, tab, data });
}
const overview = {
  user_id: 'me',
  fullName: 'Tester',
  role: 'Socializer',
  username: 'tester',
  aboutUser: 'About me',
  testimonials: '',
};
type Body = Record<string, string>;
type Handler = (
  body: Body,
  path: string,
) => ReturnType<typeof response> | Promise<ReturnType<typeof response>>;
let routes: Record<string, Handler>;
const calls: Array<{ method: string; path: string; body: Body }> = [];
const requests = (method: string, path: string) =>
  calls.filter(c => c.method === method && c.path.startsWith(path));
let tree: ReactTestRenderer;
const originalFetch = globalThis.fetch;
beforeEach(() => {
  jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  calls.length = 0;
  jest.mocked(Keychain.getGenericPassword).mockResolvedValue(false);
  jest
    .mocked(Keychain.setGenericPassword)
    .mockResolvedValue({
      service: 'test',
      storage: Keychain.STORAGE_TYPE.AES_GCM_NO_AUTH,
    });
  jest.mocked(Keychain.resetGenericPassword).mockResolvedValue(true);
  routes = {
    'GET /api/session': () => response({ status: 'success' }),
    'GET /api/post': () => response({ posts: [] }),
    'GET /api/userdetail': () =>
      response({ user: { fullName: 'Tester', role: 'Socializer' } }),
    'GET /api/user/stats': () => response({ counts: { posts: 1 } }),
    'GET /api/profile': () => response({}, 404),
    'POST /api/profile': body =>
      section(
        body.tab,
        body.tab === 'overview' ? overview : { areaOfInterest: 'Science' },
      ),
    'PATCH /api/profile': () => response({ status: 'success' }),
    'GET /api/user/message-contacts': () => response({ contacts }),
    'GET /api/user/messages': () => response({ messages: [] }),
    'POST /api/user/messages': () => response({ status: 'success' }),
  };
  globalThis.fetch = jest.fn(async (url: string, init: RequestInit = {}) => {
    const path = url.slice(appConfig.apiBaseUrl.length);
    const method = init.method || 'GET';
    const body =
      typeof init.body === 'string' ? JSON.parse(init.body) : init.body;
    calls.push({ method, path, body });
    const handler = routes[method + ' ' + path.split('?')[0]];
    if (!handler) throw Error('Unexpected offline request ' + path);
    return handler(body, path);
  }) as unknown as typeof fetch;
});
afterEach(async () => {
  await act(async () => {
    tree?.unmount();
  });
  globalThis.fetch = originalFetch;
  jest.restoreAllMocks();
  jest.clearAllMocks();
});
async function start(role: Role = 'Socializer') {
  jest
    .mocked(AsyncStorage.getItem)
    .mockImplementation(async key =>
      key === '@thinkersocial/session'
        ? JSON.stringify({ ...owner, role })
        : null,
    );
  await act(async () => {
    tree = create(<App />);
  });
}
function contents(node: ReactTestInstance | string = tree.root): string {
  return typeof node === 'string' ? node : node.children.map(contents).join('');
}
function button(label: string) {
  const target = tree.root
    .findAllByType(Pressable)
    .find(
      n =>
        contents(n).trim() === label ||
        (['Messages', 'Profile'].includes(label) &&
          contents(n).endsWith(label)) ||
        n.props.accessibilityLabel === label,
    );
  if (!target)
    throw Error('Missing button ' + label + ' in ' + contents().slice(-420));
  return target;
}
async function press(label: string) {
  await act(async () => {
    const control = button(label);
    if (!control.props.disabled) control.props.onPress();
  });
}
function field(value: string) {
  const input = tree.root
    .findAllByType(TextInput)
    .find(n => n.props.value === value || n.props.placeholder === value);
  if (!input) throw Error('Missing field ' + value);
  return input;
}
async function typeIn(current: string, next: string) {
  await act(async () => {
    field(current).props.onChangeText(next);
  });
}
async function edit() {
  await start();
  await press('Profile');
  await press('Edit profile');
}
async function openChat() {
  await start();
  await press('Messages');
}
const draft = () => field('Write a message');
const sends = () => requests('POST', '/api/user/messages');
const saves = () => requests('PATCH', '/api/profile');

describe('Baseline behavior', () => {
  test('Global uses ten posts per page and appends the second page', async () => {
    routes['GET /api/post'] = (_, path) =>
      path.includes('page=1')
        ? response({ posts: [post], pagination: { hasNextPage: true } })
        : response({
            posts: [{ ...post, _id: 'second', content: 'New page' }],
          });
    await start();
    await press('Load more');
    expect(requests('GET', '/api/post').map(x => x.path)).toEqual([
      '/api/post?user_id_actions=me&page=1&limit=10',
      '/api/post?user_id_actions=me&page=2&limit=10',
    ]);
    expect(contents()).toContain('New page');
    expect(contents()).toContain('Read More');
  });
  test.each(['Socializer', 'Researcher', 'Investor'] as Role[])(
    'preserves %s information tabs',
    async role => {
      routes['GET /api/userdetail'] = () =>
        response({ user: { role, fullName: 'Tester' } });
      await start(role);
      await press('Profile');
      const text = contents();
      for (const label of [
        'Overview',
        'Personal Information',
        'Professional Information',
      ])
        expect(text).toContain(label);
      expect(text.includes('Entrepreneur / Startup')).toBe(
        role === 'Researcher',
      );
      expect(text.includes('Product / Process')).toBe(role === 'Researcher');
      expect(text.includes('Capital Raise Overview')).toBe(
        role === 'Researcher',
      );
      expect(text.includes('Investor Information')).toBe(role === 'Investor');
      expect(text.includes('Investment Overview')).toBe(role === 'Investor');
      expect(text.includes('Researcher Information')).toBe(
        role !== 'Socializer',
      );
    },
  );
  test('Spread and undo both use the in-app endpoint', async () => {
    routes['GET /api/post'] = () => response({ posts: [post] });
    routes['POST /api/post/spread'] = () =>
      response({
        status: 'success',
        spread: requests('POST', '/api/post/spread').length === 1,
        numSpread: 1,
      });
    await start();
    await press('↗ Spread');
    await press('↗ Spread');
    expect(requests('POST', '/api/post/spread').map(c => c.body)).toEqual([
      { post_id: 'first' },
      { post_id: 'first' },
    ]);
  });
  test('owner menu, date, role label, text expansion and photo zoom', async () => {
    routes['GET /api/post'] = () => response({ posts: [post] });
    await start();
    await press('•••');
    expect(contents()).toContain('2026');
    expect(contents()).toContain('I Investor');
    expect(contents()).toContain('Delete');
    expect(contents()).toContain('Edit Visibility');
    expect(contents()).not.toContain('Report');
    await press('Read More');
    await press('Read Less');
    await press('Open shared Thinkers photo');
    await press('＋');
    expect(contents()).toContain('150%');
    await press('Reset');
    expect(contents()).toContain('100%');
    await press('Close image viewer');
  });
  test('visitor can report but cannot delete or edit visibility', async () => {
    routes['GET /api/post'] = () =>
      response({ posts: [{ ...post, user_id: 'other' }] });
    await start();
    await press('•••');
    expect(contents()).toContain('Report');
    expect(contents()).not.toContain('Delete');
    expect(contents()).not.toContain('Edit Visibility');
  });
  test('profile photo change still sends multipart data', async () => {
    routes['POST /api/upload-profile-pic'] = () =>
      response({ status: 'success', profilePicture: '/uploads/new.jpg' });
    jest.mocked(launchImageLibrary).mockResolvedValue({
      assets: [{ uri: 'file:///sample.jpg', type: 'image/jpeg' }],
    });
    await edit();
    await press('Change profile image');
    expect(requests('POST', '/api/upload-profile-pic')[0].body).toBeInstanceOf(
      FormData,
    );
  });
});
describe('Profile write protection', () => {
  test('prevents saving an unchanged or cleared section and ignores extra identity fields', async () => {
    await edit();
    expect(button('Save section').props.disabled).toBe(true);
    await typeIn('About me', '  ');
    await press('Save section');
    expect(saves()).toHaveLength(0);
    await typeIn('  ', 'Updated');
    await press('Save section');
    expect(saves()[0].body).toEqual({
      user_id: 'me',
      tab: 'overview',
      data: { aboutUser: 'Updated', testimonials: '' },
    });
    expect(button('Save section').props.disabled).toBe(true);
  });
  test('failed read blocks writes, a successful retry enables editing', async () => {
    await edit();
    routes['POST /api/profile'] = () =>
      response({ message: 'Network error' }, 503);
    await press('Professional Information');
    await press('Save section');
    expect(saves()).toHaveLength(0);
    routes['POST /api/profile'] = () =>
      section('professionalInfo', { areaOfInterest: 'Science' });
    await press('Retry');
    await typeIn('Science', 'Physics');
    await press('Save section');
    expect(saves()[0].body).toMatchObject({
      tab: 'professionalInfo',
      data: { areaOfInterest: 'Physics' },
    });
  });
  test.each([
    { status: 'success', tab: 'personalInfo', isOwner: true, data: {} },
    { status: 'success', tab: 'professionalInfo', isOwner: true, data: null },
    {
      status: 'success',
      tab: 'professionalInfo',
      isOwner: false,
      data: { name: 'Someone else' },
    },
    {
      status: 'error',
      tab: 'professionalInfo',
      isOwner: true,
      data: { name: 'Bad data' },
    },
  ])('invalid profile response cannot be saved %#', async result => {
    await edit();
    routes['POST /api/profile'] = () => response(result);
    await press('Professional Information');
    await press('Save section');
    expect(saves()).toHaveLength(0);
    expect(button('Save section').props.disabled).toBe(true);
  });
  test('old results cannot populate a different tab or submit under its key', async () => {
    const pending = delayed();
    await edit();
    routes['POST /api/profile'] = body =>
      body.tab === 'professionalInfo'
        ? pending.promise
        : section('personalInfo', { country: 'India' });
    await press('Professional Information');
    await press('Save section');
    expect(saves()).toHaveLength(0);
    await press('Personal Information');
    await act(async () => {
      pending.resolve(
        section('professionalInfo', { areaOfInterest: 'Old response' }),
      );
    });
    expect(contents()).not.toContain('Old response');
    await typeIn('India', 'Kenya');
    await press('Save section');
    expect(saves()[0].body).toMatchObject({
      tab: 'personalInfo',
      data: { country: 'Kenya' },
    });
  });
  test('preserves dirty edits when changing tabs and on save failure', async () => {
    await edit();
    await typeIn('About me', 'Keep my edit');
    await press('Personal Information');
    await press('Overview');
    expect(field('Keep my edit')).toBeDefined();
    routes['PATCH /api/profile'] = () =>
      response({ message: 'Unavailable' }, 503);
    await press('Save section');
    expect(field('Keep my edit')).toBeDefined();
    expect(button('Save section').props.disabled).toBe(false);
  });
});
describe('Message routing and delivery', () => {
  test('draft stays with Alex when switching to Blair and back', async () => {
    await openChat();
    await typeIn('Write a message', 'For Alex');
    await press('Chat with Blair');
    expect(draft().props.value).toBe('');
    await press('➤');
    expect(sends()).toHaveLength(0);
    await typeIn('Write a message', 'For Blair');
    await press('Chat with Alex');
    expect(draft().props.value).toBe('For Alex');
    await press('➤');
    expect(sends()[0].body).toEqual({
      sender: 'me',
      receiver: 'a',
      text: 'For Alex',
    });
    await press('Chat with Blair');
    expect(draft().props.value).toBe('For Blair');
    expect(contents()).not.toContain('For Alex');
  });
  test('late history cannot replace the active conversation', async () => {
    const pending = delayed();
    routes['GET /api/user/messages'] = (_, path) =>
      path.includes('user2=a')
        ? pending.promise
        : response({
            messages: [{ sender: 'b', receiver: 'me', text: 'From Blair' }],
          });
    await openChat();
    await press('Chat with Blair');
    await act(async () => {
      pending.resolve(
        response({
          messages: [{ sender: 'a', receiver: 'me', text: 'From Alex' }],
        }),
      );
    });
    expect(contents()).toContain('From Blair');
    expect(contents()).not.toContain('From Alex');
  });
  test('failed send can be retried only in the correct conversation', async () => {
    routes['POST /api/user/messages'] = () =>
      response({ message: 'Unavailable' }, 503);
    await openChat();
    await typeIn('Write a message', 'Try again');
    await press('➤');
    expect(draft().props.value).toBe('Try again');
    await press('Chat with Blair');
    expect(contents()).not.toContain('Retry');
    await press('Chat with Alex');
    routes['POST /api/user/messages'] = () => response({ status: 'success' });
    await press('Retry');
    expect(sends().map(x => x.body.receiver)).toEqual(['a', 'a']);
    expect(draft().props.value).toBe('');
    expect(contents().split('Try again')).toHaveLength(2);
  });
  test('double tap and late success do not duplicate or misroute a message', async () => {
    const pending = delayed();
    routes['POST /api/user/messages'] = () => pending.promise;
    await openChat();
    await typeIn('Write a message', 'Private A');
    const submit = button('➤').props.onPress;
    await act(async () => {
      submit();
      submit();
    });
    expect(sends()).toHaveLength(1);
    await press('Chat with Blair');
    await typeIn('Write a message', 'Draft B');
    await act(async () => {
      pending.resolve(response({ status: 'success' }));
    });
    expect(contents()).not.toContain('Private A');
    expect(draft().props.value).toBe('Draft B');
  });
});

describe('Additional write and delivery safeguards', () => {
  test('empty profile objects and another account’s fields cannot be saved', async () => {
    await edit();
    routes['POST /api/profile'] = body =>
      section(
        body.tab,
        body.tab === 'personalInfo'
          ? {}
          : { user_id: 'another', value: 'Private' },
      );
    await press('Personal Information');
    expect(button('Save section').props.disabled).toBe(true);
    await press('Professional Information');
    expect(contents()).not.toContain('Private');
    await press('Save section');
    expect(saves()).toHaveLength(0);
  });
  test('unanswered template prompts do not count as profile content', async () => {
    await edit();
    routes['POST /api/profile'] = body =>
      section(body.tab, {
        contentCreator: { aboutJourney: [{ query: 'Why?', ans: 'My reason' }] },
      });
    await press('Professional Information');
    await typeIn('My reason', '  ');
    await press('Save section');
    expect(saves()).toHaveLength(0);
  });
  test('double tapping Save makes just one request', async () => {
    const pending = delayed();
    routes['PATCH /api/profile'] = () => pending.promise;
    await edit();
    await typeIn('About me', 'Edited');
    const save = button('Save section').props.onPress;
    await act(async () => {
      save();
      save();
    });
    expect(saves()).toHaveLength(1);
    expect(button('Done').props.disabled).toBe(true);
    await act(async () => {
      pending.resolve(response({ status: 'success' }));
    });
    expect(button('Save section').props.disabled).toBe(true);
  });
  test('the server must acknowledge a profile update before changes are marked saved', async () => {
    routes['PATCH /api/profile'] = () =>
      response({ status: 'error', message: 'Not saved' });
    await edit();
    await typeIn('About me', 'Pending');
    await press('Save section');
    expect(button('Save section').props.disabled).toBe(false);
    expect(field('Pending')).toBeDefined();
    await press('Done');
    expect(Alert.alert).toHaveBeenCalledWith(
      'Discard unsaved changes?',
      expect.any(String),
      expect.any(Array),
    );
  });
  test('a delayed send error and retry stay with the original recipient', async () => {
    const pending = delayed();
    routes['POST /api/user/messages'] = () => pending.promise;
    await openChat();
    await typeIn('Write a message', 'Hello Alex');
    await press('➤');
    await press('Chat with Blair');
    await typeIn('Write a message', 'Hello Blair');
    await act(async () => {
      pending.resolve(response({ status: 'error', message: 'Offline' }));
    });
    expect(draft().props.value).toBe('Hello Blair');
    expect(contents()).not.toContain('Retry');
    await press('Chat with Alex');
    expect(draft().props.value).toBe('Hello Alex');
    routes['POST /api/user/messages'] = () => response({ status: 'success' });
    await press('Retry');
    expect(sends().map(x => x.body)).toEqual(
      [1, 2].map(() => ({ sender: 'me', receiver: 'a', text: 'Hello Alex' })),
    );
    await press('Chat with Blair');
    expect(draft().props.value).toBe('Hello Blair');
  });
  test('a network exception keeps the draft editable without automatic retries', async () => {
    routes['POST /api/user/messages'] = () =>
      Promise.reject(new Error('Network unavailable'));
    await openChat();
    await typeIn('Write a message', 'Unsent');
    await press('➤');
    expect(draft().props.value).toBe('Unsent');
    expect(button('Retry')).toBeDefined();
    await typeIn('Write a message', 'Edited after failure');
    expect(contents()).not.toContain('Retry');
    expect(sends()).toHaveLength(1);
  });
});
describe('Phase 1B · post management and safety', () => {
  const ownPost = { ...post, content: 'Restricted update', visibility: 'Lock' };
  const updates = () => requests('PATCH', '/api/post/update');
  const deletions = () => requests('DELETE', '/api/post/delete');
  beforeEach(() => {
    routes['GET /api/post'] = () => response({ posts: [ownPost] });
    routes['GET /api/notifications'] = () => response({ data: [] });
    routes['PATCH /api/post/update'] = () => response({ status: 'success' });
    routes['DELETE /api/post/delete'] = () => response({ status: 'success' });
  });
  function confirmButton(label: string) {
    const dialogs = jest.mocked(Alert.alert).mock.calls;
    const dialog = dialogs[dialogs.length - 1];
    const action = dialog?.[2]?.find(b => b.text === label);
    if (!action) throw Error('Missing confirmation action ' + label);
    return action;
  }
  async function confirmation(label: string) {
    const action = confirmButton(label);
    await act(async () => {
      action.onPress?.();
    });
  }
  async function openMenu() {
    await start();
    await press('•••');
  }
  test('Emergency Services is unavailable from both the menu and alerts', async () => {
    await start();
    await press('Open menu');
    expect(contents().toLowerCase()).not.toContain('emergency');
    await press('♧Notifications');
    expect(contents()).toContain('You’re all caught up');
    expect(contents().toLowerCase()).not.toContain('emergency');
  });
  test('opening or canceling a locked post does not publish it', async () => {
    await openMenu();
    await press('Edit Visibility (Lock)');
    expect(updates()).toHaveLength(0);
    expect(button('Save visibility').props.disabled).toBe(true);
    await press('Public');
    expect(updates()).toHaveLength(0);
    await press('Cancel');
    expect(updates()).toHaveLength(0);
    expect(contents()).toContain('Edit Visibility (Lock)');
  });
  test.each(['Public', 'Friends/Followers', 'Lock'])(
    'only saves the chosen audience %s after confirmation',
    async value => {
      const previous = value === 'Lock' ? 'Public' : 'Lock';
      routes['GET /api/post'] = () =>
        response({ posts: [{ ...ownPost, visibility: previous }] });
      await openMenu();
      await press('Edit Visibility (' + previous + ')');
      await press(value);
      expect(updates()).toHaveLength(0);
      expect(button(value).props.accessibilityState.checked).toBe(true);
      await press('Save visibility');
      expect(updates().map(c => c.body)).toEqual([
        { post_id: 'first', visibility: value },
      ]);
      await press('•••');
      expect(contents()).toContain('Edit Visibility (' + value + ')');
    },
  );
  test('a rejected change keeps the old visibility and offers retry', async () => {
    routes['PATCH /api/post/update'] = () =>
      response({ status: 'error', message: 'Server rejected change' });
    await openMenu();
    await press('Edit Visibility (Lock)');
    await press('Public');
    await press('Save visibility');
    expect(contents()).toContain('Server rejected change');
    await press('Cancel');
    expect(contents()).toContain('Edit Visibility (Lock)');
  });
  test('duplicate visibility saves issue just one update', async () => {
    const pending = delayed();
    routes['PATCH /api/post/update'] = () => pending.promise;
    await openMenu();
    await press('Edit Visibility (Lock)');
    await press('Friends/Followers');
    const submit = button('Save visibility').props.onPress;
    await act(async () => {
      submit();
      submit();
    });
    expect(updates()).toHaveLength(1);
    await act(async () => {
      pending.resolve(response({ status: 'success' }));
    });
    await press('•••');
    expect(contents()).toContain('Edit Visibility (Friends/Followers)');
  });
  test('canceling deletion preserves the post without a request', async () => {
    await openMenu();
    await press('Delete');
    expect(deletions()).toHaveLength(0);
    expect(confirmButton('Delete post').style).toBe('destructive');
    await confirmation('Cancel');
    expect(deletions()).toHaveLength(0);
    expect(contents()).toContain('Restricted update');
  });
  test('a confirmed deletion removes only that post after success and cannot be double-submitted', async () => {
    const pending = delayed();
    routes['DELETE /api/post/delete'] = () => pending.promise;
    routes['GET /api/post'] = () =>
      response({
        posts: [
          ownPost,
          { ...ownPost, _id: 'second', content: 'Keep this post' },
        ],
      });
    await openMenu();
    await press('Delete');
    const confirm = confirmButton('Delete post');
    await act(async () => {
      confirm.onPress?.();
      confirm.onPress?.();
    });
    expect(deletions().map(c => c.body)).toEqual([{ post_id: 'first' }]);
    expect(contents()).toContain('Restricted update');
    await act(async () => {
      pending.resolve(response({ status: 'success' }));
    });
    expect(contents()).not.toContain('Restricted update');
    expect(contents()).toContain('Keep this post');
    expect(requests('GET', '/api/post?')).toHaveLength(1);
  });
  test.each([200, 503])(
    'a rejected delete response (%i) keeps the original post',
    async status => {
      routes['DELETE /api/post/delete'] = () =>
        response({ status: 'error', message: 'Deletion failed' }, status);
      await openMenu();
      await press('Delete');
      await confirmation('Delete post');
      expect(deletions()).toHaveLength(1);
      expect(contents()).toContain('Restricted update');
      expect(Alert.alert).toHaveBeenCalledWith(
        'Delete failed',
        'Deletion failed',
      );
    },
  );
  test('a deleted post cannot reappear from stale profile, collection or media responses', async () => {
    await openMenu();
    await press('Delete');
    await confirmation('Delete post');
    expect(contents()).toContain('No live posts');
    await press('Profile');
    await press('◌Posts1');
    expect(contents()).toContain('No posts available');
    await press('Profile');
    await press('◌Photos0');
    expect(contents()).toContain('No photos available');
    await press('Open menu');
    await press('▶Thinkers Video');
    expect(contents()).toContain('No videos available');
    await press('Open menu');
    await press('▤Blog Articles');
    expect(contents()).toContain('No articles available');
    await press('Open menu');
    await press('◉Photos / Audio');
    expect(contents()).toContain('No media available');
  });
  test('deleting from a profile list also updates Home and preserves other posts', async () => {
    await start();
    await press('Profile');
    await press('◌Posts1');
    await press('•••');
    await press('Delete');
    await confirmation('Delete post');
    expect(contents()).toContain('No posts available');
    await press('⌂Home');
    expect(contents()).toContain('No live posts');
  });
  test('Create explains the public audience and limits publishing to text', async () => {
    routes['POST /api/post'] = () => response({ status: 'success' });
    await start();
    await press('+Create');
    expect(contents()).toContain('Anyone can see this text post.');
    await typeIn('Spread your ideas with the Thinkers community', 'Sample');
    await press('Video');
    expect(button('Publish publicly').props.disabled).toBe(true);
    await press('Text');
    await press('Publish publicly');
    expect(requests('POST', '/api/post').map(c => c.body)).toEqual([
      {
        user_id: 'me',
        title: '',
        content: 'Sample',
        visibility: 'Public',
        type: 'Post',
      },
    ]);
  });
});

describe('Phase 2A protected sessions', () => {
  const legacy = { ...owner, role: 'Socializer' };
  test('first launch after an upgrade saves the session before removing the old key', async () => {
    await start();
    expect(Keychain.setGenericPassword).toHaveBeenCalledWith(
      'me',
      JSON.stringify(legacy),
      expect.objectContaining({
        storage: Keychain.STORAGE_TYPE.AES_GCM_NO_AUTH,
      }),
    );
    expect(AsyncStorage.removeItem).toHaveBeenCalledWith(
      '@thinkersocial/session',
    );
    expect(
      jest.mocked(Keychain.setGenericPassword).mock.invocationCallOrder[0],
    ).toBeLessThan(
      jest.mocked(AsyncStorage.removeItem).mock.invocationCallOrder[0],
    );
    expect(requests('GET', '/api/session')).toHaveLength(1);
    expect(globalThis.fetch).toHaveBeenCalledWith(
      appConfig.apiBaseUrl + '/api/session',
      expect.objectContaining({
        headers: expect.objectContaining({
          Authorization: 'Bearer ' + owner.token,
        }),
      }),
    );
    expect(AsyncStorage.setItem).not.toHaveBeenCalled();
  });
  test('a protected session takes precedence over an older account', async () => {
    jest.mocked(Keychain.getGenericPassword).mockResolvedValueOnce({
      service: 'test',
      storage: Keychain.STORAGE_TYPE.AES_GCM_NO_AUTH,
      username: 'me',
      password: JSON.stringify(legacy),
    });
    await expect(restoreSession()).resolves.toEqual(legacy);
    expect(AsyncStorage.getItem).not.toHaveBeenCalled();
    expect(AsyncStorage.removeItem).toHaveBeenCalledWith(
      '@thinkersocial/session',
    );
  });
  test('a failed migration allows retry without losing the original', async () => {
    jest
      .mocked(Keychain.setGenericPassword)
      .mockRejectedValueOnce(Error('locked'));
    await start();
    expect(contents()).toContain('Unable to access protected storage');
    expect(AsyncStorage.removeItem).not.toHaveBeenCalled();
    expect(calls).toHaveLength(0);
    await press('Retry');
    expect(contents()).toContain('Your Thinkers feed');
  });
  test('a corrupt legacy session is discarded without contacting the server', async () => {
    jest.mocked(AsyncStorage.getItem).mockResolvedValueOnce('invalid');
    await start();
    expect(contents()).toContain('Email or username');
    expect(contents()).toContain('Terms & Conditions  ·  Privacy  ·  Help');
    expect(calls).toHaveLength(0);
    expect(AsyncStorage.removeItem).toHaveBeenCalledWith(
      '@thinkersocial/session',
    );
  });
  test('fresh login never saves the password or token in plaintext storage', async () => {
    routes['POST /api/login'] = () =>
      response({
        status: 'success',
        user_id: 'me',
        username: 'Tester',
        user_role: 'Socializer',
        token: owner.token,
      });
    await expect(login('Tester', 'only-for-form')).resolves.toEqual(legacy);
    expect(AsyncStorage.setItem).not.toHaveBeenCalled();
    expect(
      jest.mocked(Keychain.setGenericPassword).mock.calls[0][1],
    ).not.toContain('only-for-form');
    jest.mocked(Keychain.setGenericPassword).mockResolvedValueOnce(false);
    await expect(login('Tester', 'only-for-form')).rejects.toThrow(
      'Unable to protect',
    );
    expect(AsyncStorage.setItem).not.toHaveBeenCalled();
  });
  test.each(['/api/session', '/api/post'])(
    '401 from %s clears secure login and routes to sign-in',
    async path => {
      routes['GET ' + path] = () => response({}, 401);
      await start();
      expect(contents()).toContain('Your session has expired');
      expect(contents()).not.toContain('Your Thinkers feed');
      expect(Keychain.resetGenericPassword).toHaveBeenCalledTimes(1);
      if (path === '/api/session')
        expect(requests('GET', '/api/post')).toHaveLength(0);
    },
  );
  test('a late 401 cannot expire a new login even if the token string matches', async () => {
    const stale = delayed();
    routes['GET /api/post'] = () => stale.promise;
    const expire = jest.fn();
    const old = onSessionExpired(owner.token, expire);
    const pending = authenticatedRequest('/api/post', owner.token);
    old();
    const current = onSessionExpired(owner.token, expire);
    stale.resolve(response({}, 401));
    await expect(pending).rejects.toMatchObject({ status: 401 });
    expect(expire).not.toHaveBeenCalled();
    current();
  });
  test.each([0, 503])(
    'temporary validation failure (%i) blocks private data and offers retry',
    async code => {
      routes['GET /api/session'] = () => {
        if (!code) throw Error('offline');
        return response({}, code);
      };
      await start();
      expect(contents()).toContain('Retry');
      expect(requests('GET', '/api/post')).toHaveLength(0);
      expect(Keychain.resetGenericPassword).not.toHaveBeenCalled();
      routes['GET /api/session'] = () => response({ status: 'success' });
      await press('Retry');
      expect(contents()).toContain('Your Thinkers feed');
    },
  );
  test('offline logout clears protected storage and drops the signed-in stack', async () => {
    routes['POST /api/logout'] = () => {
      throw Error('offline');
    };
    await start();
    await press('Profile');
    await press('Open menu');
    await press('↪Logout');
    expect(Keychain.resetGenericPassword).toHaveBeenCalledTimes(1);
    expect(contents()).toContain('Email or username');
    expect(contents()).not.toContain('Your profile');
  });
  test('failure to clear a stored login has a separate retry path', async () => {
    jest
      .mocked(Keychain.resetGenericPassword)
      .mockRejectedValueOnce(Error('device locked'));
    routes['GET /api/session'] = () => response({}, 401);
    await start();
    expect(contents()).toContain('Unable to clear');
    await press('Retry');
    expect(contents()).toContain('Email or username');
    expect(requests('GET', '/api/session')).toHaveLength(1);
  });
});

describe('Phase 2A navigation and request states', () => {
  test('a failed page retains previous results and retries just that page', async () => {
    routes['GET /api/post'] = (_, path) =>
      path.includes('page=1')
        ? response({ posts: [post], pagination: { hasNextPage: true } })
        : response({}, 503);
    await start();
    await press('Load more');
    expect(contents()).toContain('Read More');
    expect(contents()).not.toContain('No live posts');
    routes['GET /api/post'] = () =>
      response({ posts: [{ ...post, _id: 'next', content: 'Recovered' }] });
    await press('Retry posts');
    expect(contents()).toContain('Read More');
    expect(contents()).toContain('Recovered');
    expect(
      requests('GET', '/api/post').map(call => call.path.split('page=')[1][0]),
    ).toEqual(['1', '2', '2']);
  });
  test('Back closes the menu before leaving the page and delegates at root', async () => {
    const subscription = jest.spyOn(BackHandler, 'addEventListener');
    const back = () =>
      subscription.mock.calls[subscription.mock.calls.length - 1][1]({
        type: 'hardwareBackPress',
        timeStamp: 0,
      });
    await start();
    await press('Profile');
    await press('Open menu');
    await act(async () => {
      expect(back()).toBe(true);
    });
    expect(contents()).not.toContain('Logout');
    expect(contents()).toContain('Your profile');
    await act(async () => {
      expect(back()).toBe(true);
    });
    expect(contents()).toContain('Your Thinkers feed');
    expect(back()).toBe(false);
  });
  test('profile, post pages and selected information tab survive Back', async () => {
    await start();
    await press('Profile');
    await press('Personal Information');
    await press('◌Posts1');
    await press('Go back');
    expect(contents()).toContain('Science');
    await press('Go back');
    expect(contents()).toContain('Your Thinkers feed');
  });
  test('returning from a person restores Friends, page two and the recorded scroll offset', async () => {
    routes['GET /api/follow/friends'] = () =>
      response({ friends: [{ user_id: 'alex' }] });
    routes['GET /api/post'] = (_, path) => {
      const first = path.includes('page=1');
      return response({
        posts: [
          {
            ...post,
            user_id: 'alex',
            _id: first ? 'a' : 'b',
            fullName: 'Alex',
            content: first ? 'Friends first' : 'Friends second',
          },
        ],
        pagination: { hasNextPage: first },
      });
    };
    await start();
    await press('Friends');
    await press('Load more');
    const list = () => tree.root.findByType(RouteScroll).findByType(ScrollView);
    const scroll = list();
    await act(async () => {
      scroll.props.onScroll({ nativeEvent: { contentOffset: { y: 350 } } });
    });
    const author = tree.root
      .findAllByType(Pressable)
      .find(
        n => contents(n).includes('Posted') && contents(n).includes('Alex'),
      );
    await act(async () => {
      author!.props.onPress();
    });
    expect(contents()).toContain('Profile information');
    await press('Go back');
    expect(contents()).toContain('Friends posts from your live connections');
    expect(contents()).toContain('Friends first');
    expect(contents()).toContain('Friends second');
    expect(requests('GET', '/api/post')).toHaveLength(3);
    const restored = list();
    const scrollTo = jest.fn();
    const ref = restored.props.ref;
    const previous = ref.current;
    ref.current = { scrollTo };
    await act(async () => {
      restored.props.onLayout({ nativeEvent: { layout: { height: 480 } } });
      restored.props.onContentSizeChange(320, 500);
      expect(scrollTo).not.toHaveBeenCalled();
      restored.props.onContentSizeChange(320, 1080);
    });
    expect(scrollTo).toHaveBeenCalledWith({ y: 350, animated: false });
    ref.current = previous;
  });
  test('a late Global response does not replace an empty Friends filter', async () => {
    const old = delayed();
    routes['GET /api/post'] = () => old.promise;
    routes['GET /api/follow/friends'] = () => response({ friends: [] });
    await start();
    await press('Friends');
    await act(async () => {
      old.resolve(response({ posts: [post] }));
    });
    expect(contents()).toContain('No friends posts');
    expect(contents()).not.toContain('Read More');
  });
  test.each([403, 200])(
    'a locked profile is private, not empty or signed out (%i)',
    async status => {
      await start();
      await press('Profile');
      routes['GET /api/post'] = () =>
        response({ profileLocked: 'Posts', posts: [] }, status);
      await press('◌Posts1');
      expect(contents()).toContain('This section is private.');
      expect(contents()).not.toContain('No posts available');
      expect(Keychain.resetGenericPassword).not.toHaveBeenCalled();
    },
  );
  test('notifications distinguish pending, failure and successful empty responses', async () => {
    const pending = delayed();
    routes['GET /api/notifications'] = () => pending.promise;
    await start();
    await press('Notifications');
    expect(contents()).toContain('Loading notifications');
    await act(async () => {
      pending.resolve(response({}, 503));
    });
    expect(contents()).not.toContain('all caught up');
    routes['GET /api/notifications'] = () => response({ data: [] });
    await press('Retry notifications');
    expect(contents()).toContain('all caught up');
  });
  test('contacts can recover from a network failure without showing an empty inbox', async () => {
    routes['GET /api/user/message-contacts'] = () => {
      throw Error('offline');
    };
    await openChat();
    expect(contents()).not.toContain('No conversations yet');
    routes['GET /api/user/message-contacts'] = () => response({ contacts });
    await press('Retry contacts');
    expect(contents()).toContain('Alex');
  });
  test('leaving a dirty profile via Back offers to keep editing', async () => {
    await edit();
    await typeIn('About me', 'Unsaved field');
    await press('Go back');
    expect(Alert.alert).toHaveBeenCalledWith(
      'Discard unsaved changes?',
      expect.anything(),
      expect.anything(),
    );
    expect(field('Unsaved field')).toBeTruthy();
  });
});

describe('Phase 2A recovery and account isolation', () => {
  test('foreground validation preserves the screen on outage and clears it on expiry', async () => {
    const spy = jest.spyOn(AppState, 'addEventListener');
    await start();
    await press('Profile');
    const wake = async () => {
      const listener = spy.mock.calls.find(([type]) => type === 'change');
      await act(async () => {
        (listener![1] as (state: 'active') => void)('active');
      });
    };
    routes['GET /api/session'] = () => response({}, 503);
    await wake();
    expect(contents()).toContain('Session check unavailable');
    expect(contents()).toContain('Your profile');
    routes['GET /api/session'] = () => response({}, 401);
    await wake();
    expect(contents()).toContain('Your session has expired');
    expect(contents()).not.toContain('Your profile');
  });
  test('drafts are only loaded and written for the current account', async () => {
    await start();
    await press('+Create');
    await typeIn('Spread your ideas with the Thinkers community', 'Local text');
    await press('Save draft');
    expect(AsyncStorage.getItem).toHaveBeenCalledWith(
      '@thinkersocial/drafts/me',
    );
    expect(AsyncStorage.setItem).toHaveBeenCalledWith(
      '@thinkersocial/drafts/me',
      expect.stringContaining('Local text'),
    );
    expect(AsyncStorage.getItem).not.toHaveBeenCalledWith(
      '@thinkersocial/drafts',
    );
  });
  test('a new publication invalidates cached Home on return', async () => {
    await start();
    await press('+Create');
    routes['POST /api/post'] = () => response({ status: 'success' });
    await typeIn(
      'Spread your ideas with the Thinkers community',
      'Just published',
    );
    await press('Publish publicly');
    routes['GET /api/post'] = () =>
      response({ posts: [{ ...post, content: 'Just published' }] });
    await press('Go back');
    expect(contents()).toContain('Just published');
  });
  test('an unavailable profile section can be retried without misreporting an empty tab', async () => {
    routes['POST /api/profile'] = () => response({}, 503);
    await start();
    await press('Profile');
    expect(contents()).not.toContain('No profile information');
    routes['POST /api/profile'] = () => section('overview', overview);
    await press('Retry profile information');
    expect(contents()).toContain('About me');
  });
  test('private message history cannot be sent to and never signs the viewer out', async () => {
    routes['GET /api/user/messages'] = () => response({}, 403);
    await openChat();
    expect(contents()).toContain('This conversation is private.');
    await typeIn('Write a message', 'Private');
    await press('Send to Alex');
    expect(sends()).toHaveLength(0);
    expect(Keychain.resetGenericPassword).not.toHaveBeenCalled();
  });
  test('a failed refresh keeps the current feed and allows retry', async () => {
    routes['GET /api/post'] = () => response({ posts: [post] });
    await start();
    routes['GET /api/post'] = () => response({}, 503);
    const feed = tree.root.findByType(RouteScroll);
    await act(async () => {
      feed.props.refreshControl.props.onRefresh();
    });
    expect(contents()).toContain('Read More');
    expect(contents()).toContain('Unable to load posts.');
    routes['GET /api/post'] = () => response({ posts: [] });
    await press('Retry posts');
    expect(contents()).toContain('No live posts');
  });
});

describe('Phase 2A end-to-end screen transitions with mock services', () => {
  test('page three to another user to Photos and Android Back twice restores the same list', async () => {
    const subscription = jest.spyOn(BackHandler, 'addEventListener');
    const hardwareBack = async () => {
      await act(async () => {
        const callback =
          subscription.mock.calls[subscription.mock.calls.length - 1][1];
        expect(callback({ type: 'hardwareBackPress', timeStamp: 0 })).toBe(
          true,
        );
      });
    };
    routes['GET /api/follow/friends'] = () =>
      response({ friends: [{ user_id: 'alex' }] });
    routes['GET /api/post'] = (_, path) => {
      if (path.includes('fromPage=profilePhotos'))
        return response({
          posts: [
            {
              ...post,
              user_id: 'alex',
              _id: 'pic',
              content: 'Photo from Alex',
            },
          ],
        });
      const n = Number(path.split('page=')[1][0]);
      return response({
        posts: [
          {
            ...post,
            _id: 'item-' + n,
            content: 'Friends page ' + n,
            user_id: 'alex',
            fullName: 'Alex',
          },
        ],
        pagination: { hasNextPage: n < 3 },
      });
    };
    routes['GET /api/userdetail'] = (_, path) =>
      response({
        user: {
          fullName: path.includes('alex') ? 'Alex' : 'Tester',
          role: 'Researcher',
        },
      });
    await start();
    await press('Friends');
    await press('Load more');
    await press('Load more');
    const before = requests('GET', '/api/post').length;
    const list = () => tree.root.findByType(RouteScroll).findByType(ScrollView);
    await act(async () => {
      list().props.onScroll({ nativeEvent: { contentOffset: { y: 1560 } } });
    });
    const authors = tree.root
      .findAllByType(Pressable)
      .filter(
        n => contents(n).includes('Posted') && contents(n).includes('Alex'),
      );
    await act(async () => {
      authors[2].props.onPress();
    });
    expect(contents()).toContain("Alex's profile");
    await press('◌Photos0');
    expect(contents()).toContain('Photo from Alex');
    await hardwareBack();
    expect(contents()).toContain("Alex's profile");
    await hardwareBack();
    expect(contents()).toContain('Friends posts from your live connections');
    for (const n of [1, 2, 3])
      expect(contents()).toContain('Friends page ' + n);
    expect(requests('GET', '/api/post')).toHaveLength(before + 1);
    const restored = list();
    const previous = restored.props.ref.current;
    const scrollTo = jest.fn();
    restored.props.ref.current = { scrollTo };
    await act(async () => {
      restored.props.onLayout({ nativeEvent: { layout: { height: 720 } } });
      restored.props.onContentSizeChange(360, 3150);
    });
    expect(scrollTo).toHaveBeenCalledWith({ y: 1560, animated: false });
    restored.props.ref.current = previous;
  });
  test('switching accounts cannot reuse previous filters, posts or drafts', async () => {
    routes['GET /api/follow/friends'] = () =>
      response({ friends: [{ user_id: 'me' }] });
    routes['GET /api/post'] = () =>
      response({ posts: [{ ...post, content: 'Only first account' }] });
    await start();
    await press('Friends');
    expect(contents()).toContain('Only first account');
    await press('Open menu');
    await press('↪Logout');
    routes['POST /api/login'] = () =>
      response({
        status: 'success',
        user_id: 'second',
        username: 'Other',
        user_role: 'Investor',
        token: 'second-example-session',
      });
    routes['GET /api/post'] = () => response({ posts: [] });
    await typeIn('Enter email or username', 'Other');
    await typeIn('Enter password', 'local-example');
    const loginControl = tree.root
      .findAllByType(Pressable)
      .find(n => contents(n) === 'Login' && n.props.style);
    await act(async () => {
      loginControl!.props.onPress();
    });
    expect(contents()).not.toContain('Only first account');
    expect(contents()).toContain('No live posts');
    await press('+Create');
    expect(AsyncStorage.getItem).toHaveBeenCalledWith(
      '@thinkersocial/drafts/second',
    );
  });
});
