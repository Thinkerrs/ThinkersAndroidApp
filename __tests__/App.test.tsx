import { connectThinkerSocket } from '../src/socket';
import { pick } from '@react-native-documents/picker';
import { checkedFile } from '../src/profileAssets';
import { validateFields } from '../src/profileSchema';
import React from 'react';
import * as Keychain from 'react-native-keychain';
import {
  Linking,
  NativeModules,
  Image,
  Modal,
  AppState,
  Keyboard,
  BackHandler,
  Alert,
  Pressable,
  TextInput,
  ScrollView,
  View,
} from 'react-native';
import { act, create } from 'react-test-renderer';
import type { ReactTestInstance, ReactTestRenderer } from 'react-test-renderer';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { launchImageLibrary } from 'react-native-image-picker';
import App from '../App';
import {
  validateAttachment,
  publicationError,
  empty,
  uploadPost,
  wordCount,
} from '../src/publishing';
import { authorizeMedia, expiresAt } from '../src/mediaAccess';
import { fileKind } from '../src/PostAttachment';
import { readDrafts } from '../src/drafts';
import { conversationTimes, MessageBubble } from '../src/ChatTimeline';
import { chronological } from '../src/useChatScroll';
import { WindowRows } from '../src/WindowRows';
import { previewText } from '../src/inboxPreviews';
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
jest.mock('@react-native-documents/picker', () => ({
  pick: jest.fn(),
  releaseLongTermAccess: jest.fn().mockResolvedValue([]),
  types: {
    images: 'image/*',
    video: 'video/*',
    audio: 'audio/*',
    docx: 'application/docx',
    pptx: 'application/pptx',
    pdf: 'application/pdf',
    xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  },
  isErrorWithCode: () => false,
  errorCodes: { OPERATION_CANCELED: 'OPERATION_CANCELED' },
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
  connectThinkerSocket: jest.fn(() => ({
    on: jest.fn(),
    disconnect: jest.fn(),
  })),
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
  jest.mocked(Keychain.setGenericPassword).mockResolvedValue({
    service: 'test',
    storage: Keychain.STORAGE_TYPE.AES_GCM_NO_AUTH,
  });
  jest.mocked(Keychain.resetGenericPassword).mockResolvedValue(true);
  let storedOverview = { ...overview };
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
        body.tab === 'overview'
          ? storedOverview
          : { areaOfInterest: 'Science' },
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
    const result = await handler(body, path);
    if (
      method === 'PATCH' &&
      path === '/api/profile' &&
      body.tab === 'overview' &&
      result.ok &&
      ((await result.json()) as { status: string }).status === 'success'
    ) {
      storedOverview = { ...storedOverview, ...body.data };
    }
    return result;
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
async function openInbox() {
  await start();
  await press('Messages');
}
async function openChat() {
  await openInbox();
  await press('Chat with Alex');
}
async function switchChat(who: string) {
  await press('All chats');
  await press('Chat with ' + who);
}
const draft = () => field('Write a message');
const sends = () => requests('POST', '/api/user/messages');
const saves = () => requests('PATCH', '/api/profile');

describe('Phase 6E.5 Videos and Smalls', () => {
  const open = 'Open video full screen';
  const next = 'Next media';
  const close = 'Close media viewer';
  const first = {
    ...post,
    contentType: 'video',
    videoDuration: 117,
    metadata: { media: { filename: 'first.mp4' } },
    fullName: 'Alex',
    content: 'Hidden video caption',
  };
  const second = {
    ...first,
    _id: 'second',
    fullName: 'Kim',
    videoDuration: 829,
    metadata: { media: { filename: 'second.mp4' } },
  };
  const brief = {
    ...first,
    _id: 'brief',
    fullName: 'Maya',
    videoDuration: 29,
    metadata: { media: { filename: 'brief.mov' } },
    content: 'Short caption',
  };
  const other = {
    ...brief,
    _id: 'other',
    contentType: 'small',
    fullName: 'Noor',
    metadata: { media: { filename: 'other.mp4' } },
  };
  const demo = 'data:image/jpeg;base64,Zm9v';
  const tiles = () =>
    tree.root
      .findAllByType(Pressable)
      .filter(n => n.props.accessibilityLabel === open);
  const players = () =>
    tree.root.findAll(n => !!n.props.controls && !!n.props.onProgress);
  const native = { preview: jest.fn(), cancel: jest.fn() };
  const original = NativeModules.ThinkerVideoPreview;
  beforeEach(() => {
    native.preview.mockReset().mockResolvedValue(demo);
    native.cancel.mockReset();
    NativeModules.ThinkerVideoPreview = native;
  });
  afterEach(() => {
    NativeModules.ThinkerVideoPreview = original;
  });
  const rows = () => tree.root.findByType(WindowRows).props;
  async function visible(...indices: number[]) {
    const ids = indices.map(index => rows().rowKey(rows().rows[index]));
    await act(async () => {
      rows().onVisibleKeys(ids);
    });
  }
  async function enter(handler: Handler) {
    await start();
    routes['GET /api/post'] = handler;
    await press('Open menu');
    await press('▶Thinkers Video');
  }
  async function gallery(...posts: unknown[]) {
    await enter(() => response({ posts }));
  }
  async function swipe(x: number, y: number) {
    const gesture = tree.root.findByProps({ testID: 'playback-gestures' });
    await act(async () => {
      gesture.props.onTouchStart({
        nativeEvent: { touches: [{ locationX: 170, locationY: 170 }] },
      });
      gesture.props.onTouchEnd({
        nativeEvent: {
          touches: [],
          changedTouches: [{ locationX: 170 + x, locationY: 170 + y }],
        },
      });
    });
  }
  test('uses single landscape rows and two-column portrait rows with no captions, post actions or players', async () => {
    await gallery(first, second, brief, other, { ...brief, _id: 'odd' });
    expect(rows().rows.map((r: unknown[]) => r.length)).toEqual([1, 1]);
    expect(tiles().map(n => n.props.accessibilityHint)).toEqual([
      'Video by Alex, 1:57',
      'Video by Kim, 13:49',
    ]);
    expect(contents()).not.toMatch(
      /Hidden video|Short caption|Salute|Hate|Compliment|Spread|View post/,
    );
    expect(players()).toHaveLength(0);
    await press('Smalls');
    expect(rows().rows.map((r: unknown[]) => r.length)).toEqual([2, 1]);
    expect(tiles()[0].props.accessibilityHint).toBe('Small by Maya, 0:29');
    expect(players()).toHaveLength(0);
    expect(contents()).not.toMatch(/Short caption|Hidden video|Salute/);
  });
  test('a loaded clip updates only its own badge and matches native player rounding', async () => {
    await gallery(brief, other);
    await press('Smalls');
    await press(open);
    await act(async () => {
      players()[0].props.onLoad({ duration: 9.98 });
    });
    await press(close);
    expect(tiles()[0].props.accessibilityHint).toBe('Small by Maya, 0:10');
    expect(tiles()[1].props.accessibilityHint).toBe('Small by Noor, 0:29');
  });
  test('filters duplicate, missing, non-video, off-site and traversal assets', async () => {
    await gallery(
      first,
      first,
      { ...first, _id: 'empty', metadata: undefined },
      ...[
        'file.pdf',
        'song.m4a',
        'still.png',
        'https://example.net/clip.mp4',
        '../bad.mp4',
      ].map((filename, i) => ({
        ...first,
        _id: 'wrong' + i,
        metadata: { media: { filename } },
      })),
    );
    expect(tiles()).toHaveLength(1);
    await press(open);
    expect(players()[0].props.source.uri).toBe(
      appConfig.mediaUrl + '/uploads/first.mp4',
    );
  });
  test('fetches previews for visible rows only, drops stale results and never loads a second player', async () => {
    let finish!: (image: string) => void;
    native.preview.mockImplementationOnce(
      () =>
        new Promise<string>(resolve => {
          finish = resolve;
        }),
    );
    await gallery(first, second);
    expect(native.preview).not.toHaveBeenCalled();
    await visible(0);
    expect(native.preview).toHaveBeenCalledTimes(1);
    expect(native.preview.mock.calls[0][1]).toBe(
      appConfig.mediaUrl + '/uploads/first.mp4',
    );
    await visible(1);
    expect(native.cancel).toHaveBeenCalledWith(native.preview.mock.calls[0][0]);
    await act(async () => {
      finish('data:image/jpeg;base64,b2xk');
    });
    expect(photoUris()).toContain(demo);
    expect(photoUris()).not.toContain('data:image/jpeg;base64,b2xk');
    await press(open);
    await visible(0, 1);
    expect(native.preview).toHaveBeenCalledTimes(2);
    expect(players()).toHaveLength(1);
  });
  test('a missing decoder, a bounded fallback and an error still allow playback', async () => {
    native.preview
      .mockResolvedValueOnce(null)
      .mockRejectedValueOnce(new Error('sample limit'));
    await gallery(first, second, brief);
    await visible(0, 1);
    expect(tiles()).toHaveLength(2);
    await press(open);
    expect(players()[0].props.paused).toBe(false);
    await press(close);
    NativeModules.ThinkerVideoPreview = undefined;
    await press('Smalls');
    await visible(0);
    await press(open);
    expect(players()[0].props.source.uri).toContain('brief.mov');
  });
  test('renews an expired poster URL once and passes the authorized link into playback', async () => {
    native.preview.mockRejectedValueOnce({ code: 'ACCESS' });
    routes['POST /api/media/authorize'] = () =>
      response({ url: '/uploads/first.mp4?mediaToken=fresh' });
    await gallery({
      ...first,
      metadata: { media: { filename: 'first.mp4?mediaToken=old' } },
    });
    await visible(0);
    expect(requests('POST', '/api/media/authorize').map(c => c.body)).toEqual([
      { path: '/uploads/first.mp4' },
    ]);
    expect(native.preview).toHaveBeenCalledTimes(2);
    expect(photoUris()).toContain(demo);
    await press(open);
    expect(players()[0].props.source.uri).toContain(
      'first.mp4?mediaToken=fresh',
    );
    expect(contents()).not.toMatch(/mediaToken|first.mp4/);
  });
  test('a delayed preview cannot populate a different tab', async () => {
    let finish!: (image: string) => void;
    native.preview.mockImplementationOnce(
      () =>
        new Promise<string>(resolve => {
          finish = resolve;
        }),
    );
    await gallery(first, brief);
    await visible(0);
    await press('Smalls');
    await act(async () => {
      finish(demo);
    });
    expect(photoUris()).not.toContain(demo);
    expect(tiles()).toHaveLength(1);
    expect(contents()).toContain('Maya');
  });
  test('Videos respond only to horizontal gestures, respect boundaries and stop on Close', async () => {
    await gallery(first, brief, second);
    await press(open);
    expect(button('Previous media').props.disabled).toBe(true);
    await swipe(0, -125);
    expect(contents()).toContain('1 of 2');
    await swipe(-120, 2);
    expect(players()).toHaveLength(1);
    expect(players()[0].props.source.uri).toContain('second.mp4');
    expect(players()[0].props.paused).toBe(false);
    expect(button(next).props.disabled).toBe(true);
    await swipe(120, 0);
    expect(players()[0].props.source.uri).toContain('first.mp4');
    await press(close);
    expect(players()).toHaveLength(0);
  });
  test.each(['Videos', 'Smalls'])(
    'opens the exact selected %s post and restores its gallery',
    async tab => {
      await gallery(first, brief, second, other);
      await press(tab);
      const item = tab === 'Videos' ? second : other;
      routes['GET /api/post/single'] = () =>
        response({
          status: 'success',
          data: { ...item, content: 'Live selected caption' },
        });
      await act(async () => {
        tiles()[1].props.onPress();
      });
      expect(players()[0].props.source.uri).toContain(
        item.metadata.media.filename,
      );
      expect(contents()).toContain('2 of 2');
      await press('View post');
      expect(
        requests('GET', '/api/post/single?post_id=' + item._id),
      ).toHaveLength(1);
      expect(contents()).toContain('Live selected caption');
      expect(contents()).toContain('Salute');
      expect(players().some(p => p.props.paused === false)).toBe(false);
      await press('Go back');
      expect(tree.root.findByType(RouteScroll).props.offsetKey).toBe(
        'gallery/' + (tab === 'Videos' ? 'video' : 'small'),
      );
      expect(tiles()).toHaveLength(2);
      expect(players()).toHaveLength(0);
    },
  );
  test.each(['Videos', 'Smalls'])(
    'pages within %s without mixing long and short playback',
    async tab => {
      const short = tab === 'Smalls';
      await enter((_, path) => {
        const later = path.includes('page=2');
        return response({
          posts: later ? [first, brief, second, other] : [first, brief],
          pagination: { page: later ? 2 : 1, hasNextPage: !later },
        });
      });
      await press(tab);
      await press(open);
      if (short) await swipe(1, -125);
      else await swipe(-125, 2);
      expect(players()).toHaveLength(1);
      expect(players()[0].props.source.uri).toContain(
        short ? 'other.mp4' : 'second.mp4',
      );
      expect(contents()).toContain('2 of 2');
      expect(button(next).props.disabled).toBe(true);
      expect(
        requests(
          'GET',
          '/api/post?user_id_actions=me&page=2&limit=10&contentType=' +
            (short ? 'small' : 'video'),
        ),
      ).toHaveLength(1);
    },
  );
  test('a forbidden next page stops the player and clears thumbnails', async () => {
    await enter((_, path) =>
      path.includes('page=2')
        ? response({}, 403)
        : response({
            posts: [first],
            pagination: { page: 1, hasNextPage: true },
          }),
    );
    await visible(0);
    expect(photoUris()).toContain(demo);
    await press(open);
    await press(next);
    expect(players()).toHaveLength(0);
    expect(tiles()).toHaveLength(0);
    expect(photoUris()).not.toContain(demo);
    expect(contents()).toContain('This section is private.');
  });
});

describe('Phase 6E.4 Photos and Audios', () => {
  const open = 'Open shared Thinkers photo';
  const next = 'Next media';
  const first = { ...post, fullName: 'Asha', content: 'Hidden landscape' };
  const last = {
    ...first,
    _id: 'island',
    fullName: 'Ari',
    content: 'Hidden island',
    metadata: { media: { filename: 'island.jpg' } },
  };
  const track = {
    ...first,
    _id: 'voice',
    contentType: 'audio',
    fullName: 'Jai',
    content: 'Hidden talk',
    metadata: { media: { filename: 'talk.mp3' } },
  };
  const another = {
    ...track,
    _id: 'track2',
    fullName: 'Rio',
    metadata: { media: { filename: 'second.wav' } },
  };
  const enlarged = () =>
    tree.root
      .findAllByType(Image)
      .find(n => n.props.accessibilityLabel === 'Enlarged photo')?.props.source
      .uri;
  const players = () =>
    tree.root.findAll(n => !!n.props.controls && !!n.props.onProgress);
  const targets = (label: string) =>
    tree.root
      .findAllByType(Pressable)
      .filter(n => n.props.accessibilityLabel === label);
  const page = (n: number, ...posts: unknown[]) =>
    response({ posts, pagination: { page: n, hasNextPage: n === 1 } });
  const single = (data: unknown) => response({ data, status: 'success' });
  async function gallery(...posts: unknown[]) {
    await start();
    routes['GET /api/post'] = () => response({ posts });
    await press('Open menu');
    await press('◉Photos / Audios');
  }
  async function paged(load: Handler) {
    await start();
    routes['GET /api/post'] = (body, path) =>
      path.includes('page=2') ? load(body, path) : page(1, first);
    await press('Open menu');
    await press('◉Photos / Audios');
    await press(open);
  }
  test('renders only valid photo tiles and opens the post of the browsed image, then returns to Photos', async () => {
    await gallery(first, track, last);
    expect(targets(open)).toHaveLength(2);
    expect(contents()).not.toMatch(/Hidden|Salute|Hate|Compliment|View post/);
    await press(open);
    expect(contents()).toContain('Asha');
    await press(next);
    expect(enlarged()).toContain('island.jpg');
    expect(contents()).toContain('Ari');
    expect(contents()).not.toContain('Hidden island');
    expect(requests('GET', '/api/post/single')).toHaveLength(0);
    routes['GET /api/post/single'] = () =>
      single({ ...last, content: 'Updated island caption' });
    await press('View post');
    expect(requests('GET', '/api/post/single?post_id=island')).toHaveLength(1);
    expect(contents()).toContain('Updated island caption');
    expect(contents()).toContain('Salute');
    await press('Go back');
    expect(tree.root.findByType(RouteScroll).props.offsetKey).toBe(
      'gallery/picture',
    );
    expect(targets(open)).toHaveLength(2);
    expect(enlarged()).toBeUndefined();
  });
  test('ignores missing files, duplicates, other formats, external origins and traversal', async () => {
    const invalid = [
      'talk.mp3',
      'book.pdf',
      '../outside.jpg',
      'https://example.org/unsafe.jpg',
      'wrong.mp4',
      '',
    ];
    await gallery(
      first,
      first,
      ...invalid.map((filename, i) => ({
        ...first,
        _id: 'bad' + i,
        metadata: { media: { filename } },
      })),
      { ...first, _id: 'absent', metadata: undefined },
    );
    expect(targets(open)).toHaveLength(1);
    expect(photoUris()).toContain(appConfig.mediaUrl + '/uploads/photo.jpg');
    await press(open);
    expect(targets(next)).toHaveLength(0);
  });
  test('pull-to-refresh replaces a signed photo link for the same upload without reusing stale authorization', async () => {
    const signed = (suffix: string) => ({
      ...first,
      metadata: { media: { filename: 'photo.jpg?mediaToken=' + suffix } },
    });
    await gallery(signed('earlier'));
    expect(photoUris()).toContain(
      appConfig.mediaUrl + '/uploads/photo.jpg?mediaToken=earlier',
    );
    routes['GET /api/post'] = () => response({ posts: [signed('renewed')] });
    await act(async () => {
      tree.root.findByType(RouteScroll).props.refreshControl.props.onRefresh();
    });
    expect(photoUris()).toContain(
      appConfig.mediaUrl + '/uploads/photo.jpg?mediaToken=renewed',
    );
    expect(photoUris()).not.toContain(
      appConfig.mediaUrl + '/uploads/photo.jpg?mediaToken=earlier',
    );
    await press(open);
    expect(enlarged()).toContain('mediaToken=renewed');
  });
  test('credits the original on a Spread and uses the original post route', async () => {
    await gallery({
      ...first,
      _id: 'copy',
      original_user: {
        original_user: {
          post_id: 'source',
          user_id: 'writer',
          user_role: 'Investor',
          fullName: 'Tara',
        },
      },
    });
    await press(open);
    expect(contents()).toContain('Tara');
    routes['GET /api/post/single'] = () =>
      single({ ...first, _id: 'source', content: 'Original caption' });
    await press('View post');
    expect(requests('GET', '/api/post/single?post_id=source')).toHaveLength(1);
    expect(contents()).toContain('Original caption');
  });
  test('only starts a player on audio selection, learns duration, and stops on close', async () => {
    await gallery(first, track, another);
    await press('Audios');
    expect(targets(open)).toHaveLength(0);
    expect(players()).toHaveLength(0);
    expect(contents()).not.toMatch(/Hidden|Salute|2:13|talk.mp3/);
    await press('Play audio by Jai');
    expect(players()).toHaveLength(1);
    expect(players()[0].props.paused).toBe(false);
    await act(async () => {
      players()[0].props.onLoad({ duration: 133.5 });
    });
    expect(contents(button('Play audio by Jai'))).toContain('2:13');
    await press(next);
    expect(players()).toHaveLength(1);
    expect(players()[0].props.source.uri).toContain('second.wav');
    expect(contents(button('Play audio by Rio'))).not.toContain('2:13');
    await press('Close media viewer');
    expect(players()).toHaveLength(0);
    expect(contents(button('Play audio by Jai'))).toContain('2:13');
  });
  test('opens an audio post without downloading or starting the track in the list and restores Audios on Back', async () => {
    await gallery(first, track, another);
    await press('Audios');
    routes['GET /api/post/single'] = () => single(another);
    await press('View post by Rio');
    expect(requests('GET', '/api/post/single?post_id=track2')).toHaveLength(1);
    expect(contents()).toContain('Hidden talk');
    await press('Go back');
    expect(tree.root.findByType(RouteScroll).props.offsetKey).toBe(
      'gallery/audio',
    );
    expect(button('Play audio by Rio')).toBeDefined();
    expect(players()).toHaveLength(0);
  });
  test('leaving playback for the selected post never carries autoplay into post cards', async () => {
    await gallery(track, another);
    await press('Audios');
    await press('Play audio by Jai');
    await press(next);
    routes['GET /api/post/single'] = () => single(another);
    await press('View post');
    expect(requests('GET', '/api/post/single?post_id=track2')).toHaveLength(1);
    expect(targets('Close media viewer')).toHaveLength(0);
    expect(players().some(node => node.props.paused === false)).toBe(false);
  });
  test.each([403, 404, 200])(
    'never substitutes stale or unrelated content when View post is unavailable (status %i)',
    async status => {
      await gallery(first);
      await press(open);
      routes['GET /api/post/single'] = () =>
        response({ status: 'success', data: last }, status);
      await press('View post');
      expect(contents()).not.toMatch(/Hidden|Salute/);
      expect(enlarged()).toBeUndefined();
      expect(button('Go back')).toBeDefined();
    },
  );
  test('Next requests more exactly once and advances past duplicate and non-photo items', async () => {
    const pending = delayed();
    await paged(() => pending.promise);
    const before = calls.length;
    await press(next);
    await press(next);
    expect(calls).toHaveLength(before + 1);
    expect(enlarged()).toContain('photo.jpg');
    await act(async () => {
      pending.resolve(page(2, first, track, last));
    });
    expect(enlarged()).toContain('island.jpg');
    expect(contents()).toContain('2 of 2');
    expect(button(next).props.disabled).toBe(true);
    await press('Previous media');
    expect(enlarged()).toContain('photo.jpg');
  });
  test('closing during pagination never reopens the viewer on a late result', async () => {
    const pending = delayed();
    await paged(() => pending.promise);
    await press(next);
    await press('Close image viewer');
    await act(async () => {
      pending.resolve(page(2, last));
    });
    expect(targets(open)).toHaveLength(2);
    expect(enlarged()).toBeUndefined();
  });
  test('Next retries a failed page while keeping the current photo visible', async () => {
    let attempt = 0;
    await paged(() => (++attempt === 1 ? response({}, 503) : page(2, last)));
    await press(next);
    expect(contents()).toContain('Tap Next to retry');
    expect(enlarged()).toContain('photo.jpg');
    await press(next);
    expect(enlarged()).toContain('island.jpg');
    expect(attempt).toBe(2);
  });
  test('a private next page clears the visible image and its tiles', async () => {
    await paged(() => response({}, 403));
    await press(next);
    expect(enlarged()).toBeUndefined();
    expect(targets(open)).toHaveLength(0);
    expect(contents()).toContain('This section is private.');
  });
});

describe('Phase 6E.3 full-screen navigation', () => {
  const photo = 'Open shared Thinkers photo';
  const prev = 'Previous media',
    next = 'Next media';
  const card = (id: string, filename: string, contentType = 'picture') => ({
    ...post,
    _id: id,
    content: 'Media ' + id,
    contentType,
    metadata: { media: { filename } },
  });
  const first = card('a', 'one.jpg');
  const last = card('z', 'two.png');
  const show = (...posts: unknown[]) => {
    routes['GET /api/post'] = () => response({ posts });
  };
  const picture = () =>
    tree.root
      .findAllByType(Image)
      .find(n => n.props.accessibilityLabel === 'Enlarged photo');
  const players = () =>
    tree.root.findAll(n => !!n.props.controls && !!n.props.onProgress);
  const controls = (label: string) =>
    tree.root
      .findAllByType(Pressable)
      .filter(n => n.props.accessibilityLabel === label);
  function checkPhoto(path: string) {
    expect(picture()?.props.source.uri).toBe(
      appConfig.mediaUrl + '/uploads/' + path,
    );
  }
  async function swipe(
    from: number[],
    to: number[],
    playback = false,
    cancel = false,
  ) {
    const area = tree.root.findByProps({
      testID: playback ? 'playback-gestures' : 'photo-gestures',
    });
    const point = ([locationX, locationY]: number[]) => ({
      locationX,
      locationY,
    });
    const origin = point(from),
      end = point(to);
    await act(async () => {
      area.props.onTouchStart({
        nativeEvent: {
          timestamp: 100,
          touches: [origin],
          locationY: origin.locationY,
        },
      });
      if (!playback)
        area.props.onTouchMove({
          nativeEvent: { timestamp: 120, touches: [end] },
        });
      if (cancel) area.props.onTouchCancel();
      area.props.onTouchEnd({
        nativeEvent: { timestamp: 160, touches: [], changedTouches: [end] },
      });
    });
  }
  test('starts at the tapped item, skips text, external URLs and documents, and stops at both boundaries', async () => {
    show(
      first,
      { _id: 'text', content: 'Words' },
      card('file', 'brief.pdf'),
      card('external', 'https://example.org/logo.jpg'),
      last,
    );
    await start();
    const before = calls.length;
    await act(async () => {
      controls(photo)[1].props.onPress();
    });
    expect(contents()).toContain('2 of 2');
    checkPhoto('two.png');
    expect(button(next).props.disabled).toBe(true);
    await swipe([250, 200], [30, 200]);
    checkPhoto('two.png');
    await press(prev);
    expect(button(prev).props.disabled).toBe(true);
    checkPhoto('one.jpg');
    await press(next);
    await press('Close image viewer');
    expect(picture()).toBeUndefined();
    expect(calls).toHaveLength(before);
  });
  test('a single attachment has no navigation or extra data requests', async () => {
    show(first);
    await start();
    await press(photo);
    expect(controls(next)).toHaveLength(0);
    expect(controls(prev)).toHaveLength(0);
    await swipe([260, 200], [60, 200]);
    checkPhoto('one.jpg');
    expect(requests('GET', '/api/post')).toHaveLength(1);
  });
  test('horizontal swipes browse at fit, never while panning, after cancellation or during a pinch', async () => {
    show(first, last);
    await start();
    await press(photo);
    await press('Zoom in');
    await swipe([250, 250], [50, 250]);
    checkPhoto('one.jpg');
    expect(contents()).toContain('150%');
    await press('Reset');
    await swipe([240, 250], [50, 250], false, true);
    await swipe([240, 250], [60, 50]);
    await swipe([245, 220], [215, 225]);
    checkPhoto('one.jpg');
    const surface = tree.root.findByProps({ testID: 'photo-gestures' }).props;
    const a = { locationX: 280, locationY: 120 },
      b = { locationX: 25, locationY: 120 };
    await act(async () => {
      surface.onTouchStart({ nativeEvent: { touches: [a] } });
      surface.onTouchStart({ nativeEvent: { touches: [a, b] } });
      surface.onTouchEnd({
        nativeEvent: { touches: [b], changedTouches: [a] },
      });
      surface.onTouchEnd({ nativeEvent: { touches: [], changedTouches: [b] } });
    });
    checkPhoto('one.jpg');
    await swipe([260, 235], [40, 230]);
    checkPhoto('two.png');
    await swipe([40, 230], [260, 235]);
    checkPhoto('one.jpg');
  });
  test('repeated files remain distinct posts and changing by button resets zoom', async () => {
    show(first, card('b', 'one.jpg'), last);
    await start();
    await press(photo);
    await press('Zoom in');
    await press(next);
    expect(contents()).toContain('2 of 3');
    expect(contents()).toContain('100%');
    await press(next);
    checkPhoto('two.png');
    await press('Zoom in');
    await press(prev);
    expect(contents()).toContain('100%');
  });
  test('only the active player mounts, audio and video change by swipe, and Android Back leaves inline players paused', async () => {
    show(
      first,
      card('film', 'film.mp4', 'video'),
      card('sound', 'sound.mp3', 'audio'),
      last,
    );
    await start();
    expect(players()).toHaveLength(2);
    await act(async () =>
      players()[0].props.onPlaybackStateChanged({ isPlaying: true }),
    );
    await press('Open video full screen');
    expect(contents()).toContain('2 of 4');
    expect(players()).toHaveLength(1);
    expect(players()[0].props.source.uri).toContain('film.mp4');
    await swipe([270, 100], [60, 100], true);
    expect(players()).toHaveLength(1);
    expect(players()[0].props.source.uri).toContain('sound.mp3');
    await press(next);
    expect(players()).toHaveLength(0);
    checkPhoto('two.png');
    await press(prev);
    await act(async () => {
      tree.root
        .findAllByType(Modal)
        .find(n => n.props.visible && contents(n).includes('3 of 4'))!
        .props.onRequestClose();
    });
    expect(players()).toHaveLength(2);
    expect(players().every(p => p.props.paused)).toBe(true);
    expect(controls(next)).toHaveLength(0);
  });
  test('audio opens full screen without autoplay and a scrub cannot change tracks', async () => {
    show(card('song', 'talk.mp3', 'audio'), last);
    await start();
    await press('Open audio full screen');
    expect(players()[0].props.paused).toBe(true);
    const frame = tree.root.findByProps({ testID: 'playback-gestures' });
    await act(async () =>
      frame.props.onLayout({ nativeEvent: { layout: { height: 500 } } }),
    );
    await swipe([240, 470], [40, 470], true);
    expect(players()[0].props.source.uri).toContain('talk.mp3');
    await press('Close media viewer');
    expect(controls(prev)).toHaveLength(0);
  });
  test('Smalls swipe vertically and skip full-length videos in the Smalls tab', async () => {
    await start();
    show(
      { ...card('clip1', 'short.mp4', 'video'), videoDuration: 35 },
      { ...card('movie', 'long.mp4', 'video'), videoDuration: 190 },
      card('clip2', 'second.mp4', 'small'),
    );
    await press('Open menu');
    await press('▶Thinkers Video');
    await press('Smalls');
    await press('Open video full screen');
    expect(contents()).toContain('1 of 2');
    await swipe([250, 210], [30, 210], true);
    expect(contents()).toContain('1 of 2');
    await swipe([120, 300], [125, 110], true);
    expect(players()[0].props.source.uri).toContain('second.mp4');
    await swipe([120, 110], [125, 300], true);
    expect(players()[0].props.source.uri).toContain('short.mp4');
  });
  test('a denied adjacent photo cannot block returning to the original or leak a protected URL', async () => {
    show(first, card('locked', 'private.jpg?mediaToken=old'), last);
    routes['POST /api/media/authorize'] = () => response({}, 403);
    await start();
    await press(photo);
    await press(next);
    await act(async () => {
      picture()!.props.onError();
    });
    expect(picture()).toBeUndefined();
    expect(contents()).not.toMatch(/private.jpg|mediaToken/);
    expect(requests('POST', '/api/media/authorize').map(c => c.body)).toEqual([
      { path: '/uploads/private.jpg' },
    ]);
    await press(prev);
    checkPhoto('one.jpg');
  });
  test('late renewal of a skipped item never replaces the current image', async () => {
    show(first, card('old', 'private.jpg?mediaToken=old'), last);
    const wait = delayed();
    routes['POST /api/media/authorize'] = () => wait.promise;
    await start();
    await press(photo);
    await press(next);
    await act(async () => {
      picture()!.props.onError();
    });
    await press(next);
    await act(async () => {
      wait.resolve(response({ url: '/uploads/private.jpg?mediaToken=new' }));
    });
    checkPhoto('two.png');
  });
  test('a filtered Photos list browses across already loaded pages without paging behind the viewer', async () => {
    await start();
    routes['GET /api/post'] = (_, path) => {
      const older = path.includes('page=2');
      return response({
        posts: older ? [last] : [first, card('other', 'voice.mp3', 'audio')],
        pagination: { page: older ? 2 : 1, hasNextPage: !older },
      });
    };
    await press('Open menu');
    await press('◉Photos / Audios');
    await press('Load more posts');
    const reads = calls.length;
    await press(photo);
    await press(next);
    checkPhoto('two.png');
    expect(contents()).toContain('2 of 2');
    await press('Close image viewer');
    expect(calls).toHaveLength(reads);
  });
  test('chat browsing stays within the open conversation and skips document messages', async () => {
    routes['GET /api/user/messages'] = () =>
      response({
        messages: ['seen.jpg', 'paper.pdf', 'attachment.jpg'].map(
          (fileUrl, i) => ({
            _id: String(i + 1),
            sender: 'a',
            receiver: 'me',
            fileUrl,
            timestamp: '2026-10-10T14:0' + i + ':00Z',
          }),
        ),
      });
    await openChat();
    await press(photo);
    await press(next);
    expect(contents()).toContain('2 of 2');
    checkPhoto('attachment.jpg');
    await press('Close image viewer');
    expect(button('All chats')).toBeDefined();
  });
  test('received tags never include sent tag media in the sequence', async () => {
    routes['GET /api/post/tags/user'] = () =>
      response({
        received: [
          { _id: 'r1', post: first },
          { _id: 'r2', post: last },
        ],
        sent: [{ _id: 's', post: card('sent', 'sent.jpg') }],
      });
    await start();
    await press('Profile');
    await press('◌Tags0');
    await press(photo);
    await press(next);
    checkPhoto('two.png');
    expect(button(next).props.disabled).toBe(true);
    await press('Close image viewer');
    await press('Sent');
    await press(photo);
    checkPhoto('sent.jpg');
    expect(controls(prev)).toHaveLength(0);
  });
});

describe('Phase 6E.2 profile photos', () => {
  const original = '/uploads/profile-images/self.png';
  const full = () =>
    tree.root
      .findAllByType(Image)
      .find(n => n.props.accessibilityLabel === 'Enlarged photo');
  const open = async (uri: string) => {
    await press('Open profile photo');
    expect(full()?.props.source).toEqual({ uri });
    expect(full()?.props.resizeMode).toBe('contain');
  };
  const setProfile = (profilePicture: string, role: Role = 'Socializer') => {
    routes['GET /api/userdetail'] = () =>
      response({ user: { fullName: 'Tester', role, profilePicture } });
  };
  test.each(['Socializer', 'Researcher', 'Investor'] as Role[])(
    'shows the full %s photo, resets zoom and handles Android Back',
    async role => {
      setProfile(original, role);
      await start(role);
      await press('Profile');
      const before = calls.length;
      await open(appConfig.mediaUrl + original);
      await press('Zoom in');
      expect(contents()).toContain('150%');
      await press('Close image viewer');
      await open(appConfig.mediaUrl + original);
      expect(contents()).toContain('100%');
      await act(async () => {
        tree.root
          .findAllByType(Modal)
          .find(node => node.props.visible && contents(node).includes('Reset'))!
          .props.onRequestClose();
      });
      expect(full()).toBeUndefined();
      expect(button('Edit profile')).toBeDefined();
      expect(calls).toHaveLength(before);
    },
  );
  test('a missing photo is a noninteractive role initial', async () => {
    setProfile('  ');
    await start();
    await press('Profile');
    expect(
      tree.root
        .findAllByType(Pressable)
        .some(node => node.props.accessibilityLabel === 'Open profile photo'),
    ).toBe(false);
    expect(contents()).toContain('S · Socializer');
    expect(requests('POST', '/api/media/authorize')).toHaveLength(0);
  });
  test('visiting an author opens the correct profile first and returning to self switches photos', async () => {
    const guest = {
      user_id: 'alex',
      role: 'Investor',
      fullName: 'Alex',
      username: 'private-alex',
      profilePicture: 'alex.jpg',
    };
    routes['GET /api/post'] = () =>
      response({ posts: [{ ...post, ...guest }] });
    routes['GET /api/userdetail'] = (_, path) =>
      response({
        user: path.includes('alex')
          ? guest
          : {
              fullName: 'Tester',
              role: 'Socializer',
              profilePicture: original,
            },
      });
    routes['GET /api/follow/isFollowing'] = () =>
      response({ isFollowing: false });
    routes['POST /api/profile'] = body =>
      body.user_id === 'me'
        ? section(body.tab, overview)
        : response({
            status: 'success',
            isOwner: false,
            tab: body.tab,
            data: guest,
          });
    await start();
    await press('View profile of Alex');
    expect(full()).toBeUndefined();
    expect(contents()).toContain("Alex's profile");
    await open(appConfig.mediaUrl + '/uploads/alex.jpg');
    expect(contents()).not.toMatch(
      /private-alex|Edit profile|Change profile image/,
    );
    await press('Close image viewer');
    await press('Go back');
    await press('Profile');
    await open(appConfig.mediaUrl + original);
  });
  test('preview preserves the profile draft and uses the replacement immediately', async () => {
    setProfile(original);
    await edit();
    await typeIn('About me', 'Draft biography');
    await open(appConfig.mediaUrl + original);
    await press('Close image viewer');
    expect(field('Draft biography')).toBeDefined();
    expect(launchImageLibrary).not.toHaveBeenCalled();
    const updated = '/uploads/profile-images/replaced.jpg?mediaToken=sample';
    routes['POST /api/upload-profile-pic'] = () =>
      response({ status: 'success', profilePicture: updated });
    jest
      .mocked(launchImageLibrary)
      .mockResolvedValueOnce({
        assets: [{ uri: 'file:///updated.jpg', type: 'image/jpeg' }],
      });
    await press('Change profile image');
    await open(appConfig.mediaUrl + updated);
    expect(photoUris()).not.toContain(appConfig.mediaUrl + original);
    expect(saves()).toHaveLength(0);
  });
  test('retries a failed photo through existing authorization without sharing old tokens', async () => {
    setProfile(original + '?mediaToken=old');
    routes['POST /api/media/authorize'] = () =>
      response({ message: 'Denied' }, 403);
    await start();
    await press('Profile');
    await open(appConfig.mediaUrl + original + '?mediaToken=old');
    await act(async () => {
      full()!.props.onError();
    });
    expect(contents()).toContain('Image unavailable');
    expect(contents()).not.toMatch(/uploads|mediaToken/);
    expect(full()).toBeUndefined();
    expect(requests('POST', '/api/media/authorize').map(c => c.body)).toEqual([
      { path: original },
    ]);
    const renewed = original + '?mediaToken=new';
    routes['POST /api/media/authorize'] = () => response({ url: renewed });
    await press('Try again');
    expect(full()?.props.source.uri).toBe(appConfig.mediaUrl + renewed);
    await press('Close image viewer');
    await open(appConfig.mediaUrl + renewed);
  });
  test('a failed thumbnail can be retried before opening', async () => {
    setProfile(original);
    routes['POST /api/media/authorize'] = () => response({}, 404);
    await start();
    await press('Profile');
    await act(async () => {
      tree.root
        .findAllByType(Image)
        .find(n => n.props.accessibilityLabel === 'Tester profile photo')!
        .props.onError();
    });
    expect(full()).toBeUndefined();
    routes['POST /api/media/authorize'] = () =>
      response({ url: original + '?mediaToken=renewed' });
    await press('Retry image');
    await open(appConfig.mediaUrl + original + '?mediaToken=renewed');
  });
  test('an authorized company logo opens in the viewer in both view and edit modes', async () => {
    const path = '/uploads/profile-assets/company.png';
    setProfile(original, 'Investor');
    routes['POST /api/profile'] = body =>
      section(
        body.tab,
        body.tab === 'overview'
          ? overview
          : { companyInfo: [{ companyLogo: path }] },
      );
    const launch = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
    await start('Investor');
    await press('Profile');
    for (const editing of [false, true]) {
      if (editing) await press('Edit profile');
      await press('Investor Information');
      await press('View Company logo');
      expect(full()?.props.source.uri).toBe(appConfig.mediaUrl + path);
      await press('Close image viewer');
      expect(button('Open Company logo')).toBeDefined();
    }
    expect(launch).not.toHaveBeenCalled();
  });
});

describe('Phase 6E.1 photo viewer', () => {
  const pt = (locationX: number, locationY = 250) => ({ locationX, locationY });
  type Finger = ReturnType<typeof pt>;
  const surface = () => tree.root.findByProps({ testID: 'photo-gestures' });
  const transform = () =>
    surface()
      .findAllByType(View)
      .find(v => v.props.pointerEvents === 'none')!.props.style[1].transform;
  const scale = () => transform()[2].scale;
  function touch(
    kind: string,
    time: number,
    touches: Finger[],
    changed = touches,
  ) {
    surface().props['onTouch' + kind]({
      nativeEvent: { timestamp: time, touches, changedTouches: changed },
    });
  }
  function tap(x: number, time: number) {
    touch('Start', time, [pt(x)]);
    touch('End', time + 40, [], [pt(x)]);
  }
  function layout(width = 300, height = 500) {
    surface().props.onLayout({ nativeEvent: { layout: { width, height } } });
  }
  async function photo() {
    routes['GET /api/post'] = () => response({ posts: [post] });
    await start();
    await press('Open shared Thinkers photo');
    await act(async () => {
      layout();
      const image = tree.root
        .findAllByType(Image)
        .find(node => node.props.accessibilityLabel === 'Enlarged photo')!;
      image.props.onLoad({
        nativeEvent: { source: { width: 600, height: 400 } },
      });
    });
  }
  test('single tap leaves the viewer open, two taps focus the touched point and a second pair resets', async () => {
    await photo();
    await act(async () => tap(80, 0));
    expect(scale()).toBe(1);
    await act(async () => tap(80, 170));
    expect(transform()).toEqual([
      { translateX: 105 },
      { translateY: 0 },
      { scale: 2.5 },
    ]);
    await act(async () => {
      tap(255, 500);
      tap(255, 650);
    });
    expect(scale()).toBe(1);
    expect(transform()[0].translateX).toBe(0);
  });
  test('slow or far apart taps, cancelled touches and drags cannot trigger double tap', async () => {
    await photo();
    await act(async () => {
      tap(80, 5);
      tap(80, 600);
      tap(210, 720);
      touch('Start', 770, [pt(210)]);
      surface().props.onTouchCancel();
      tap(210, 875);
      touch('Start', 965, [pt(210)]);
      touch('Move', 990, [pt(150)]);
      touch('End', 1010, [], [pt(210)]);
      tap(210, 1100);
    });
    expect(scale()).toBe(1);
  });
  test('pinching uses the midpoint and two-dimensional distance regardless of finger order', async () => {
    await photo();
    await act(async () => {
      touch('Start', 10, [pt(100, 200), pt(100, 300)]);
      touch('Move', 50, [pt(120, 350), pt(120, 150)]);
    });
    expect(transform()).toEqual([
      { translateX: 70 },
      { translateY: 0 },
      { scale: 2 },
    ]);
  });
  test('a pinch released at a displayed 100% refits before the next double tap', async () => {
    await photo();
    await act(async () => {
      touch('Start', 10, [pt(100), pt(200)]);
      touch('Move', 30, [pt(25), pt(275)]);
      touch('Move', 60, [pt(100), pt(200.001)]);
      touch('End', 90, [pt(100)], [pt(200.001)]);
      touch('End', 110, [], [pt(100)]);
    });
    expect(contents()).toContain('100%');
    expect(button('Zoom out').props.disabled).toBe(true);
    await act(async () => {
      tap(140, 500);
      tap(140, 650);
    });
    expect(scale()).toBe(2.5);
  });
  test('pinching clamps to 1–5x, ignores coincident fingers and resets offsets', async () => {
    await photo();
    await act(async () => {
      touch('Start', 10, [pt(120), pt(120)]);
      touch('Move', 20, [pt(120), pt(140)]);
      touch('Move', 30, [pt(0), pt(300)]);
    });
    expect(scale()).toBe(5);
    expect(button('Zoom in').props.disabled).toBe(true);
    await act(async () => touch('Move', 40, [pt(120), pt(140)]));
    expect(transform()).toEqual([
      { translateX: 0 },
      { translateY: 0 },
      { scale: 1 },
    ]);
    expect(button('Zoom out').props.disabled).toBe(true);
  });
  test('lifting one finger after pinch rebases panning with no jump and respects image edges', async () => {
    await photo();
    await act(async () => {
      touch('Start', 0, [pt(100), pt(200)]);
      touch('Move', 10, [pt(50), pt(250)]);
      touch('End', 20, [pt(50)], [pt(250)]);
      touch('Move', 30, [pt(70, 310)]);
    });
    expect(transform()).toEqual([
      { translateX: 20 },
      { translateY: 0 },
      { scale: 2 },
    ]);
    await act(async () => touch('Move', 40, [pt(299, 400)]));
    expect(transform()[0].translateX).toBe(150);
    await press('Reset');
    expect(scale()).toBe(1);
  });
  test('the toolbar works after a pinch and a viewport change refits the image', async () => {
    await photo();
    await act(async () => {
      touch('Start', 0, [pt(120), pt(180)]);
      touch('Move', 10, [pt(60), pt(240)]);
      touch('End', 20, [], [pt(60), pt(240)]);
    });
    await press('Zoom out');
    expect(contents()).toContain('250%');
    await press('Zoom in');
    expect(contents()).toContain('300%');
    await act(async () => layout(500, 300));
    expect(scale()).toBe(1);
  });
  test('Android Back and the close button both discard zoom on reopen', async () => {
    await photo();
    await press('Zoom in');
    await act(async () => tree.root.findByType(Modal).props.onRequestClose());
    expect(tree.root.findAllByProps({ testID: 'photo-gestures' })).toHaveLength(
      0,
    );
    await press('Open shared Thinkers photo');
    expect(scale()).toBe(1);
    await press('Zoom in');
    await press('Close image viewer');
    await press('Open shared Thinkers photo');
    expect(scale()).toBe(1);
  });
  test('a photo in a message opens the same viewer and preserves the unsent draft', async () => {
    routes['GET /api/user/messages'] = () =>
      response({
        messages: [
          {
            _id: 'pic',
            sender: 'a',
            receiver: 'me',
            type: 'image/png',
            fileUrl: '/uploads/photo.png',
          },
        ],
      });
    await openChat();
    await typeIn('Write a message', 'Keep my draft');
    await press('Open shared Thinkers photo');
    await act(async () => {
      layout();
      tap(100, 0);
      tap(100, 170);
    });
    expect(scale()).toBe(2.5);
    await press('Close image viewer');
    expect(draft().props.value).toBe('Keep my draft');
  });
});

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
    await switchChat('Blair');
    expect(draft().props.value).toBe('');
    await press('➤');
    expect(sends()).toHaveLength(0);
    await typeIn('Write a message', 'For Blair');
    await switchChat('Alex');
    expect(draft().props.value).toBe('For Alex');
    await press('➤');
    expect(sends()[0].body).toEqual({
      sender: 'me',
      receiver: 'a',
      text: 'For Alex',
    });
    await switchChat('Blair');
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
    await switchChat('Blair');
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
    await switchChat('Blair');
    expect(contents()).not.toContain('Retry');
    await switchChat('Alex');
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
    await switchChat('Blair');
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
    await switchChat('Blair');
    await typeIn('Write a message', 'Hello Blair');
    await act(async () => {
      pending.resolve(response({ status: 'error', message: 'Offline' }));
    });
    expect(draft().props.value).toBe('Hello Blair');
    expect(contents()).not.toContain('Retry');
    await switchChat('Alex');
    expect(draft().props.value).toBe('Hello Alex');
    routes['POST /api/user/messages'] = () => response({ status: 'success' });
    await press('Retry');
    expect(sends().map(x => x.body)).toEqual(
      [1, 2].map(() => ({ sender: 'me', receiver: 'a', text: 'Hello Alex' })),
    );
    await switchChat('Blair');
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
    await press('▤Blogs / Articles');
    expect(contents()).toContain('No blogs available');
    await press('Open menu');
    await press('◉Photos / Audios');
    expect(contents()).toContain('No photos available');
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
  test('Create preserves public text posts and blocks video without a file', async () => {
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
        posts: Array.from({ length: first ? 10 : 1 }, (_value, i) => ({
          ...post,
          user_id: 'alex',
          _id: (first ? 'a' : 'b') + i,
          fullName: 'Alex',
          content: first ? 'Friends first' : 'Friends second',
        })),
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
    await openInbox();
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
        posts: Array.from({ length: n < 3 ? 10 : 1 }, (_value, i) => ({
          ...post,
          user_id: 'alex',
          _id: 'item-' + n + '-' + i,
          fullName: 'Alex',
          content: 'Friends page ' + n,
        })),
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
      expect(authors).toHaveLength(21);
      authors[20].props.onPress();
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

describe('Phase 2B profiles and connections', () => {
  const alex = {
    user_id: 'alex',
    fullName: 'Alex',
    role: 'Researcher',
    profilePicture: 'alex.jpg',
    username: 'private-handle',
  };
  const visitorPost = {
    ...post,
    _id: 'a',
    user_id: 'alex',
    fullName: 'Alex',
    user_role: 'Researcher',
  };
  function configureVisitor(role: Role = 'Researcher') {
    routes['GET /api/post'] = () => response({ posts: [visitorPost] });
    routes['GET /api/userdetail'] = (_, path) =>
      response({
        user: path.includes('user_id=alex')
          ? {
              _id: 'alex',
              username: 'private-handle',
              profilePicture: 'alex.jpg',
              role,
            }
          : { _id: 'me', fullName: 'Tester', role: 'Socializer' },
      });
    routes['POST /api/profile'] = body =>
      body.user_id === 'me'
        ? section(body.tab, overview)
        : response({
            isOwner: false,
            role,
            status: 'success',
            tab: body.tab,
            data:
              body.tab === 'overview'
                ? { ...alex, role }
                : {
                    user_id: 'alex',
                    username: 'private-handle',
                    specialization: 'Cosmology',
                  },
          });
    routes['GET /api/follow/isFollowing'] = () =>
      response({ isFollowing: false });
  }
  test.each(['Socializer', 'Researcher', 'Investor'] as Role[])(
    'shows the right visitor name, photo, read-only fields and %s tabs',
    async role => {
      configureVisitor(role);
      await start();
      await press('View profile of Alex');
      expect(contents()).toContain("Alex's profile");
      expect(contents()).not.toContain('private-handle');
      expect(contents()).not.toContain('Edit profile');
      expect(contents().includes('Investment Overview')).toBe(
        role === 'Investor',
      );
      expect(contents().includes('Product / Process')).toBe(
        role === 'Researcher',
      );
      expect(contents().includes('Researcher Information')).toBe(
        role !== 'Socializer',
      );
      expect(tree.root.findAllByType(TextInput)).toHaveLength(0);
      expect(photoUris()).toContain(appConfig.mediaUrl + '/uploads/alex.jpg');
      expect(requests('POST', '/api/profile')).toHaveLength(1);
      expect(requests('GET', '/api/userdetail')).toHaveLength(2);
      await press('Professional Information');
      expect(contents()).toContain('Cosmology');
      expect(contents()).not.toContain('private-handle');
      await press('Profile');
      expect(contents()).toContain('Your profile');
      expect(contents()).not.toContain("Alex's profile");
      expect(requests('GET', '/api/userdetail')).toHaveLength(2);
    },
  );
  test('late visitor stats and profile details cannot replace the owner', async () => {
    configureVisitor();
    const details = delayed(),
      stats = delayed();
    routes['GET /api/user/stats'] = (_, path) =>
      path.includes('alex')
        ? stats.promise
        : response({ counts: { posts: 4 } });
    await start();
    routes['GET /api/userdetail'] = () => details.promise;
    await press('View profile of Alex');
    await press('Profile');
    await act(async () => {
      stats.resolve(response({ counts: { posts: 88 } }));
      details.resolve(response({ user: alex }));
    });
    expect(contents()).toContain('Your profile');
    expect(contents()).toContain('◌Posts4');
    expect(contents()).not.toContain('Alex');
    expect(photoUris()).not.toContain(appConfig.mediaUrl + '/uploads/alex.jpg');
  });
  test('failed visitor detail never falls back to the owner', async () => {
    configureVisitor();
    await start();
    routes['GET /api/userdetail'] = () => response({}, 503);
    await press('View profile of Alex');
    expect(contents()).not.toContain('Tester');
    routes['GET /api/userdetail'] = () => response({ user: alex });
    await press('Retry profile');
    expect(contents()).toContain("Alex's profile");
  });
  test('follow refreshes displayed counts, rejects double taps and does not fake success', async () => {
    configureVisitor();
    const pending = delayed();
    routes['GET /api/user/stats'] = () =>
      response({ counts: { followers: 3 } });
    routes['POST /api/follow'] = () => pending.promise;
    await start();
    await press('View profile of Alex');
    const follow = button('Follow').props.onPress;
    await act(async () => {
      follow();
      follow();
    });
    expect(requests('POST', '/api/follow')).toHaveLength(1);
    routes['GET /api/user/stats'] = () =>
      response({ counts: { followers: 4 } });
    await act(async () => {
      pending.resolve(response({ status: 'success' }));
    });
    expect(contents()).toContain('◌Followers4');
    expect(requests('GET', '/api/user/stats')).toHaveLength(2);
    routes['POST /api/follow'] = () => response({}, 503);
    await press('Following');
    expect(button('Following')).toBeDefined();
    expect(contents()).toContain('◌Followers4');
  });
  test('Followings uses the singular route with the correct target and supports returning', async () => {
    configureVisitor();
    routes['GET /api/follow/following'] = () =>
      response({
        followings: [
          { target_user_id: 'alex', user_id: 'me', user_details: alex },
        ],
      });
    await start();
    await press('Profile');
    await press('◌Followings0');
    expect(requests('GET', '/api/follow/following?user_id=me')).toHaveLength(1);
    expect(contents()).not.toContain('private-handle');
    await press('View profile of Alex');
    expect(contents()).toContain("Alex's profile");
    await press('Go back');
    expect(button('View profile of Alex')).toBeDefined();
  });
  test('Tags use the sent and received lists and change read status only after confirmation', async () => {
    routes['GET /api/post/tags/user'] = () =>
      response({
        received: [
          {
            _id: 'r1',
            tagged_by: { ...alex, _id: 'alex' },
            isRead: false,
            post: { content: 'Received text' },
          },
        ],
        sent: [
          {
            _id: 's1',
            tagged_to: { ...alex, _id: 'alex' },
            post: { content: 'Sent text' },
          },
        ],
      });
    routes['PATCH /api/post/tag/read'] = () => response({}, 503);
    await start();
    await press('Profile');
    await press('◌Tags0');
    expect(contents()).toContain('Received text');
    expect(contents()).not.toContain('Sent text');
    await press('Mark as read');
    expect(contents()).toContain('Unread');
    routes['PATCH /api/post/tag/read'] = () => response({ status: 'success' });
    await press('Mark as read');
    expect(requests('PATCH', '/api/post/tag/read')[1].body).toEqual({
      tag_id: 'r1',
      userId: 'me',
    });
    expect(contents()).not.toContain('Unread');
    await press('Sent');
    expect(contents()).toContain('Sent text');
    expect(contents()).not.toContain('Received text');
    expect(requests('GET', '/api/post?')).toHaveLength(1);
  });
  test('visitor cannot mark another member’s tag as read', async () => {
    configureVisitor();
    routes['GET /api/post/tags/user'] = () =>
      response({
        received: [
          {
            _id: 'r',
            tagged_by: { _id: 'me', fullName: 'Tester' },
            isRead: false,
            post: { content: 'Visitor tag' },
          },
        ],
        sent: [],
      });
    await start();
    await press('View profile of Alex');
    await press('◌Tags0');
    expect(contents()).toContain('Visitor tag');
    expect(contents()).not.toContain('Mark as read');
    expect(contents()).not.toContain('Unread');
  });
});
function photoUris() {
  return tree.root.findAllByType(Image).map(n => n.props.source?.uri);
}
describe('Phase 2B editing and attachments', () => {
  test.each(['Socializer', 'Researcher', 'Investor'] as Role[])(
    'saves only writable Overview values and reloads them for %s',
    async role => {
      routes['GET /api/userdetail'] = () =>
        response({ user: { fullName: 'Tester', role } });
      await start(role);
      await press('Profile');
      await press('Edit profile');
      await typeIn('About me', 'Updated for ' + role);
      await press('Save section');
      expect(saves()[0].body.data).toEqual({
        aboutUser: 'Updated for ' + role,
        testimonials: '',
      });
      expect(
        requests('POST', '/api/profile').filter(c => c.body.tab === 'overview'),
      ).toHaveLength(3);
      await press('Done');
      expect(contents()).toContain('Updated for ' + role);
    },
  );

  test('a read-back mismatch leaves the edit unsaved', async () => {
    await edit();
    routes['POST /api/profile'] = () => section('overview', overview);
    await typeIn('About me', 'Unsaved version');
    await press('Save section');
    expect(field('Unsaved version')).toBeTruthy();
    expect(button('Save section').props.disabled).toBe(false);
    expect(Alert.alert).toHaveBeenCalledWith(
      'Save failed',
      expect.stringContaining('Could not verify'),
    );
  });

  test('adds and removes the first social link and a company, preserving the web payload format', async () => {
    await edit();
    routes['POST /api/profile'] = () =>
      section('professionalInfo', {
        areaOfInterest: 'Physics',
        previousCompany: [],
        socialLink: [],
      });
    await press('Professional Information');
    await press('Add social link');
    await typeIn('Platform', 'LinkedIn');
    await typeIn('Link', 'bad link');
    expect(button('Save section').props.disabled).toBe(true);
    await typeIn('bad link', 'https://linkedin.com/in/example');
    await press('Add previous company');
    await typeIn('Previous Company Name', 'Company');
    await press('Save section');
    expect(saves()[0].body.data).toMatchObject({
      socialLink: [
        { type: 'LinkedIn', value: 'https://linkedin.com/in/example' },
      ],
      previousCompany: [{ previousCompanyName: 'Company' }],
    });
    await press('Remove previous company 1');
    await press('Remove social link 1');
    await press('Save section');
    expect(saves()[1].body.data).toMatchObject({
      socialLink: [],
      previousCompany: [],
    });
  });

  test('research domains support creation and removal while prompts remain read-only', async () => {
    routes['GET /api/userdetail'] = () =>
      response({ user: { role: 'Researcher', fullName: 'Tester' } });
    await start('Researcher');
    await press('Profile');
    await press('Edit profile');
    routes['POST /api/profile'] = () =>
      section('researcherInfo', {
        specialization: 'Robotics',
        researchDomains: [],
      });
    await press('Researcher Information');
    await press('Add research domain');
    await typeIn('Research domain', 'Automation');
    await press('Save section');
    expect(saves()[0].body.data).toMatchObject({
      researchDomains: ['Automation'],
    });
    await press('Remove research domain 1');
    await press('Save section');
    expect(saves()[1].body.data).toMatchObject({ researchDomains: [] });
  });
  test('company logo uses the supported assetType and the stored server URL', async () => {
    await start('Investor');
    await press('Profile');
    await press('Edit profile');
    routes['POST /api/profile'] = () =>
      section('investorInfo', { companyInfo: [] });
    routes['POST /api/profile/upload-asset'] = () =>
      response(
        { status: 'success', url: '/uploads/profile-assets/company.png' },
        201,
      );
    jest.mocked(launchImageLibrary).mockResolvedValueOnce({
      assets: [
        {
          uri: 'file:///logo.png',
          type: 'image/png',
          fileName: 'logo.png',
          fileSize: 2600,
        },
      ],
    });
    const append = jest.spyOn(FormData.prototype, 'append');
    await press('Investor Information');
    await press('Add company');
    await press('Upload company logo');
    expect(append).toHaveBeenCalledWith('assetType', 'companyLogo');
    expect(photoUris()).toContain(
      appConfig.mediaUrl + '/uploads/profile-assets/company.png',
    );
    await press('Save section');
    expect(saves()[0].body.data).toMatchObject({
      companyInfo: [{ companyLogo: '/uploads/profile-assets/company.png' }],
    });
  });
  test('PDF and XLSX picker selections survive save and reload in the product section', async () => {
    routes['GET /api/userdetail'] = () =>
      response({ user: { role: 'Researcher', fullName: 'Tester' } });
    await start('Researcher');
    await press('Profile');
    await press('Edit profile');
    routes['POST /api/profile'] = () =>
      section('productProcessInfo', { productInfo: [] });
    const append = jest.spyOn(FormData.prototype, 'append');
    routes['POST /api/profile/upload-asset'] = () =>
      response(
        {
          status: 'success',
          url:
            '/uploads/profile-assets/' +
            (requests('POST', '/api/profile/upload-asset').length === 1
              ? 'pitch.pdf'
              : 'cost.xlsx'),
        },
        201,
      );
    await press('Product / Process');
    await press('Add product or process');
    for (const [label, name, type] of [
      ['pitch deck', 'pitch.pdf', 'application/pdf'],
      [
        'financial projection',
        'cost.xlsx',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      ],
    ]) {
      jest.mocked(pick).mockResolvedValueOnce([
        {
          uri: 'content://example/' + name,
          name,
          type,
          size: 1024,
          nativeType: type,
          isVirtual: false,
          error: null,
          convertibleToMimeTypes: null,
          hasRequestedType: true,
        },
      ]);
      await press('Upload ' + label);
    }
    expect(append).toHaveBeenCalledWith('assetType', 'pitchDeck');
    expect(append).toHaveBeenCalledWith('assetType', 'projection');
    await press('Save section');
    const data = saves()[0].body.data;
    expect(data).toMatchObject({
      productInfo: [
        {
          pitchDeck: '/uploads/profile-assets/pitch.pdf',
          projection: '/uploads/profile-assets/cost.xlsx',
        },
      ],
    });
    routes['POST /api/profile'] = body =>
      section(
        body.tab,
        body.tab === 'overview' ? overview : JSON.parse(JSON.stringify(data)),
      );
    await press('Done');
    await press('Product / Process');
    expect(contents()).toContain('Open PDF');
    expect(contents()).toContain('Open spreadsheet');
    expect(contents()).not.toContain('content://');
  });
  test('invalid dates, years, email, phone and unsupported attachments fail before saving', () => {
    for (const data of [
      { filingDate: '2025-02-29' },
      { graduationYear: '0999' },
      { professionalEmail: 'bad' },
      { founderMobile: 'abc' },
    ])
      expect(validateFields(data)).toBeTruthy();
    expect(validateFields({ filingDate: '2024-02-29' })).toBeUndefined();
    expect(() =>
      checkedFile(
        { uri: 'local', name: 'x.pdf', type: 'image/png' },
        'pitchDeck',
      ),
    ).toThrow();
    expect(() =>
      checkedFile(
        { uri: 'local', name: 'x.pdf', size: 20 * 1024 * 1024 + 1 },
        'pitchDeck',
      ),
    ).toThrow();
    expect(() =>
      checkedFile({ uri: 'local', name: 'x.xls' }, 'projection'),
    ).toThrow();
    expect(() =>
      checkedFile(
        { uri: 'local', name: 'x.png', size: 5 * 1024 * 1024 + 1 },
        'entityLogo',
      ),
    ).toThrow();
  });
  test('upload failure leaves the previous attachment and draft intact', async () => {
    routes['GET /api/userdetail'] = () =>
      response({ user: { role: 'Researcher', fullName: 'Tester' } });
    await start('Researcher');
    await press('Profile');
    await press('Edit profile');
    routes['POST /api/profile'] = () =>
      section('entrepreneurStartup', {
        entity: [
          {
            entityName: 'Before',
            entityLogo: '/uploads/profile-assets/original.png',
          },
        ],
      });
    routes['POST /api/profile/upload-asset'] = () => response({}, 503);
    jest.mocked(launchImageLibrary).mockResolvedValueOnce({
      assets: [{ uri: 'file:///new.png', type: 'image/png' }],
    });
    await press('Entrepreneur / Startup');
    await typeIn('Before', 'After');
    await press('Replace entity logo');
    expect(photoUris()).toContain(
      appConfig.mediaUrl + '/uploads/profile-assets/original.png',
    );
    expect(field('After')).toBeTruthy();
    expect(saves()).toHaveLength(0);
  });
});

describe('Phase 2B shared identity and profile links', () => {
  const person = {
    user_id: 'alex',
    role: 'Investor',
    user_role: 'Investor',
    profilePicture: 'alex.jpg',
    fullName: 'Alex',
    username: 'private-alex',
  };
  const contentPost = { ...post, ...person, numSpread: 9 };
  beforeEach(() => {
    routes['GET /api/post'] = () => response({ posts: [contentPost] });
    routes['GET /api/userdetail'] = (_, path) =>
      response({
        user: path.includes('alex')
          ? person
          : {
              _id: 'me',
              fullName: 'Tester',
              profilePicture: 'start.jpg',
              role: 'Socializer',
            },
      });
    routes['POST /api/profile'] = body =>
      body.user_id === 'me'
        ? section(body.tab, overview)
        : response({
            status: 'success',
            isOwner: false,
            tab: body.tab,
            data: person,
          });
    routes['GET /api/follow/isFollowing'] = () =>
      response({ isFollowing: false });
  });
  test('new login and uploaded photos appear in the drawer, self profile and feed', async () => {
    jest.mocked(AsyncStorage.getItem).mockResolvedValueOnce(null);
    routes['POST /api/login'] = () =>
      response({
        status: 'success',
        user_id: 'me',
        username: 'Tester',
        user_role: 'Socializer',
        token: owner.token,
      });
    await start();
    await typeIn('Enter email or username', 'Tester');
    await typeIn('Enter password', 'example');
    const submit = tree.root
      .findAllByType(Pressable)
      .find(n => contents(n) === 'Login' && n.props.style);
    await act(async () => {
      submit!.props.onPress();
    });
    expect(photoUris()).toContain(appConfig.mediaUrl + '/uploads/start.jpg');
    await press('Open menu');
    await press('View my profile');
    await press('Edit profile');
    routes['POST /api/upload-profile-pic'] = () =>
      response({
        status: 'success',
        profilePicture: '/uploads/profile-images/updated.jpg?mediaToken=sample',
      });
    jest.mocked(launchImageLibrary).mockResolvedValueOnce({
      assets: [{ uri: 'file:///updated.jpg', type: 'image/jpeg' }],
    });
    await press('Change profile image');
    await press('Done');
    const uri =
      appConfig.mediaUrl +
      '/uploads/profile-images/updated.jpg?mediaToken=sample';
    expect(photoUris()).toContain(uri);
    await press('⌂Home');
    expect(photoUris()).toContain(uri);
    await press('Open menu');
    expect(photoUris().filter(value => value === uri)).toHaveLength(2);
    expect(photoUris()).not.toContain(
      appConfig.mediaUrl + '/uploads/start.jpg',
    );
  });
  test('chat avatar and notification lead to their actor without exposing a username', async () => {
    routes['GET /api/user/message-contacts'] = () =>
      response({ contacts: [{ ...person, id: 'alex', isOnline: true }] });
    routes['GET /api/notifications'] = () =>
      response({
        data: [
          {
            actor_id: 'alex',
            actorDetail: {
              fullName: 'Alex',
              role: 'Investor',
              profileImage: 'alex.jpg',
            },
            message: 'New notification',
          },
        ],
      });
    await openInbox();
    for (const screen of ['Messages', 'Notifications']) {
      if (screen === 'Notifications') await press(screen);
      expect(photoUris()).toContain(appConfig.mediaUrl + '/uploads/alex.jpg');
      expect(contents()).not.toContain('private-alex');
      expect(contents()).toContain('I · Investor');
      await press('View profile of Alex');
      expect(contents()).toContain("Alex's profile");
      await press('Go back');
      expect(contents()).toContain(screen);
    }
  });
  test('a profile collection author and a Spread participant link to the selected visitor', async () => {
    routes['GET /api/post/action-users'] = () =>
      response({ users: [{ ...person, fullName: 'Alex', user_id: 'alex' }] });
    await start();
    await press('Profile');
    await press('◌Blogs0');
    await press('View profile of Alex');
    expect(contents()).toContain("Alex's profile");
    await press('Go back');
    expect(contents()).toContain('Blogs for this profile');
    await press('9');
    const matches = tree.root
      .findAllByType(Pressable)
      .filter(node => node.props.accessibilityLabel === 'View profile of Alex');
    expect(matches).toHaveLength(2);
    await act(async () => {
      matches[1].props.onPress();
    });
    expect(contents()).toContain("Alex's profile");
    await press('Go back');
    expect(contents()).toContain('Blogs for this profile');
  });
  test('a Spread author link uses original identity while ownership remains with the sharer', async () => {
    routes['GET /api/post'] = () =>
      response({
        posts: [
          {
            ...post,
            original_user: { original_user: { ...person, post_id: 'parent' } },
          },
        ],
      });
    await start();
    await press('Post options');
    expect(contents()).toContain('Edit Visibility');
    await press('View profile of Alex');
    expect(contents()).toContain("Alex's profile");
  });
  test('search retains the selected member when opening and returning from a profile', async () => {
    routes['GET /api/user/search'] = () => response({ users: [person] });
    jest.useFakeTimers();
    try {
      await start();
      await press('Search');
      await typeIn('Search people...', 'Alex');
      await act(async () => {
        jest.advanceTimersByTime(301);
      });
      expect(photoUris()).toContain(appConfig.mediaUrl + '/uploads/alex.jpg');
      expect(contents()).not.toContain('private-alex');
      await press('View profile of Alex');
      expect(contents()).toContain("Alex's profile");
      await press('Go back');
      expect(field('Alex')).toBeDefined();
    } finally {
      jest.useRealTimers();
    }
  });
  test('protected profile media is rendered without exposing the URL and reauthorized when opened', async () => {
    routes['GET /api/userdetail'] = () =>
      response({ user: { fullName: 'Tester', role: 'Investor' } });
    const path = '/uploads/profile-assets/example.png';
    routes['POST /api/profile'] = body =>
      section(
        body.tab,
        body.tab === 'overview'
          ? overview
          : {
              companyInfo: [
                {
                  companyName: 'Original',
                  companyLogo: path + '?mediaToken=short.lived.url',
                },
              ],
            },
      );
    routes['POST /api/media/authorize'] = () =>
      response({ url: path + '?mediaToken=fresh' });
    const open = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
    await start('Investor');
    await press('Profile');
    await press('Investor Information');
    expect(contents()).not.toContain('mediaToken');
    expect(photoUris()).toContain(
      appConfig.mediaUrl + path + '?mediaToken=short.lived.url',
    );
    await press('Open Company logo');
    expect(open).toHaveBeenCalledWith(
      appConfig.mediaUrl + path + '?mediaToken=fresh',
    );
    await press('Edit profile');
    await press('Investor Information');
    await typeIn('Original', 'Revised');
    await press('Save section');
    expect(saves()[0].body.data).toMatchObject({
      companyInfo: [{ companyLogo: path, companyName: 'Revised' }],
    });
  });
});

test('unfollowing rechecks the active section and removes newly restricted fields', async () => {
  let following = true;
  routes['GET /api/post'] = () =>
    response({ posts: [{ ...post, user_id: 'alex', fullName: 'Alex' }] });
  routes['GET /api/userdetail'] = () =>
    response({ user: { fullName: 'Alex', role: 'Researcher' } });
  routes['GET /api/follow/isFollowing'] = () =>
    response({ isFollowing: following });
  routes['POST /api/follow'] = () => {
    following = false;
    return response({ status: 'success' });
  };
  routes['POST /api/profile'] = body =>
    response({
      status: 'success',
      isOwner: false,
      tab: body.tab,
      data:
        body.tab === 'overview'
          ? { fullName: 'Alex' }
          : following
          ? { areaOfInterest: 'Private subject' }
          : {},
    });
  await start();
  await press('View profile of Alex');
  await press('Professional Information');
  expect(contents()).toContain('Private subject');
  await press('Following');
  expect(contents()).not.toContain('Private subject');
  expect(button('Follow')).toBeDefined();
});

describe('Phase 2C connection feeds', () => {
  const makePost = (n: number, user_id: unknown = 'alex') => ({
    ...post,
    _id: 'entry-' + n,
    user_id,
    content: 'Entry #' + n + '!',
  });
  function twoFriends() {
    routes['GET /api/follow/friends'] = () =>
      response({
        friends: [{ _id: 'edge', user_id: 'alex' }, { user_id: 'blair' }],
      });
  }
  test('both friends appear in Profile even if only one has any visible posts', async () => {
    routes['GET /api/follow/friends'] = () =>
      response({
        friends: [
          { user_id: 'alex', fullName: 'Alex', role: 'Researcher' },
          { user_id: 'blair', fullName: 'Blair', role: 'Socializer' },
        ],
      });
    routes['GET /api/user/stats'] = () => response({ counts: { friends: 2 } });
    routes['GET /api/post'] = () =>
      response({ posts: [makePost(1), makePost(2, 'other')] });
    await start();
    await press('Friends');
    expect(contents().match(/Entry #\d+!/g)).toEqual(['Entry #1!']);
    await press('Profile');
    await press('◌Friends2');
    expect(button('View profile of Alex')).toBeDefined();
    expect(button('View profile of Blair')).toBeDefined();
  });
  test('Load more cannot undo a reaction made on a buffered post in another screen', async () => {
    twoFriends();
    routes['GET /api/post'] = (_, path) =>
      response({
        posts: path.includes('limit=50')
          ? Array.from({ length: 11 }, (_value, i) => makePost(i))
          : [makePost(10, 'me')],
      });
    routes['POST /api/post/salute'] = () => response({ status: 'success' });
    await start();
    await press('Friends');
    await press('Profile');
    await press('◌Posts1');
    await press('♡ Salute 0');
    await press('Go back');
    await press('Go back');
    await press('Load more');
    expect(contents()).toContain('Entry #10!');
    expect(button('♡ Salute 1').props.accessibilityState.selected).toBe(true);
  });
  test('finds the first eligible posts past page one and saves overflow without replaying the feed', async () => {
    twoFriends();
    const items = Array.from({ length: 12 }, (_, n) =>
      makePost(n + 51, { _id: 'alex' }),
    );
    routes['GET /api/post'] = (_, path) => {
      if (path.includes('limit=10'))
        return response({ posts: [makePost(0, 'stranger')] });
      if (path.includes('page=1'))
        return response({
          posts: Array.from({ length: 50 }, (_value, i) => makePost(i, 'edge')),
          pagination: { page: 1, hasNextPage: true },
        });
      return response({
        posts: [...items, items[0]],
        pagination: { page: 2, hasNextPage: false },
      });
    };
    await start();
    expect(contents()).toContain('Entry #0!');
    await press('Friends');
    expect(contents()).not.toContain('Entry #0!');
    expect(contents().match(/Entry #/g)).toHaveLength(10);
    expect(contents()).toContain('Entry #51!');
    expect(contents()).toContain('Entry #60!');
    expect(contents()).not.toContain('Entry #61!');
    await press('Load more');
    expect(contents().match(/Entry #/g)).toHaveLength(12);
    expect(contents()).toContain('Entry #62!');
    expect(contents()).not.toContain('Load more');
    expect(requests('GET', '/api/post?')).toHaveLength(3);
  });
  test('zero matches never substitutes Global content, including when no connections exist', async () => {
    twoFriends();
    routes['GET /api/post'] = () =>
      response({ posts: [makePost(1, 'stranger')] });
    routes['GET /api/follow/following'] = () => response({ followings: [] });
    await start();
    await press('Friends');
    expect(contents()).toContain('No friends posts');
    expect(contents()).not.toContain('Entry #');
    expect(contents()).not.toContain('Load more');
    await press('Following');
    expect(contents()).toContain('No following posts');
    expect(requests('GET', '/api/post?')).toHaveLength(2);
  });
  test('distinguishes the followed user and the follower, removing duplicates and unrelated rows', async () => {
    routes['GET /api/follow/following'] = () =>
      response({
        followings: [
          { target_user_id: { _id: 'alex' } },
          { target_user_id: 'alex' },
          { _id: 'edge' },
        ],
      });
    routes['GET /api/follow/followers'] = () =>
      response({ followers: [{ _id: 'edge', user_id: 'blair' }] });
    routes['GET /api/post'] = () =>
      response({
        posts: [makePost(1), makePost(2, 'blair'), makePost(3, 'edge')],
      });
    await start();
    await press('Following');
    expect(contents().match(/Entry #\d+!/g)).toEqual(['Entry #1!']);
    await press('Followers');
    expect(contents().match(/Entry #\d+!/g)).toEqual(['Entry #2!']);
    expect(requests('GET', '/api/post?').map(c => c.path)).toEqual([
      expect.stringContaining('limit=10'),
      expect.stringContaining('user_id=alex'),
      expect.stringContaining('user_id=blair'),
    ]);
  });
  test('stopping a long scan when switching tabs keeps newer results intact', async () => {
    twoFriends();
    const late = delayed();
    routes['GET /api/post'] = (_, path) =>
      path.includes('limit=50')
        ? late.promise
        : response({ posts: [makePost(0, 'other')] });
    await start();
    await press('Friends');
    await press('Global');
    await act(async () =>
      late.resolve(
        response({ posts: [makePost(1)], pagination: { hasNextPage: true } }),
      ),
    );
    expect(contents().match(/Entry #\d+!/g)).toEqual(['Entry #0!']);
    expect(requests('GET', '/api/post?')).toHaveLength(3);
  });
  test('retries failed append without losing the first page or its overflow', async () => {
    twoFriends();
    let fail = true;
    routes['GET /api/post'] = (_, path) =>
      path.includes('page=1')
        ? response({
            posts: Array.from({ length: 11 }, (_value, i) => makePost(i)),
            pagination: { hasNextPage: true },
          })
        : fail
        ? response({}, 503)
        : response({
            posts: [makePost(11)],
            pagination: { hasNextPage: false },
          });
    await start();
    await press('Friends');
    await press('Load more');
    expect(contents().match(/Entry #/g)).toHaveLength(10);
    fail = false;
    await press('Retry posts');
    expect(contents().match(/Entry #/g)).toHaveLength(12);
    expect(contents()).toContain('Entry #10!');
    expect(requests('GET', '/api/follow/friends')).toHaveLength(1);
  });
});

describe('Phase 2C post reactions', () => {
  const endpoint = 'POST /api/post/salute';
  function showPosts(actions: unknown[]) {
    routes['GET /api/post'] = () =>
      response({
        posts: [
          { ...post, actions, numSalute: 100, numHate: 77, isHated: true },
        ],
      });
  }
  async function refresh() {
    await act(async () => {
      tree.root.findByType(RouteScroll).props.refreshControl.props.onRefresh();
    });
  }
  test('the web actions decide counts, switching removes my previous reaction, and tapping again undoes it', async () => {
    showPosts([
      { user_id: { _id: 'me' }, action: 'salute' },
      { user_id: 'b', action: 'salute' },
      { user_id: 'c', action: 'hate' },
      { user_id: 'd', action: 'saved' },
    ]);
    routes[endpoint] = () => response({ status: 'success' });
    await start();
    expect(button('♡ Salute 2').props.accessibilityState.selected).toBe(true);
    expect(button('☹ Hate 1').props.accessibilityState.selected).toBe(false);
    await press('☹ Hate 1');
    expect(button('♡ Salute 1').props.accessibilityState.selected).toBe(false);
    expect(button('☹ Hate 2').props.accessibilityState.selected).toBe(true);
    await press('☹ Hate 2');
    expect(button('☹ Hate 1').props.accessibilityState.selected).toBe(false);
    await press('♡ Salute 1');
    expect(button('♡ Salute 2').props.accessibilityState.selected).toBe(true);
    expect(requests('POST', '/api/post/salute').map(c => c.body)).toEqual(
      ['hate', 'hate', 'salute'].map(action => ({
        user_id: 'me',
        post_id: 'first',
        action,
      })),
    );
    showPosts([]);
    await refresh();
    expect(button('♡ Salute 0').props.accessibilityState.selected).toBe(false);
    expect(button('☹ Hate 0').props.accessibilityState.selected).toBe(false);
  });
  test('a rapid second tap sends only once and an unsuccessful mutation preserves the confirmed counts', async () => {
    const pending = delayed();
    showPosts([]);
    routes[endpoint] = () => pending.promise;
    await start();
    await act(async () => {
      const tap = button('♡ Salute 0').props.onPress;
      tap();
      tap();
    });
    expect(button('☹ Hate 0').props.disabled).toBe(true);
    expect(requests('POST', '/api/post/salute')).toHaveLength(1);
    await act(async () => pending.resolve(response({ status: 'error' })));
    expect(button('♡ Salute 0').props.accessibilityState.selected).toBe(false);
    expect(Alert.alert).toHaveBeenCalledWith(
      'Action failed',
      expect.any(String),
    );
    routes[endpoint] = () => response({}, 503);
    await press('☹ Hate 0');
    expect(button('☹ Hate 0').props.accessibilityState.selected).toBe(false);
    expect(button('♡ Salute 0').props.disabled).toBeFalsy();
  });
  test('a late refresh cannot undo a newer confirmed reaction', async () => {
    showPosts([]);
    routes[endpoint] = () => response({ status: 'success' });
    await start();
    const old = delayed();
    routes['GET /api/post'] = () => old.promise;
    await refresh();
    await press('♡ Salute 0');
    await act(async () =>
      old.resolve(response({ posts: [{ ...post, actions: [] }] })),
    );
    expect(button('♡ Salute 1').props.accessibilityState.selected).toBe(true);
  });
  test('confirmed changes to the same post in Profile are visible on return to Home', async () => {
    showPosts([]);
    routes[endpoint] = () => response({ status: 'success' });
    await start();
    await press('Profile');
    await press('◌Posts1');
    await press('☹ Hate 0');
    await press('Go back');
    await press('Go back');
    expect(button('☹ Hate 1').props.accessibilityState.selected).toBe(true);
  });
});

describe('Phase 2C compliments and replies', () => {
  const get = 'GET /api/post/compliments';
  const send = 'POST /api/post/compliment';
  const line = (n: number) => ({
    _id: 'c' + n,
    user_id: 'writer' + n,
    fullName: 'Writer ' + n,
    role: 'Researcher',
    reply: 'Message #' + n + '!',
    complimented_at: '2026-11-18T12:00:00Z',
  });
  const emptyThread = () =>
    response({ compliments: [], pagination: { total: 0, hasNextPage: false } });
  beforeEach(() => {
    routes['GET /api/post'] = () =>
      response({ posts: [{ ...post, numCompliments: 0 }] });
    routes[get] = emptyThread;
  });
  test('loads a 25-item thread in chronological order, keeping replies and author links with their parent', async () => {
    let sent = false;
    routes[get] = (_, path) => {
      const page = path.includes('page=2') ? 2 : 1;
      const items = Array.from({ length: 25 }, (_value, i) => line(i + 1)).map(
        item =>
          item._id === 'c2'
            ? {
                ...item,
                replies: [
                  {
                    ...line(80),
                    parent_compliment_id: 'c2',
                    reply: 'Already a reply',
                  },
                  ...(sent
                    ? [
                        {
                          ...line(81),
                          parent_compliment_id: 'c2',
                          reply: 'My response',
                        },
                      ]
                    : []),
                ],
              }
            : item,
      );
      return response({
        compliments: page === 1 ? items.slice(5) : items.slice(0, 5),
        pagination: { page, total: 25, hasNextPage: page === 1 },
      });
    };
    routes[send] = () => {
      sent = true;
      return response({ status: 'success' });
    };
    await start();
    expect(requests('GET', '/api/post/compliments')).toHaveLength(0);
    await press('◌ Compliment 0');
    expect(contents()).toContain('Compliments (25)');
    expect(contents()).not.toContain('Message #5!');
    expect(contents().match(/Message #/g)).toHaveLength(20);
    await press('Load older compliments');
    expect(contents().match(/Message #\d+!/g)).toEqual(
      Array.from({ length: 25 }, (_value, i) => line(i + 1).reply),
    );
    expect(contents()).toContain('Already a reply');
    expect(button('View profile of Writer 80').props.disabled).toBeFalsy();
    expect(
      tree.root
        .findAllByType(Pressable)
        .filter(n => n.props.accessibilityLabel?.startsWith('Reply to ')),
    ).toHaveLength(25);
    await typeIn('Write a compliment...', 'Keep this draft');
    await press('Reply to Writer 2');
    await typeIn('Write a reply...', '  My response  ');
    await press('Send reply');
    expect(requests('POST', '/api/post/compliment').map(c => c.body)).toEqual([
      {
        post_id: 'first',
        user_id: 'me',
        reply: 'My response',
        parent_compliment_id: 'c2',
      },
    ]);
    expect(contents()).toContain('My response');
    expect(contents()).toContain('◌ Compliment 25');
    expect(contents()).not.toContain('Load older compliments');
    expect(field('Write a compliment...').props.value).toBe('Keep this draft');
    expect(requests('GET', '/api/post/compliments').map(c => c.path)).toEqual(
      [1, 2, 1, 2].map(
        page =>
          '/api/post/compliments?post_id=first&page=' + page + '&limit=20',
      ),
    );
    await press('View profile of Writer 80');
    expect(contents()).toContain('Profile information');
    expect(
      requests('GET', '/api/userdetail').some(c => c.path.includes('writer80')),
    ).toBe(true);
  });
  test('validates drafts, keeps failed sends editable, and uses the returned author and total after success', async () => {
    routes[send] = () => response({}, 503);
    await start();
    await press('◌ Compliment 0');
    expect(contents()).toContain('Be the first to add a compliment.');
    for (const invalidText of ['   ', 'x'.repeat(1001)]) {
      await typeIn('Write a compliment...', invalidText);
      expect(button('Post compliment').props.disabled).toBe(true);
    }
    await typeIn('Write a compliment...', '  New thought  ');
    await press('Post compliment');
    expect(field('Write a compliment...').props.value).toBe('  New thought  ');
    expect(contents()).toContain('◌ Compliment 0');
    routes[send] = () => response({ status: 'success' });
    routes[get] = () =>
      response({
        compliments: [line(1), { ...line(2), reply: 'New thought' }],
        pagination: { total: 2, hasNextPage: false },
      });
    await press('Post compliment');
    expect(requests('POST', '/api/post/compliment').map(c => c.body)).toEqual(
      Array(2).fill({ user_id: 'me', post_id: 'first', reply: 'New thought' }),
    );
    expect(field('Write a compliment...').props.value).toBe('');
    expect(contents()).toContain('Writer 2');
    expect(contents()).toContain('New thought');
    expect(contents()).toContain('◌ Compliment 2');
  });
  test('after a confirmed send, Retry reloads the discussion without posting twice', async () => {
    const pending = delayed();
    routes[send] = () => pending.promise;
    await start();
    await press('◌ Compliment 0');
    await typeIn('Write a compliment...', 'Message #1!');
    routes[get] = () => response({}, 503);
    await act(async () => {
      const submit = button('Post compliment').props.onPress;
      submit();
      submit();
    });
    await act(async () => pending.resolve(response({ status: 'success' })));
    expect(contents()).toContain('Compliment sent.');
    expect(contents()).toContain('◌ Compliment 1');
    routes[get] = () =>
      response({
        compliments: [line(1)],
        pagination: { total: 1, hasNextPage: false },
      });
    await press('Retry compliments');
    expect(contents()).toContain('Message #1!');
    expect(field('Write a compliment...').props.value).toBe('');
    expect(requests('POST', '/api/post/compliment')).toHaveLength(1);
  });
  test('closing and reopening a pending send does not allow a duplicate or restore the sent draft', async () => {
    const pending = delayed();
    routes[send] = () => pending.promise;
    await start();
    await press('◌ Compliment 0');
    await typeIn('Write a compliment...', 'Message #1!');
    await press('Post compliment');
    await press('◌ Compliment 0');
    await press('◌ Compliment 0');
    expect(button('Post compliment').props.disabled).toBe(true);
    routes[get] = () =>
      response({
        compliments: [line(1)],
        pagination: { total: 1, hasNextPage: false },
      });
    await act(async () => pending.resolve(response({ status: 'success' })));
    expect(contents()).toContain('Message #1!');
    expect(field('Write a compliment...').props.value).toBe('');
    expect(requests('POST', '/api/post/compliment')).toHaveLength(1);
  });
  test('older page retries preserve the newest rows and deduplicate shifting boundaries', async () => {
    routes[get] = (_, path) =>
      path.includes('page=1')
        ? response({
            compliments: [line(2)],
            pagination: { total: 2, hasNextPage: true },
          })
        : response({}, 503);
    await start();
    await press('◌ Compliment 0');
    await press('Load older compliments');
    expect(contents()).toContain('Message #2!');
    routes[get] = () =>
      response({
        compliments: [line(1), line(2)],
        pagination: { total: 2, hasNextPage: false },
      });
    await press('Retry compliments');
    expect(contents().match(/Message #\d+!/g)).toEqual([
      'Message #1!',
      'Message #2!',
    ]);
  });
});

describe('Phase 2D Spread and ownership', () => {
  const alex = {
    user_id: 'alex',
    fullName: 'Alex',
    user_role: 'Researcher',
    username: 'private-alex',
  };
  const blair = {
    user_id: 'blair',
    fullName: 'Blair',
    user_role: 'Investor',
    profilePicture: 'blair.jpg',
    username: 'private-blair',
  };
  const share = {
    ...post,
    ...blair,
    _id: 'copy',
    original_user: { original_user: { ...alex, post_id: 'original' } },
  };
  beforeEach(() => {
    routes['GET /api/post'] = () => response({ posts: [share] });
    routes['GET /api/userdetail'] = (_, path) =>
      response({
        user: path.includes('alex')
          ? { ...alex, profilePicture: 'alex.jpg' }
          : path.includes('blair')
          ? blair
          : overview,
      });
    routes['POST /api/profile'] = body =>
      body.user_id === 'me'
        ? section(body.tab, overview)
        : response({
            status: 'success',
            isOwner: false,
            tab: body.tab,
            data: body.user_id === 'alex' ? alex : blair,
          });
    routes['GET /api/follow/isFollowing'] = () =>
      response({ isFollowing: false });
  });
  test('author and sharer have separate pictures, roles, profile links and visitor options', async () => {
    await start();
    expect(contents()).toContain('Spread by Blair');
    expect(contents()).toContain('Original author');
    expect(contents()).toContain('R Researcher');
    expect(contents()).toContain('I Investor');
    expect(contents()).not.toContain('private-');
    for (const name of ['Alex', 'Blair']) {
      const uri = button('View profile of ' + name).findByType(Image).props
        .source.uri;
      expect(uri).toContain('/uploads/' + name.toLowerCase() + '.jpg');
      await press('View profile of ' + name);
      expect(contents()).toContain(name + "'s profile");
      await press('Go back');
    }
    await press('Post options');
    expect(contents()).toContain('Report');
    expect(contents()).not.toContain('Edit post');
    expect(contents()).not.toContain('Edit Visibility');
  });
  test('missing original photo never substitutes the sharer, even when hydration fails', async () => {
    routes['GET /api/userdetail'] = () => response({}, 503);
    await start();
    expect(button('View profile of Alex').findAllByType(Image)).toHaveLength(0);
    expect(
      button('View profile of Blair').findByType(Image).props.source.uri,
    ).toContain('blair.jpg');
  });
  test('mismatched profile details cannot replace the original author’s picture', async () => {
    routes['GET /api/userdetail'] = () => response({ user: blair });
    await start();
    expect(button('View profile of Alex').findAllByType(Image)).toHaveLength(0);
    expect(
      button('View profile of Blair').findByType(Image).props.source.uri,
    ).toContain('blair.jpg');
  });
  test('my Spread permits audience changes and removal, without source editing', async () => {
    routes['GET /api/post'] = () =>
      response({
        posts: [
          { ...share, user_id: 'me', fullName: 'Tester', visibility: 'Lock' },
        ],
      });
    await start();
    await press('Post options');
    expect(contents()).toContain('Edit Visibility (Lock)');
    expect(contents()).toContain('Delete');
    expect(contents()).not.toContain('Report');
    expect(contents()).not.toContain('Edit post');
    expect(requests('PATCH', '/api/post/update')).toHaveLength(0);
  });
  test('Spread runs once per tap sequence, and undo hides my copy but retains the source', async () => {
    const source = {
      ...post,
      ...alex,
      _id: 'original',
      numSpread: 0,
      isSpread: false,
    };
    let spread = false;
    routes['GET /api/post'] = () =>
      response({
        posts: [
          ...(spread
            ? [
                {
                  ...share,
                  user_id: 'me',
                  fullName: 'Tester',
                  numSpread: 1,
                  isSpread: true,
                },
              ]
            : []),
          { ...source, numSpread: Number(spread), isSpread: spread },
        ],
      });
    const wait = delayed();
    routes['POST /api/post/spread'] = () => wait.promise;
    await start();
    await act(async () => {
      const tap = button('↗ Spread').props.onPress;
      tap();
      tap();
    });
    expect(requests('POST', '/api/post/spread')).toHaveLength(1);
    expect(button('↗ Spread').props.disabled).toBe(true);
    spread = true;
    await act(async () =>
      wait.resolve(
        response({
          status: 'success',
          spread: true,
          numSpread: 1,
          insertedId: 'copy',
        }),
      ),
    );
    expect(contents()).toContain('Spread by Tester');
    expect(button('↗ Spread').props.accessibilityState.selected).toBe(true);
    routes['POST /api/post/spread'] = () => {
      spread = false;
      return response({ status: 'success', spread: false, numSpread: 0 });
    };
    await press('↗ Spread');
    expect(
      requests('POST', '/api/post/spread').map(x => x.body.post_id),
    ).toEqual(['original', 'copy']);
    expect(contents()).not.toContain('Spread by Tester');
    expect(button('View profile of Alex')).toBeDefined();
    expect(button('↗ Spread').props.accessibilityState.selected).toBe(false);
  });
  test('the original author cannot edit or delete another member’s Spread', async () => {
    routes['GET /api/post'] = () =>
      response({
        posts: [
          {
            ...share,
            original_user: {
              original_user: {
                user_id: 'me',
                post_id: 'original',
                fullName: 'Tester',
              },
            },
          },
        ],
      });
    await start();
    await press('Post options');
    expect(contents()).toContain('Report');
    expect(contents()).not.toContain('Edit post');
    expect(contents()).not.toContain('Delete');
  });
});

describe('Phase 2D original post editor and reports', () => {
  const original = {
    ...post,
    content: 'Original text',
    title: 'Initial title',
    visibility: 'Lock',
  };
  const update = 'PATCH /api/post/update';
  beforeEach(() => {
    routes['GET /api/post'] = () => response({ posts: [original] });
  });
  test('changed fields only, confirmed edits appear on the original and its Spread without changing media or privacy', async () => {
    const copy = {
      ...original,
      _id: 'copy',
      user_id: 'sharer',
      fullName: 'Blair',
      original_user: {
        original_user: { user_id: 'me', post_id: 'first', fullName: 'Tester' },
      },
    };
    routes['GET /api/post'] = () => response({ posts: [original, copy] });
    routes[update] = () => response({ status: 'success' });
    await start();
    await press('Post options');
    await press('Edit post');
    expect(button('Save changes').props.disabled).toBe(true);
    await typeIn('Post title', '  ');
    expect(button('Save changes').props.disabled).toBe(true);
    await typeIn('Post title', '  Updated title  ');
    await typeIn('Post content', 'Revised text');
    await press('Save changes');
    expect(requests('PATCH', '/api/post/update').map(c => c.body)).toEqual([
      { post_id: 'first', title: 'Updated title', content: 'Revised text' },
    ]);
    expect(contents().match(/Revised text/g)).toHaveLength(2);
    expect(contents().match(/Updated title/g)).toHaveLength(2);
    expect(contents()).not.toContain('Original text');
    expect(button('Open shared Thinkers photo')).toBeDefined();
    await press('Post options');
    expect(contents()).toContain('Edit Visibility (Lock)');
  });
  test.each([
    ['error', 'Request was not accepted.'],
    ['unknown', 'Your edits were not confirmed.'],
  ])(
    'an %s edit response preserves the draft and closing does not save',
    async (status, message) => {
      routes[update] = () => response({ status });
      await start();
      await press('Post options');
      await press('Edit post');
      await typeIn('Post content', 'Local draft');
      await press('Save changes');
      expect(requests('PATCH', '/api/post/update')[0].body).toEqual({
        post_id: 'first',
        content: 'Local draft',
      });
      expect(contents()).toContain(message);
      expect(field('Post content').props.value).toBe('Local draft');
      await press('Close editor');
      expect(contents()).toContain('Original text');
      expect(requests('PATCH', '/api/post/update')).toHaveLength(1);
    },
  );
  async function report() {
    routes['GET /api/post'] = () =>
      response({ posts: [{ ...original, user_id: 'other' }] });
    await start();
    await press('Post options');
    await press('Report');
  }
  test('selecting a reason and entering details precedes a single confirmed report', async () => {
    const wait = delayed();
    routes['POST /api/post/report'] = () => wait.promise;
    await report();
    expect(requests('POST', '/api/post/report')).toHaveLength(0);
    expect(button('Submit report').props.disabled).toBe(true);
    await press('False information');
    await typeIn('Report details', 'x'.repeat(1001));
    expect(button('Submit report').props.disabled).toBe(true);
    await typeIn('Report details', '  Incorrect date  ');
    await act(async () => {
      const tap = button('Submit report').props.onPress;
      tap();
      tap();
    });
    expect(requests('POST', '/api/post/report').map(c => c.body)).toEqual([
      {
        post_id: 'first',
        reason: 'False information',
        description: 'Incorrect date',
      },
    ]);
    await act(async () => wait.resolve(response({ status: 'success' })));
    expect(contents()).toContain('Your report was received');
    await press('Done');
    expect(contents()).not.toContain('Submit report');
  });
  test('duplicate report is explained without a success message', async () => {
    routes['POST /api/post/report'] = () =>
      response({ message: 'You have already reported this post.' }, 409);
    await report();
    await press('Spam');
    await press('Submit report');
    expect(contents()).toContain('already reported');
    expect(contents()).not.toContain('Your report was received');
    await press('Close report');
    expect(requests('POST', '/api/post/report')).toHaveLength(1);
  });
});

describe('Phase 2D people lists', () => {
  const route = 'GET /api/post/action-users';
  beforeEach(() => {
    routes['GET /api/post'] = () =>
      response({
        posts: [
          { ...post, numSpread: 2, numSaved: 2, numSalute: 2, numHate: 2 },
        ],
      });
  });
  test.each([
    ['Salutes', 'salute'],
    ['Hates', 'hate'],
    ['Spreads', 'spread'],
    ['Saves', 'saved'],
  ])(
    'opens %s separately from the action and paginates without duplicates',
    async (label, action) => {
      routes[route] = (_, path) => {
        const more = path.includes('page=1');
        const alex = {
          user_id: 'alex',
          fullName: 'Alex',
          username: 'alex-secret',
        };
        return response({
          status: 'success',
          users: more
            ? [alex]
            : [alex, { user_id: 'blair', fullName: 'Blair' }],
          pagination: { page: more ? 1 : 2, hasNextPage: more },
        });
      };
      await start();
      await press('View ' + label + ' (2)');
      expect(contents()).toContain('Alex');
      expect(contents()).not.toContain('alex-secret');
      await press('Load more people');
      expect(contents().match(/Alex/g)).toHaveLength(1);
      expect(contents()).toContain('Blair');
      expect(contents()).not.toContain('Load more people');
      expect(
        requests('GET', '/api/post/action-users').map(c => c.path),
      ).toEqual(
        [1, 2].map(
          n =>
            '/api/post/action-users?post_id=first&action=' +
            action +
            '&page=' +
            n +
            '&limit=20',
        ),
      );
      expect(requests('POST', '/api/post/')).toHaveLength(0);
      await press('Close ' + action + ' users');
      expect(contents()).not.toContain('People who');
    },
  );
  test('only the owner can view savers, while a visitor can still save, undo and open Salutes', async () => {
    routes['GET /api/post'] = () =>
      response({
        posts: [{ ...post, user_id: 'other', numSaved: 2, numSalute: 1 }],
      });
    routes['POST /api/post/save'] = () => response({ status: 'success' });
    routes[route] = () => response({ users: [] });
    await start();
    expect(
      tree.root
        .findAllByType(Pressable)
        .some(n => n.props.accessibilityLabel?.startsWith('View Saves')),
    ).toBe(false);
    await press('▱ Save 2');
    expect(button('▱ Save 3').props.accessibilityState.selected).toBe(true);
    await press('▱ Save 3');
    expect(button('▱ Save 2').props.accessibilityState.selected).toBe(false);
    await press('View Salutes (1)');
    expect(contents()).toContain('No people to show.');
    expect(requests('GET', '/api/post/action-users')).toHaveLength(1);
    expect(requests('GET', '/api/post/action-users')[0].path).toContain(
      'action=salute',
    );
  });
  test('revoked access clears earlier participants and prevents another page request', async () => {
    routes[route] = (_, path) =>
      path.includes('page=1')
        ? response({
            users: [{ user_id: 'alex', fullName: 'Alex' }],
            pagination: { hasNextPage: true },
          })
        : response({}, 403);
    await start();
    await press('View Saves (2)');
    expect(contents()).toContain('Alex');
    await press('Load more people');
    expect(contents()).not.toContain('Alex');
    expect(contents()).toContain('This section is private.');
    expect(contents()).not.toContain('Load more people');
  });
});

describe('Phase 2D name-based tags', () => {
  const tags = 'GET /api/post/tags';
  const send = 'POST /api/post/tag';
  const alex = {
    user_id: 'member-private-id',
    fullName: 'Alex',
    username: 'private-alex',
    role: 'Researcher',
    profileImage: 'alex.jpg',
  };
  beforeEach(() => {
    routes['GET /api/post'] = () =>
      response({ posts: [{ ...post, numTags: 0 }] });
    routes[tags] = () => response({ tags: [] });
    routes['GET /api/user/search'] = () => response({ users: [alex] });
  });
  async function findPerson() {
    await start();
    await press('Post options');
    expect(contents()).not.toContain('User ID');
    await press('Tag');
    jest.useFakeTimers();
    try {
      await typeIn('Search by name', 'Alex');
      await act(async () => {
        jest.advanceTimersByTime(305);
      });
    } finally {
      jest.useRealTimers();
    }
  }
  test('search by display name, explicit confirmation, visible tag count and no raw identifiers', async () => {
    const pending = delayed();
    routes[send] = () => pending.promise;
    await findPerson();
    expect(requests('GET', '/api/user/search')[0].path).toContain(
      'queryString=Alex',
    );
    expect(contents()).not.toContain('private-alex');
    expect(contents()).not.toContain('member-private-id');
    expect(button('Tag Alex').findByType(Image).props.source.uri).toContain(
      '/uploads/alex.jpg',
    );
    await press('Tag Alex');
    expect(requests('POST', '/api/post/tag')).toHaveLength(0);
    await act(async () => {
      const tap = button('Confirm tag').props.onPress;
      tap();
      tap();
    });
    await act(async () => pending.resolve(response({ status: 'success' })));
    expect(requests('POST', '/api/post/tag').map(c => c.body)).toEqual([
      {
        post_id: 'first',
        tagged_user_id: alex.user_id,
        tagged_by_user_id: 'me',
      },
    ]);
    expect(contents()).toContain('Tagged people (1)');
    expect(button('View profile of Alex')).toBeDefined();
    await press('Close tags');
    expect(button('View tags (1)')).toBeDefined();
  });
  test('an existing tag disables the same person in search', async () => {
    routes[tags] = () =>
      response({
        tags: [{ tagged_user: { _id: alex.user_id, fullName: 'Alex' } }],
      });
    await findPerson();
    expect(button('Tag Alex').props.disabled).toBe(true);
    expect(contents()).toContain('Already tagged');
    expect(requests('POST', '/api/post/tag')).toHaveLength(0);
  });
  test('rechecking after selection prevents a duplicate inserted from another screen', async () => {
    await findPerson();
    await press('Tag Alex');
    routes[tags] = () =>
      response({
        tags: [{ tagged_user: { _id: alex.user_id, fullName: 'Alex' } }],
      });
    await press('Confirm tag');
    expect(contents()).toContain('already tagged');
    expect(requests('POST', '/api/post/tag')).toHaveLength(0);
  });
  test('a member who disables tags leaves the total unchanged', async () => {
    routes[send] = () =>
      response({ message: 'Tagging is not permitted by this user.' }, 403);
    await findPerson();
    await press('Tag Alex');
    await press('Confirm tag');
    expect(contents()).toContain('Tagging is not permitted by this user.');
    expect(contents()).toContain('Tagged people (0)');
    expect(contents()).not.toContain('was tagged.');
  });
  test('only the signed-in recipient can mark their own tag read from the post', async () => {
    routes[tags] = () =>
      response({
        tags: [
          { tagged_user: { _id: 'me', fullName: 'Tester' } },
          { tagged_user: { _id: 'alex', fullName: 'Alex' } },
        ],
      });
    routes['GET /api/post/tags/user'] = () =>
      response({
        received: [
          { _id: 'other-tag', post: { _id: 'another' }, isRead: false },
          {
            _id: 'receipt',
            post: { _id: 'first' },
            tagged_by: { _id: 'blair', fullName: 'Blair' },
            isRead: false,
          },
        ],
      });
    routes['PATCH /api/post/tag/read'] = () => response({ status: 'success' });
    await start();
    await press('View tags (0)');
    expect(contents()).toContain('Unread');
    expect(contents()).toContain('You were tagged by Blair');
    expect(requests('GET', '/api/post/tags/user')[0].path).toContain(
      'user_id=me',
    );
    await press('Mark as read');
    expect(requests('PATCH', '/api/post/tag/read').map(c => c.body)).toEqual([
      { tag_id: 'receipt', userId: 'me' },
    ]);
    await press('Close tags');
    await press('View tags (2)');
    expect(contents()).not.toContain('Unread');
  });
});

const composerTitle = 'Give your content a clear title';
const composerBody = 'Spread your ideas with the Thinkers community';
const draftKey = '@thinkersocial/drafts/me';
const limits = {
  uploads: { fileBytes: 104857600, videoBytes: 2147483648 },
  uploadFormats: {
    jpg: ['image/jpeg'],
    mp4: ['video/mp4'],
    mp3: ['audio/mpeg'],
    pdf: ['application/pdf'],
    xlsx: ['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'],
  },
};
async function compose() {
  await start();
  await press('+Create');
}
function chooseSample(name: string, type: string, size = 1024) {
  jest.mocked(pick).mockResolvedValueOnce([
    {
      uri: 'content://provider/' + name,
      name,
      type,
      size,
      nativeType: type,
      isVirtual: false,
      error: null,
      convertibleToMimeTypes: null,
      hasRequestedType: true,
    },
  ]);
}
async function alertChoice(label: string) {
  const buttons = jest.mocked(Alert.alert).mock.calls.at(-1)?.[2];
  const option = buttons?.find(b => b.text === label);
  if (!option?.onPress) throw new Error('No option ' + label);
  await act(async () => {
    option.onPress?.();
  });
}

describe('Phase 3A publishing and account drafts', () => {
  beforeEach(() => {
    routes['POST /api/post'] = () => response({ status: 'success' });
  });
  test.each([
    [
      'Friends/Followers',
      'Friends/Followers',
      'Publish to friends and followers',
    ],
    ['Only me', 'Lock', 'Publish privately'],
  ])(
    'passes the %s audience with the correct post type',
    async (label, visibility, publish) => {
      await compose();
      await press(label);
      await typeIn(composerTitle, 'Title only');
      await press(publish);
      expect(requests('POST', '/api/post').map(c => c.body)).toEqual([
        {
          user_id: 'me',
          title: 'Title only',
          content: '',
          type: 'Post',
          visibility,
        },
      ]);
      expect(contents()).toContain('Published · ' + label);
    },
  );
  test('blog requirements match the word boundaries on the server', async () => {
    expect(wordCount('  a   b\nc  ')).toBe(3);
    const blog = { ...empty, title: 'Field notes', type: 'Blog' as const };
    for (const count of [499, 500, 5000, 5001]) {
      const content = 'word '.repeat(count);
      expect(!!publicationError({ ...blog, content })).toBe(
        count < 500 || count > 5000,
      );
    }
    expect(publicationError({ ...empty, title: 'x'.repeat(151) })).toContain(
      '150',
    );
    expect(
      publicationError({ ...empty, content: 'x'.repeat(100001) }),
    ).toContain('100,000');
    await compose();
    await press('Blog');
    await press('Only me');
    await typeIn(composerTitle, 'Field notes');
    await typeIn(composerBody, 'word '.repeat(499));
    expect(button('Publish privately').props.disabled).toBe(true);
    await typeIn(composerBody, 'word '.repeat(500));
    await press('Publish privately');
    expect(requests('POST', '/api/post')[0].body).toMatchObject({
      title: 'Field notes',
      type: 'Blog',
      visibility: 'Lock',
    });
  });
  test('rejected publication keeps the draft, prevents duplicate submissions and supports retry', async () => {
    const pending = delayed();
    routes['POST /api/post'] = () => pending.promise;
    await compose();
    await typeIn(composerBody, 'Try this once');
    await act(async () => {
      const tap = button('Publish publicly').props.onPress;
      tap();
      tap();
    });
    expect(requests('POST', '/api/post')).toHaveLength(1);
    await act(async () =>
      pending.resolve(response({ status: 'error', message: 'Rejected.' }, 400)),
    );
    expect(field(composerBody).props.value).toBe('Try this once');
    expect(contents()).toContain('Rejected.');
    routes['POST /api/post'] = () => response({ status: 'success' });
    await press('Retry publish');
    expect(field(composerBody).props.value).toBe('');
    expect(requests('POST', '/api/post')).toHaveLength(2);
  });
  test('migrates a build 10 draft, updates in place and publishes the saved audience after reopening', async () => {
    let saved = JSON.stringify([
      { type: 'Text', title: 'Older', content: 'Original' },
    ]);
    jest.mocked(AsyncStorage.setItem).mockImplementation(async (key, value) => {
      if (key === draftKey) saved = value;
    });
    await start();
    jest
      .mocked(AsyncStorage.getItem)
      .mockImplementation(async key => (key === draftKey ? saved : null));
    await press('+Create');
    await press('Drafts (1)');
    await press('Open draft Older');
    expect(field(composerBody).props.value).toBe('Original');
    await typeIn(composerBody, 'Revised');
    await press('Only me');
    await press('Update draft');
    expect(JSON.parse(saved)).toHaveLength(1);
    await press('Go back');
    await press('+Create');
    await press('Drafts (1)');
    await press('Open draft Older');
    expect(field(composerBody).props.value).toBe('Revised');
    await press('Publish privately');
    expect(requests('POST', '/api/post')[0].body).toMatchObject({
      title: 'Older',
      content: 'Revised',
      visibility: 'Lock',
    });
    expect(JSON.parse(saved)).toEqual([]);
    expect(contents()).toContain('Drafts (0)');
  });
  test('deleting is confirmed and affects only the selected account and draft', async () => {
    const records = ['One', 'Two'].map(title => ({ ...empty, title }));
    await start();
    jest
      .mocked(AsyncStorage.getItem)
      .mockImplementation(async key =>
        key === draftKey ? JSON.stringify(records) : null,
      );
    jest.mocked(AsyncStorage.setItem).mockResolvedValue(undefined);
    await press('+Create');
    await press('Drafts (2)');
    await press('Delete draft One');
    expect(AsyncStorage.setItem).not.toHaveBeenCalledWith(
      draftKey,
      expect.anything(),
    );
    await alertChoice('Delete draft');
    expect(contents()).not.toContain('One');
    expect(contents()).toContain('Two');
    const writes = jest
      .mocked(AsyncStorage.setItem)
      .mock.calls.filter(c => c[0] === draftKey);
    expect(JSON.parse(writes[0][1])).toMatchObject([{ title: 'Two' }]);
    expect(await readDrafts('other-account')).toEqual([]);
  });
  test('failed draft loading blocks overwrites and a failed save leaves the editor intact', async () => {
    await start();
    jest.mocked(AsyncStorage.getItem).mockResolvedValueOnce('{');
    await press('+Create');
    await typeIn(composerBody, 'Unsaved local work');
    expect(button('Save draft').props.disabled).toBe(true);
    jest.mocked(AsyncStorage.getItem).mockResolvedValueOnce(null);
    await press('Retry drafts');
    jest
      .mocked(AsyncStorage.setItem)
      .mockRejectedValueOnce(new Error('storage full'));
    await press('Save draft');
    expect(contents()).toContain('Draft could not be saved');
    expect(field(composerBody).props.value).toBe('Unsaved local work');
  });
});

class UploadRequest {
  static all: UploadRequest[] = [];
  headers: Record<string, string> = {};
  path = '';
  method = '';
  responseText = '';
  status = 0;
  upload = { onprogress: (_value: { loaded: number; total: number }) => {} };
  abort = jest.fn();
  onload = () => {};
  onerror = () => {};
  body?: FormData;
  open(method: string, url: string) {
    this.method = method;
    this.path = url;
  }
  setRequestHeader(key: string, value: string) {
    this.headers[key] = value;
  }
  send(body: FormData) {
    this.body = body;
    UploadRequest.all.push(this);
  }
  respond(status: number, result: unknown) {
    this.status = status;
    this.responseText = JSON.stringify(result);
    this.onload();
  }
}
describe('Phase 3A attachment uploads', () => {
  const NativeXHR = globalThis.XMLHttpRequest;
  const formRuntime = globalThis as typeof globalThis & {
    FormData: typeof FormData;
  };
  const initialForm = formRuntime.FormData;
  beforeEach(() => {
    formRuntime.FormData = jest.requireActual(
      'react-native/Libraries/Network/FormData',
    ).default;
    globalThis.XMLHttpRequest =
      UploadRequest as unknown as typeof XMLHttpRequest;
    UploadRequest.all = [];
    routes['GET /api/config/public'] = () => response(limits);
    jest.mocked(AsyncStorage.setItem).mockResolvedValue(undefined);
  });
  afterEach(() => {
    globalThis.XMLHttpRequest = NativeXHR;
    formRuntime.FormData = initialForm;
  });
  async function attach(kind: string, name: string, mime: string) {
    chooseSample(name, mime);
    await compose();
    await press(kind);
    await press('Choose ' + kind.toLowerCase());
    expect(contents()).toContain(name);
    expect(button('Publish publicly').props.disabled).toBe(true);
    await typeIn(composerTitle, 'A work in progress');
    await press('Friends/Followers');
  }
  test.each([
    ['Image', 'image.jpg', 'image/jpeg', 'picture'],
    ['Video', 'movie.mp4', 'video/mp4', 'video'],
    ['Audio', 'music.mp3', 'audio/mpeg', 'audio'],
    ['Document', 'guide.pdf', 'application/pdf', 'document'],
  ])(
    'streams %s with its native URI, title, audience, content type and progress',
    async (kind, name, mime, expected) => {
      await attach(kind, name, mime);
      await press('Publish to friends and followers');
      const [xhr] = UploadRequest.all;
      expect(xhr.path).toBe(appConfig.apiBaseUrl + '/api/post');
      expect(xhr.method).toBe('POST');
      expect(xhr.headers.Authorization).toBe('Bearer ' + owner.token);
      expect(xhr.headers['Content-Type']).toBeUndefined();
      const body = xhr.body as unknown as {
        getParts(): Array<{
          fieldName: string;
          string?: string;
          headers: Record<string, string>;
        }>;
      };
      const parts = Object.fromEntries(
        body.getParts().map(part => [part.fieldName, part.string ?? part]),
      );
      expect(
        (parts.media as { headers: Record<string, string> }).headers[
          'content-type'
        ],
      ).toBe(mime);
      expect(parts).toMatchObject({
        type: 'Post',
        user_id: 'me',
        title: 'A work in progress',
        visibility: 'Friends/Followers',
        contentType: expected,
        media: { name, uri: 'content://provider/' + name, type: mime },
      });
      await act(async () => xhr.upload.onprogress({ loaded: 1, total: 4 }));
      expect(contents()).toContain('Uploading 25%');
      await act(async () => xhr.respond(201, { status: 'success' }));
      expect(contents()).toContain('Published · Friends/Followers');
      expect(field(composerTitle).props.value).toBe('');
    },
  );
  test('cancel stops transmission, ignores late responses and needs a deliberate retry', async () => {
    await attach('Image', 'image.jpg', 'image/jpeg');
    await press('Publish to friends and followers');
    const first = UploadRequest.all[0];
    await press('Cancel upload');
    expect(first.abort).toHaveBeenCalledTimes(1);
    expect(contents()).toContain('Upload cancelled');
    await act(async () => first.respond(200, { status: 'success' }));
    expect(field(composerTitle).props.value).toBe('A work in progress');
    expect(UploadRequest.all).toHaveLength(1);
    await press('Retry upload');
    expect(UploadRequest.all).toHaveLength(2);
    await act(async () =>
      UploadRequest.all[1].respond(413, { message: 'Video too large.' }),
    );
    expect(contents()).toContain('Video too large.');
    expect(contents()).toContain('image.jpg');
    expect(contents()).not.toContain('Published ·');
  });
  test('retrieves saved file and visibility after navigation and removes only the successfully published draft', async () => {
    await attach('Audio', 'song.mp3', 'audio/mpeg');
    await press('Save draft');
    const saved = jest
      .mocked(AsyncStorage.setItem)
      .mock.calls.find(c => c[0] === draftKey)![1];
    expect(saved).not.toContain(owner.token);
    await press('Go back');
    jest.mocked(AsyncStorage.getItem).mockResolvedValueOnce(saved);
    await press('+Create');
    await press('Drafts (1)');
    await press('Open draft A work in progress');
    expect(contents()).toContain('song.mp3');
    await press('Publish to friends and followers');
    await act(async () => UploadRequest.all[0].onerror());
    expect(contents()).toContain('Drafts (1)');
    await press('Retry upload');
    await act(async () =>
      UploadRequest.all[1].respond(200, { status: 'success' }),
    );
    expect(contents()).toContain('Drafts (0)');
    expect(AsyncStorage.setItem).toHaveBeenCalledWith(draftKey, '[]');
  });
  test('separate video and file limits reject oversized, unknown or mismatched files', () => {
    const sample = {
      name: 'movie.mp4',
      type: 'video/mp4',
      size: limits.uploads.videoBytes,
      uri: 'content://movie',
    };
    expect(validateAttachment(sample, 'Video', limits).size).toEqual(
      2147483648,
    );
    expect(() =>
      validateAttachment({ ...sample, size: sample.size + 1 }, 'Video', limits),
    ).toThrow('2 GiB');
    const photo = {
      ...sample,
      name: 'photo.jpg',
      type: 'image/jpeg',
      size: 104857600,
    };
    expect(validateAttachment(photo, 'Image', limits).size).toBe(104857600);
    expect(() =>
      validateAttachment({ ...photo, size: 104857601 }, 'Image', limits),
    ).toThrow('100 MiB');
    expect(() =>
      validateAttachment({ ...photo, type: 'video/mp4' }, 'Image', limits),
    ).toThrow();
    expect(() =>
      validateAttachment({ ...photo, size: null }, 'Image', limits),
    ).toThrow();
    expect(() =>
      validateAttachment(
        { ...photo, uri: 'https://example.com/file.jpg' },
        'Image',
        limits,
      ),
    ).toThrow();
    expect(() =>
      validateAttachment({ ...photo, name: 'unsafe.exe' }, 'Image', limits),
    ).toThrow();
    expect(() => validateAttachment(photo, 'Audio', limits)).toThrow();
  });
  test('policy load failure blocks the picker until the settings are available', async () => {
    routes['GET /api/config/public'] = () => response({}, 503);
    await compose();
    await press('Video');
    expect(button('Choose video').props.disabled).toBe(true);
    routes['GET /api/config/public'] = () => response(limits);
    await press('Retry upload settings');
    expect(button('Choose video').props.disabled).toBe(false);
  });
  test('a rejected upload expires only the initiating active session', async () => {
    const expired = jest.fn();
    const stop = onSessionExpired(owner.token, expired);
    try {
      const upload = uploadPost(
        owner.token,
        {
          title: 'Clip',
          user_id: 'me',
          type: 'Post',
          content: '',
          visibility: 'Lock',
        },
        {
          kind: 'Video',
          uri: 'content://sample',
          type: 'video/mp4',
          name: 'sample.mp4',
          size: 42,
        },
        new AbortController().signal,
        jest.fn(),
      );
      UploadRequest.all[0].respond(401, { message: 'Session expired' });
      await expect(upload).rejects.toMatchObject({ status: 401 });
      expect(expired).toHaveBeenCalledTimes(1);
    } finally {
      stop();
    }
  });
});

describe('Phase 3A protected attachments and links', () => {
  const authPath = '/api/media/authorize';
  const authRoute = 'POST ' + authPath;
  function mediaPost(
    filename: string,
    hint = 'picture',
    originalname?: string,
  ) {
    return {
      ...post,
      content: 'Post body',
      title: 'A title',
      contentType: hint,
      metadata: { media: { filename, originalname } },
    };
  }
  function showFile(filename: string, hint?: string, originalname?: string) {
    routes['GET /api/post'] = () =>
      response({ posts: [mediaPost(filename, hint, originalname)] });
  }
  function mainPicture() {
    return tree.root
      .findAllByType(Image)
      .find(n => n.props.accessibilityLabel === 'Shared Thinkers photo')!;
  }
  async function tapLink(label: string) {
    const link = tree.root.findAll(
      node =>
        node.props.accessibilityRole === 'link' &&
        node.props.accessibilityLabel === label,
    )[0];
    expect(link).toBeDefined();
    await act(async () => {
      link.props.onPress();
    });
  }
  test('a collapsed link opens its full target and stays tappable in the title, body and compliment', async () => {
    const open = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
    const link = 'https://example.org/long/article?document=25';
    routes['GET /api/post'] = () =>
      response({
        posts: [
          {
            ...post,
            title: 'Read www.example.org/notes',
            content: 'a'.repeat(265) + ' ' + link + '.',
          },
        ],
      });
    routes['GET /api/post/compliments'] = () =>
      response({
        compliments: [
          {
            _id: 'entry',
            user_id: 'alex',
            reply: 'Go to https://example.org/answer.',
          },
        ],
      });
    await start();
    expect(contents()).toContain('Read More');
    await tapLink(link);
    await tapLink('www.example.org/notes');
    await press('Read More');
    await tapLink(link);
    await press('◌ Compliment 0');
    await tapLink('https://example.org/answer');
    expect(open.mock.calls.map(c => c[0])).toEqual([
      link,
      'https://www.example.org/notes',
      link,
      'https://example.org/answer',
    ]);
  });
  test('message links are actionable without including adjacent punctuation', async () => {
    const open = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
    routes['GET /api/user/messages'] = () =>
      response({
        messages: [
          {
            sender: 'a',
            receiver: 'me',
            text: 'Look (https://example.org/page).',
          },
        ],
      });
    await openChat();
    await tapLink('https://example.org/page');
    expect(open).toHaveBeenCalledWith('https://example.org/page');
  });
  test.each([
    ['brief.pdf', 'Report.pdf'],
    ['data.xlsx', 'Budget.xlsx'],
  ])(
    'a mislabelled %s opens with fresh authorization instead of rendering an image',
    async (filename, name) => {
      const open = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
      showFile(filename + '?mediaToken=old', 'picture', name);
      routes[authRoute] = () =>
        response({ url: '/uploads/' + filename + '?mediaToken=new' });
      await start();
      expect(contents()).toContain('A title');
      expect(contents()).toContain('Post body');
      expect(mainPicture()).toBeUndefined();
      expect(contents()).not.toContain('mediaToken');
      await press('Open ' + name);
      expect(requests('POST', authPath)[0].body).toEqual({
        path: '/uploads/' + filename,
      });
      expect(open).toHaveBeenCalledWith(
        appConfig.mediaUrl + '/uploads/' + filename + '?mediaToken=new',
      );
    },
  );
  test('an expired photo refreshes in the open zoom viewer with one shared renewal request', async () => {
    showFile('photo.jpg?mediaToken=old');
    routes[authRoute] = () =>
      response({ url: '/uploads/photo.jpg?mediaToken=next' });
    await start();
    await press('Open shared Thinkers photo');
    await press('＋');
    const full = tree.root
      .findAllByType(Image)
      .find(n => n.props.accessibilityLabel === 'Enlarged photo')!;
    await act(async () => {
      full.props.onError();
      mainPicture().props.onError();
    });
    expect(requests('POST', authPath)).toHaveLength(1);
    expect(
      photoUris().filter(
        src =>
          src === appConfig.mediaUrl + '/uploads/photo.jpg?mediaToken=next',
      ),
    ).toHaveLength(2);
    expect(contents()).toContain('150%');
    await press('Close image viewer');
  });
  test('revoked access removes the failed URL and allows an explicit retry without a loop', async () => {
    showFile('photo.jpg?mediaToken=old');
    routes[authRoute] = () => response({}, 404);
    await start();
    await act(async () => mainPicture().props.onError());
    expect(contents()).toContain('no longer available');
    expect(mainPicture()).toBeUndefined();
    routes[authRoute] = () =>
      response({ url: '/uploads/photo.jpg?mediaToken=second' });
    await press('Retry media');
    expect(mainPicture().props.source.uri).toContain('?mediaToken=second');
    await act(async () => mainPicture().props.onError());
    expect(requests('POST', authPath)).toHaveLength(2);
    expect(contents()).toContain('Unable to display');
  });
  test.each([
    ['audio', 'sample.mp3'],
    ['video', 'clip.mp4'],
  ])(
    'renews a failed %s source and keeps playback controls',
    async (kind, filename) => {
      showFile(filename + '?mediaToken=old', kind);
      routes[authRoute] = () =>
        response({ url: '/uploads/' + filename + '?mediaToken=next' });
      await start();
      const player = () =>
        tree.root.findAll(n => !!n.props.controls && !!n.props.onProgress)[0];
      await act(async () => {
        player().props.onPlaybackStateChanged({ isPlaying: true });
        player().props.onProgress({ currentTime: 24 });
        player().props.onError();
      });
      expect(player().props.source.uri).toContain('mediaToken=next');
      expect(player().props.paused).toBe(false);
      expect(requests('POST', authPath)).toHaveLength(1);
    },
  );
  test('does not authorize remote or traversing URLs, or open a different path returned for a document', async () => {
    const open = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
    await expect(
      authorizeMedia('me', 'https://elsewhere.example/uploads/item.pdf'),
    ).rejects.toThrow();
    await expect(
      authorizeMedia('me', '/uploads/../item.pdf'),
    ).rejects.toThrow();
    expect(requests('POST', authPath)).toHaveLength(0);
    showFile('item.pdf', 'document', 'Paper.pdf');
    routes[authRoute] = () =>
      response({ url: '/uploads/other.pdf?mediaToken=token' });
    await start();
    await press('Open Paper.pdf');
    expect(open).not.toHaveBeenCalled();
    expect(contents()).toContain('Unable to load this attachment.');
  });
  test('open photos renew while zoomed, and denied access also removes the enlarged copy', async () => {
    jest.useFakeTimers();
    try {
      const signed = 'photo.jpg?mediaToken=a.eyJleHAiOjIwMDAwMDAwMDB9.c';
      const expiry = expiresAt(signed)!;
      expect(expiry).toBe(2000000000000);
      jest.setSystemTime(expiry - 120000);
      showFile(signed);
      routes[authRoute] = () => response({}, 403);
      await start();
      await press('Open shared Thinkers photo');
      await press('＋');
      expect(requests('POST', authPath)).toHaveLength(0);
      await act(async () => {
        jest.advanceTimersByTime(120001);
      });
      expect(requests('POST', authPath)).toHaveLength(1);
      expect(photoUris().some(uri => uri?.includes('photo.jpg'))).toBe(false);
      expect(contents()).toContain('no longer available');
      await press('Close image viewer');
    } finally {
      jest.useRealTimers();
    }
  });
  test('two requests share only a matching session and canonical path', async () => {
    const wait = delayed();
    routes[authRoute] = () => wait.promise;
    const first = authorizeMedia('user-a', 'photo.jpg?mediaToken=previous');
    const second = authorizeMedia('user-a', '/uploads/photo.jpg');
    const different = authorizeMedia('user-b', 'photo.jpg');
    expect(first).toBe(second);
    expect(first).not.toBe(different);
    expect(requests('POST', authPath)).toHaveLength(2);
    wait.resolve(response({ url: '/uploads/photo.jpg?mediaToken=renewed' }));
    await Promise.all([first, second, different]);
  });
  test('known expired links renew proactively without waiting for an image error', async () => {
    const token = 'a.eyJleHAiOjF9.c';
    expect(expiresAt('photo.jpg?mediaToken=' + token)).toBe(1000);
    showFile('photo.jpg?mediaToken=' + token);
    routes[authRoute] = () =>
      response({ url: '/uploads/photo.jpg?mediaToken=current' });
    await start();
    expect(requests('POST', authPath)).toHaveLength(1);
    expect(mainPicture().props.source.uri).toContain('mediaToken=current');
    expect(
      fileKind(
        { filename: 'legacy.jpg', mimetype: 'application/pdf' },
        'picture',
      ),
    ).toBe('document');
  });
});

describe('Phase 3B discovery', () => {
  async function menu(label: string) {
    await press('Open menu');
    await press(label);
  }
  const mixed = [
    {
      _id: 'long',
      content: 'At threshold',
      metadata: { media: { filename: 'movie.mp4' } },
      contentType: 'video',
      videoDuration: 117,
    },
    {
      _id: 'short',
      content: 'Short clip',
      metadata: { media: { filename: 'clip.mp4' } },
      contentType: 'video',
      videoDuration: 116.99,
    },
    {
      _id: 'zero',
      content: 'No duration',
      metadata: { media: { filename: 'zero.mp4' } },
      contentType: 'video',
      videoDuration: 0,
    },
    {
      _id: 'photo',
      content: 'A photograph',
      contentType: 'picture',
      metadata: { media: { filename: 'mountain.png' } },
    },
    {
      _id: 'sound',
      content: 'An audio file',
      contentType: 'audio',
      fullName: 'Noor',
      metadata: { media: { filename: 'talk.mp3' } },
    },
    {
      _id: 'blog',
      content: 'Read this blog',
      type: 'Blog',
      contentType: 'text',
    },
    {
      _id: 'article',
      content: 'Hidden article',
      type: 'Article',
      contentType: 'text',
    },
  ];
  test('only the chosen section loads, with the web video boundary and Articles disabled', async () => {
    await start();
    routes['GET /api/post'] = () => response({ posts: mixed });
    const check = (value: string, query: string) => {
      const pages = requests('GET', '/api/post?');
      expect(pages[pages.length - 1].path).toBe(
        '/api/post?user_id_actions=me&page=1&limit=10&' + query,
      );
      for (const row of mixed)
        expect(contents().includes(row.content)).toBe(
          row.content === value &&
            !['picture', 'audio', 'video'].includes(row.contentType),
        );
    };
    await menu('▶Thinkers Video');
    check('At threshold', 'contentType=video');
    expect(contents()).toContain('1:57');
    expect(contents()).not.toContain('1:56');
    await press('Smalls');
    check('Short clip', 'contentType=small');
    expect(contents()).toContain('1:56');
    expect(contents()).not.toContain('1:57');
    await menu('◉Photos / Audios');
    check('A photograph', 'contentType=picture');
    expect(photoUris()).toContain(appConfig.mediaUrl + '/uploads/mountain.png');
    expect(contents()).not.toContain('Noor');
    await press('Audios');
    check('An audio file', 'contentType=audio');
    expect(button('Play audio by Noor')).toBeDefined();
    expect(photoUris()).not.toContain(
      appConfig.mediaUrl + '/uploads/mountain.png',
    );
    await menu('▤Blogs / Articles');
    check('Read this blog', 'type=Blog');
    expect(button('Articles').props.disabled).toBe(true);
    expect(contents()).toContain('Coming soon');
    await press('Articles');
    expect(requests('GET', '/api/post?')).toHaveLength(6);
  });
  test('a delayed video response cannot replace the newer Smalls tab or its empty state', async () => {
    await start();
    const stale = delayed();
    routes['GET /api/post'] = (_, path) =>
      path.includes('contentType=video')
        ? stale.promise
        : response({ posts: [] });
    await menu('▶Thinkers Video');
    await press('Smalls');
    await act(async () => {
      stale.resolve(response({ posts: [mixed[0]] }));
    });
    expect(contents()).toContain('No smalls available');
    expect(contents()).not.toContain('At threshold');
  });
  describe('search controls', () => {
    beforeEach(() => {
      jest.useFakeTimers();
      routes['GET /api/user/search'] = () => response({ users: [] });
      routes['GET /api/post/search'] = () => response({ posts: [] });
    });
    afterEach(() => {
      jest.useRealTimers();
    });
    async function settle() {
      await act(async () => {
        jest.advanceTimersByTime(301);
      });
    }
    const paths = () => requests('GET', '/api/post/search?').map(c => c.path);
    const latest = () => paths()[paths().length - 1];
    test('researcher search debounces, continues to person 21 and restores the second page on Back', async () => {
      const users = Array.from({ length: 21 }, (_, i) => ({
        user_id: 'person' + i,
        fullName: 'Researcher #' + (i + 1) + '!',
        user_role: 'Researcher',
        profileImage: 'photo.jpg',
      }));
      routes['GET /api/user/search'] = (_, path) => {
        const first = path.includes('page=1');
        return response({
          users: first ? users.slice(0, 20) : users.slice(19),
          pagination: { hasNextPage: first },
        });
      };
      await start();
      await press('Search');
      await typeIn('Search people...', 'Researcher');
      await press('Researcher');
      await settle();
      expect(requests('GET', '/api/user/search').map(x => x.path)).toEqual([
        '/api/user/search?queryString=Researcher&selectedRole=Researcher&page=1&limit=20',
      ]);
      await press('Load more people');
      expect(contents().match(/Researcher #\d+!/g)).toHaveLength(21);
      await press('View profile of Researcher #21!');
      await press('Go back');
      await settle();
      expect(field('Researcher')).toBeDefined();
      expect(contents()).toContain('Researcher #21!');
      expect(contents()).not.toContain('Load more people');
      expect(paths()).toHaveLength(0);
    });
    test('a post-only literal phrase, role, area and research topic reach post search with independent pages', async () => {
      await start();
      await press('Search');
      await typeIn('Search people...', 'C++');
      await press('Investor');
      await settle();
      expect(contents()).toContain('No people found');
      routes['GET /api/post/search'] = (_, path) => {
        const first = path.includes('page=1');
        return response({
          posts: [
            {
              ...mixed[1],
              _id: first ? 'new' : 'old',
              content: first ? 'C++ example' : 'Earlier clip',
            },
          ],
          pagination: { hasNextPage: first },
        });
      };
      await press('Posts & media');
      await press('Smalls');
      await press('Area of interest');
      await press('Technology');
      await press('Area of research');
      await press('Artificial Intelligence (AI)');
      await settle();
      expect(contents()).toContain('C++ example');
      expect(latest()).toContain(
        'user_id_actions=me&selected=search&page=1&limit=10',
      );
      expect(latest()).toContain('queryString=C%5C%2B%5C%2B');
      expect(latest()).toContain(
        'selectedRole=Investor&selectedType=small&activeTab=small&selectedArea=technology&selectedResearch=ai',
      );
      await press('Load more posts');
      expect(contents()).toContain('Earlier clip');
      expect(latest()).toContain('page=2&limit=10');
      await press('Area of interest');
      await press('Health & Medicine');
      await settle();
      expect(latest()).toContain('page=1');
      expect(latest()).toContain('selectedArea=health%26medicine');
      expect(latest()).not.toContain('selectedResearch=');
      expect(contents()).not.toContain('Earlier clip');
      await press('Clear filters');
      await settle();
      expect(latest()).not.toMatch(/selected(Role|Area|Type|Research)=/);
      expect(field('C++')).toBeDefined();
      await press('People');
      await settle();
      expect(contents()).toContain('No people found');
      expect(contents()).not.toContain('C++ example');
    });
    test.each([
      ['Videos', 'selectedType=video&contentType=video'],
      ['Blogs', 'selectedType=blog'],
      ['Photos', 'selectedType=picture'],
      ['Audios', 'selectedType=audio'],
      ['Documents', 'selectedType=document&contentType=document'],
    ])(
      'post filter %s has its own empty state and ignores stale results',
      async (label, params) => {
        const old = delayed();
        routes['GET /api/post/search'] = (_, path) =>
          path.includes('selectedType=')
            ? response({ posts: [] })
            : old.promise;
        await start();
        await press('Search');
        await press('Posts & media');
        await settle();
        await press(label);
        await settle();
        await act(async () => {
          old.resolve(
            response({ posts: [{ _id: 'stale', content: 'Stale match' }] }),
          );
        });
        expect(latest()).toContain(params);
        expect(contents()).toContain('No matching posts or media');
        expect(contents()).not.toContain('Stale match');
        expect(contents()).not.toContain('No people found');
      },
    );
  });
});

describe('Phase 3B list boundaries and refresh', () => {
  async function pull() {
    await act(async () => {
      tree.root.findByType(RouteScroll).props.refreshControl.props.onRefresh();
    });
  }
  const messages = Array.from({ length: 51 }, (_, i) => ({
    _id: String(i + 1),
    sender: 'a',
    receiver: 'me',
    text: 'Line ' + (i + 1) + '!',
  }));
  const users = Array.from({ length: 21 }, (_, i) => ({
    user_id: 'user' + i,
    fullName: 'Person ' + (i + 1) + '!',
    user_role: 'Socializer',
  }));
  const list = Array.from({ length: 11 }, (_, i) => ({
    ...post,
    _id: 'id' + i,
    metadata: undefined,
    content: 'Record ' + (i + 1) + '!',
  }));
  test.each([
    ['Posts', '1', '/api/post?'],
    ['Saved', '0', '/api/post/saved?'],
  ])(
    'profile %s preserves the owner and pages to 11 unique posts, then replaces refreshed rows',
    async (label, count, url) => {
      await start();
      const route = 'GET ' + url.slice(0, -1);
      routes[route] = (_, path) => {
        const first = path.includes('page=1');
        return response({
          posts: first ? list.slice(0, 10) : list.slice(9),
          pagination: { page: first ? 1 : 2, total: 11, limit: 10 },
        });
      };
      await press('Profile');
      await press('◌' + label + count);
      await press('Load more posts');
      expect(contents().match(/Record \d+!/g)).toHaveLength(11);
      expect(contents()).not.toContain('Load more posts');
      const paths = requests('GET', url)
        .slice(-2)
        .map(call => call.path);
      paths.forEach((path, i) => {
        expect(path).toContain('user_id=me');
        expect(path).toContain('page=' + (i + 1) + '&limit=10');
      });
      routes[route] = () =>
        response({ posts: [{ ...list[0], content: 'Updated row' }] });
      await pull();
      expect(contents()).toContain('Updated row');
      expect(contents()).not.toContain('Record ');
    },
  );
  test('friends support continuation, deduplication and privacy revocation on refresh', async () => {
    routes['GET /api/follow/friends'] = (_, path) => {
      const first = path.includes('page=1');
      return response({
        friends: first ? users.slice(0, 20) : users.slice(19),
        pagination: { hasNextPage: first },
      });
    };
    await start();
    await press('Profile');
    await press('◌Friends0');
    await press('Load more people');
    expect(contents().match(/Person \d+!/g)).toHaveLength(21);
    expect(
      requests('GET', '/api/follow/friends?user_id=me&page=2&limit=20'),
    ).toHaveLength(1);
    routes['GET /api/follow/friends'] = () =>
      response({ profileLocked: 'Friends' });
    await pull();
    expect(contents()).not.toContain('Person ');
    expect(contents()).toContain('This section is private.');
  });
  test('received and sent tags use separate page flags and restart on direction change', async () => {
    routes['GET /api/post/tags/user'] = (_, path) => {
      const first = path.includes('page=1');
      return response({
        received: [
          {
            _id: first ? 'r' : 'r2',
            post: { content: first ? 'Latest tag' : 'Prior tag' },
          },
        ],
        sent: [{ _id: 's', post: { content: 'Outgoing tag' } }],
        pagination: {
          received: { hasNextPage: first },
          sent: { hasNextPage: false },
        },
      });
    };
    await start();
    await press('Profile');
    await press('◌Tags0');
    await press('Load more tags');
    expect(contents()).toContain('Prior tag');
    await press('Sent');
    expect(contents()).toContain('Outgoing tag');
    expect(contents()).not.toContain('Load more tags');
    expect(contents()).not.toContain('Prior tag');
    expect(
      requests('GET', '/api/post/tags/user?user_id=me&page=1&limit=20'),
    ).toHaveLength(2);
  });
  test('notification 21 survives a page error and retry without double-requesting or duplicating results', async () => {
    const data = users.map(user => ({
      _id: user.user_id,
      title: user.fullName,
    }));
    const pending = delayed();
    routes['GET /api/notifications'] = (_, path) =>
      path.includes('page=1')
        ? response({
            data: data.slice(0, 20),
            count: 20,
            pagination: { hasNextPage: true },
          })
        : pending.promise;
    await start();
    await press('Notifications');
    const more = button('Load more notifications').props.onPress;
    await act(async () => {
      more();
      more();
    });
    expect(
      requests('GET', '/api/notifications?user_id=me&page=2&limit=20'),
    ).toHaveLength(1);
    await act(async () => {
      pending.resolve(response({}, 503));
    });
    expect(contents()).toContain('Person 20!');
    expect(contents()).not.toContain('caught up');
    routes['GET /api/notifications'] = () =>
      response({
        data: data.slice(19),
        count: 2,
        pagination: { page: 2, hasNextPage: false },
      });
    await press('Retry notifications');
    expect(contents().match(/Person \d+!/g)).toHaveLength(21);
    expect(contents()).not.toContain('Load more notifications');
    expect(
      requests('GET', '/api/notifications?user_id=me&page=2&limit=20'),
    ).toHaveLength(2);
  });
  test('a refresh during a notification append invalidates the earlier request', async () => {
    const next = delayed();
    routes['GET /api/notifications'] = (_, path) =>
      path.includes('page=1')
        ? response({
            data: [{ _id: 'old', title: 'Old row' }],
            pagination: { hasNextPage: true },
          })
        : next.promise;
    await start();
    await press('Notifications');
    await press('Load more notifications');
    routes['GET /api/notifications'] = () =>
      response({ data: [{ _id: 'new', title: 'New row' }] });
    await pull();
    await act(async () => {
      next.resolve(response({ data: [{ _id: 'stale', title: 'Stale row' }] }));
    });
    expect(contents()).toContain('New row');
    expect(contents()).not.toMatch(/Old row|Stale row/);
  });
  test('Spread users load 21 unique people and refresh without triggering a Spread', async () => {
    routes['GET /api/post'] = () =>
      response({ posts: [{ ...post, numSpread: 21 }] });
    routes['GET /api/post/action-users'] = (_, path) => {
      const first = path.includes('page=1');
      return response({
        users: first ? users.slice(0, 20) : users.slice(19),
        pagination: { hasNextPage: first },
      });
    };
    await start();
    await press('View Spreads (21)');
    await press('Load more people');
    expect(contents().match(/Person \d+!/g)).toHaveLength(21);
    routes['GET /api/post/action-users'] = () => response({ users: [] });
    await press('Refresh people');
    expect(contents()).not.toContain('Person 21!');
    expect(contents()).toContain('No people to show.');
    expect(requests('POST', '/api/post/spread')).toHaveLength(0);
  });
  test('contact 21 is reachable and pull to refresh retains the selected recipient and draft', async () => {
    const all = users.map(person => ({ ...person, id: person.user_id }));
    routes['GET /api/user/message-contacts'] = (_, path) => {
      const first = path.includes('page=1');
      return response({
        contacts: first ? all.slice(0, 20) : all.slice(19),
        pagination: { hasNextPage: first },
      });
    };
    await openInbox();
    await press('Load more contacts');
    await press('Chat with Person 21!');
    await typeIn('Write a message', 'Only for 21');
    await pull();
    expect(draft().props.value).toBe('Only for 21');
    await press('All chats');
    const chatLabels = tree.root
      .findAllByType(Pressable)
      .map(node => node.props.accessibilityLabel)
      .filter(label => label?.startsWith('Chat with '));
    expect(chatLabels).toEqual(users.map(user => 'Chat with ' + user.fullName));
    await press('Chat with Person 21!');
    expect(draft().props.value).toBe('Only for 21');
    await press('➤');
    expect(sends()[0].body.receiver).toBe('user20');
  });
  test('message 51 is reachable in chronological order, without repeating the overlap, even after retry', async () => {
    routes['GET /api/user/messages'] = (_, path) =>
      path.includes('page=1')
        ? response({
            messages: messages.slice(1),
            pagination: { hasNextPage: true },
          })
        : response({}, 503);
    await openChat();
    await typeIn('Write a message', 'Keep this draft');
    await press('Load older messages');
    expect(contents()).toContain('Line 51!');
    expect(contents()).not.toContain('Line 1!');
    routes['GET /api/user/messages'] = () =>
      response({
        messages: messages.slice(0, 2),
        pagination: { page: 2, hasNextPage: false },
      });
    await press('Reload messages');
    expect(
      requests('GET', '/api/user/messages?user1=me&user2=a&page=2&limit=50'),
    ).toHaveLength(2);
    expect(contents().match(/Line \d+!/g)).toEqual(messages.map(m => m.text));
    expect(contents()).not.toContain('Load older messages');
    expect(draft().props.value).toBe('Keep this draft');
  });
  test('older history cannot appear in a different conversation after switching recipients', async () => {
    const wait = delayed();
    routes['GET /api/user/messages'] = (_, path) =>
      path.includes('user2=b')
        ? response({ messages: [{ text: 'Blair only' }] })
        : path.includes('page=1')
        ? response({
            messages: messages.slice(-1),
            pagination: { hasNextPage: true },
          })
        : wait.promise;
    await openChat();
    await press('Load older messages');
    await switchChat('Blair');
    await act(async () => {
      wait.resolve(response({ messages: messages.slice(0, 1) }));
    });
    expect(contents()).toContain('Blair only');
    expect(contents()).not.toContain('Line ');
  });
  test('losing permission to read older messages removes previously visible history', async () => {
    routes['GET /api/user/messages'] = (_, path) =>
      path.includes('page=1')
        ? response({
            messages: messages.slice(-1),
            pagination: { hasNextPage: true },
          })
        : response({}, 403);
    await openChat();
    await press('Load older messages');
    expect(contents()).not.toContain('Line 51!');
    expect(contents()).toContain('This conversation is private.');
  });
});

describe('Phase 3B post interactions', () => {
  test('refreshing compliments keeps the unsent draft and displays current replies', async () => {
    routes['GET /api/post'] = () => response({ posts: [post] });
    routes['GET /api/post/compliments'] = () => response({ compliments: [] });
    await start();
    await press('◌ Compliment 0');
    await typeIn('Write a compliment...', 'My draft');
    routes['GET /api/post/compliments'] = () =>
      response({
        compliments: [
          { _id: 'c', user_id: 'writer', reply: 'A new compliment' },
        ],
      });
    await press('Refresh compliments');
    expect(contents()).toContain('A new compliment');
    expect(field('Write a compliment...').props.value).toBe('My draft');
    expect(requests('POST', '/api/post/compliment')).toHaveLength(0);
  });
  test('the tag picker can read the next page and refresh already-tagged members before confirming', async () => {
    routes['GET /api/post'] = () => response({ posts: [post] });
    routes['GET /api/post/tags'] = () => response({ tags: [] });
    const user = { user_id: 'person', fullName: 'Sam' };
    routes['GET /api/user/search'] = (_, path) => {
      const first = path.includes('page=1');
      return response({
        users: first ? [{ user_id: 'samuel', fullName: 'Samuel' }] : [user],
        pagination: { hasNextPage: first },
      });
    };
    await start();
    await press('Post options');
    await press('Tag');
    jest.useFakeTimers();
    try {
      await typeIn('Search by name', 'Sam');
      await act(async () => {
        jest.advanceTimersByTime(301);
      });
      await press('Load more people');
      expect(button('Tag Sam').props.disabled).toBe(false);
      routes['GET /api/post/tags'] = () =>
        response({ tags: [{ tagged_user: user }] });
      await press('Refresh tags');
      await press('Load more people');
      expect(button('Tag Sam').props.disabled).toBe(true);
      expect(contents()).toContain('Already tagged');
      expect(requests('POST', '/api/post/tag')).toHaveLength(0);
    } finally {
      jest.useRealTimers();
    }
  });
});

describe('Phase 3B continuation by section', () => {
  test.each([
    ['▤Blogs / Articles', 'Blogs', 'type=Blog', 'text', 0],
    ['▶Thinkers Video', 'Videos', 'contentType=video', 'video', 117],
    ['▶Thinkers Video', 'Smalls', 'contentType=small', 'video', 15],
    ['◉Photos / Audios', 'Photos', 'contentType=picture', 'picture', 0],
    ['◉Photos / Audios', 'Audios', 'contentType=audio', 'audio', 0],
  ] as const)(
    '%s / %s keeps the filter on page two',
    async (menu, tab, filter, contentType, videoDuration) => {
      await start();
      routes['GET /api/post'] = (_, path) => {
        const first = path.includes('page=1');
        return response({
          posts: [
            {
              _id: first ? 'new' : 'older',
              content: first ? 'Latest entry' : 'Earlier entry',
              type: tab === 'Blogs' ? 'Blog' : 'Post',
              contentType,
              videoDuration,
              fullName: first ? 'Kai' : 'Rina',
              metadata:
                ['picture', 'audio', 'video'].includes(contentType)
                  ? {
                      media: {
                        filename:
                          (first ? 'latest' : 'earlier') +
                          (contentType === 'picture' ? '.jpg' : contentType === 'video' ? '.mp4' : '.mp3'),
                      },
                    }
                  : undefined,
            },
          ],
          pagination: { page: first ? 1 : 2, hasNextPage: first },
        });
      };
      await press('Open menu');
      await press(menu);
      await press(tab);
      await press('Load more posts');
      if (tab === 'Photos') {
        expect(photoUris()).toEqual(
          expect.arrayContaining(
            ['latest.jpg', 'earlier.jpg'].map(
              f => appConfig.mediaUrl + '/uploads/' + f,
            ),
          ),
        );
      } else if (tab === 'Audios') {
        expect(button('Play audio by Kai')).toBeDefined();
        expect(button('Play audio by Rina')).toBeDefined();
      } else if (tab === 'Videos' || tab === 'Smalls') {
        const tiles = tree.root.findAllByType(Pressable).filter(n =>
          n.props.accessibilityLabel === 'Open video full screen',
        );
        expect(tiles).toHaveLength(2);
        expect(tiles[0].props.accessibilityHint).toContain('Kai');
        expect(tiles[1].props.accessibilityHint).toContain('Rina');
      } else {
        expect(contents()).toContain('Earlier entry');
        expect(contents()).toContain('Latest entry');
      }
      if (tab !== 'Blogs')
        expect(contents()).not.toMatch(/Earlier entry|Latest entry/);
      expect(contents()).not.toContain('Load more posts');
      expect(
        requests('GET', '/api/post?user_id_actions=me&page=2&limit=10&' + filter),
      ).toHaveLength(1);
    },
  );
  test.each([
    ['Blogs', 'profileBlogs'],
    ['Photos', 'profilePhotos'],
    ['Audio', 'profileAudios'],
    ['Videos', 'profileVideos'],
  ])(
    'profile %s keeps its permissions scope when paging',
    async (label, scope) => {
      await start();
      routes['GET /api/post'] = (_, path) => {
        const first = path.includes('page=1');
        return response({
          posts: [
            {
              _id: first ? 'new' : 'old',
              content: first ? 'First row' : 'Last row',
            },
          ],
          pagination: { hasNextPage: first },
        });
      };
      await press('Profile');
      await press('◌' + label + '0');
      await press('Load more posts');
      const callsForOwner = requests(
        'GET',
        '/api/post?user_id_actions=me&page=2&limit=10&user_id=me',
      );
      expect(callsForOwner).toHaveLength(1);
      expect(callsForOwner[0].path).toContain('fromPage=' + scope);
      expect(contents()).toContain('Last row');
      expect(contents()).toContain('First row');
    },
  );
  test.each([
    ['Followings', 'following', 'target_user_id'],
    ['Followers', 'followers', 'user_id'],
  ])(
    '%s continue with member IDs and skip duplicate members',
    async (label, route, key) => {
      routes['GET /api/follow/' + route] = (_, path) => {
        const first = path.includes('page=1');
        const item = (name: string) => ({
          [key]: name,
          user_details: { fullName: name, role: 'Researcher' },
        });
        return response({
          [label.toLowerCase()]: first
            ? [item('Member one')]
            : [item('Member one'), item('Member two')],
          pagination: { hasNextPage: first },
        });
      };
      await start();
      await press('Profile');
      await press('◌' + label + '0');
      await press('Load more people');
      expect(contents().match(/Member one/g)).toHaveLength(1);
      expect(button('View profile of Member two')).toBeDefined();
      expect(
        requests('GET', '/api/follow/' + route + '?user_id=me&page=2&limit=20'),
      ).toHaveLength(1);
    },
  );
  test('sent tags can continue independently of received tags', async () => {
    routes['GET /api/post/tags/user'] = (_, path) => {
      const first = path.includes('page=1');
      return response({
        received: [],
        sent: [
          {
            _id: first ? 'new' : 'old',
            post: { content: first ? 'New sent tag' : 'Previous sent tag' },
          },
        ],
        pagination: {
          sent: { hasNextPage: first },
          received: { hasNextPage: false },
        },
      });
    };
    await start();
    await press('Profile');
    await press('◌Tags0');
    expect(contents()).not.toContain('Load more tags');
    await press('Sent');
    await press('Load more tags');
    expect(contents()).toContain('New sent tag');
    expect(contents()).toContain('Previous sent tag');
    expect(contents()).not.toContain('Load more tags');
  });
});

describe('Phase 4A sign-in and verified registration', () => {
  const otpSend = 'POST /api/email-otp/send';
  const otpVerify = 'POST /api/email-otp/verify';
  const sent = () => requests('POST', '/api/email-otp/send');
  const ok = () => response({ status: 'success' });
  async function atLogin() {
    jest.mocked(AsyncStorage.getItem).mockResolvedValueOnce(null);
    await start();
  }
  async function requiresTerms() {
    routes['POST /api/login'] = () =>
      response({
        status: 'success',
        user_id: 'me',
        user_role: 'Socializer',
        username: 'Tester',
        token: 'provisional',
        termsReacceptanceRequired: true,
      });
    await atLogin();
    await typeIn('Enter email or username', 'Tester');
    await typeIn('Enter password', 'example-only');
    await press('Login');
    expect(contents()).toContain('Updated terms');
    expect(Keychain.setGenericPassword).not.toHaveBeenCalled();
    expect(requests('GET', '/api/post')).toHaveLength(0);
  }
  beforeEach(() => {
    routes[otpSend] = ok;
    routes[otpVerify] = ok;
    routes['POST /api/register'] = ok;
    routes['POST /api/email-otp/password-mail'] = ok;
  });
  test('a required terms decision blocks the feed and a failed acceptance can be retried', async () => {
    await requiresTerms();
    routes['POST /api/accept-terms'] = () =>
      response({ message: 'Try again later' }, 503);
    await press('Accept and continue');
    expect(contents()).toContain('Try again later');
    expect(Keychain.setGenericPassword).not.toHaveBeenCalled();
    expect(requests('GET', '/api/post')).toHaveLength(0);
    routes['POST /api/accept-terms'] = ok;
    await press('Accept and continue');
    expect(Keychain.setGenericPassword).toHaveBeenCalledTimes(1);
    const saved = JSON.parse(
      jest.mocked(Keychain.setGenericPassword).mock.calls[0][1],
    );
    expect(saved).toEqual({
      userId: 'me',
      role: 'Socializer',
      username: 'Tester',
      token: 'provisional',
    });
    expect(contents()).toContain('Your Thinkers feed');
    const accept = jest
      .mocked(fetch)
      .mock.calls.find(([url]) => String(url).endsWith('/api/accept-terms'));
    expect(accept?.[1]?.headers).toMatchObject({
      Authorization: 'Bearer provisional',
    });
  });
  test('decline discards provisional login and clears the password without accepting', async () => {
    routes['POST /api/logout'] = ok;
    await requiresTerms();
    await press('Decline and sign out');
    expect(field('Enter password').props.value).toBe('');
    expect(requests('POST', '/api/logout')).toHaveLength(1);
    expect(requests('POST', '/api/accept-terms')).toHaveLength(0);
    expect(Keychain.setGenericPassword).not.toHaveBeenCalled();
    expect(AsyncStorage.setItem).not.toHaveBeenCalled();
  });
  test('an expired provisional session returns to login without a saved credential', async () => {
    await requiresTerms();
    routes['POST /api/accept-terms'] = () => response({}, 401);
    await press('Accept and continue');
    expect(contents()).toContain('Your session has expired.');
    expect(contents()).not.toContain('Updated terms');
    expect(Keychain.setGenericPassword).not.toHaveBeenCalled();
  });
  test('all three sign-in footer links open the deployed documents', async () => {
    const open = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
    await atLogin();
    for (const name of ['Terms & Conditions', 'Privacy', 'Help'])
      await press(name);
    expect(open.mock.calls.map(([uri]) => uri)).toEqual(
      ['termsAndConditions', 'privacyPolicy', 'userGuide'].map(
        page => 'https://thinkersocial.com/assets/' + page + '.html',
      ),
    );
    open.mockRejectedValueOnce(Error('browser unavailable'));
    await press('Help');
    expect(Alert.alert).toHaveBeenCalledWith(
      'Could not open Help',
      expect.any(String),
    );
  });
  async function fill(role: Role) {
    await atLogin();
    await press('Create a new account');
    await press(role);
    await typeIn('Your full name', 'Demo Person');
    await typeIn('Choose a username', 'demo_member');
    await typeIn('you@example.com', 'Demo@Example.test ');
    await typeIn('Phone number', '98765 43210');
    await typeIn('Enter password', 'TestOnly1234');
    await typeIn('Confirm password', 'TestOnly1234');
  }
  test.each(['Socializer', 'Researcher', 'Investor'] as Role[])(
    '%s registers only after confirming the correct OTP for its normalized details',
    async role => {
      await fill(role);
      if (role === 'Researcher') {
        await press('Area of interest');
        await press('Technology');
        await press('Area of research');
        await press('Machine Learning (ML)');
      }
      if (role === 'Investor') {
        await press('Investment range');
        await press('Below ₹10 Lakh');
      }
      await press('Send registration code');
      expect(sent()).toHaveLength(0);
      await press('I accept the Terms & Conditions');
      await press('Send registration code');
      expect(sent()[0].body).toEqual({
        type: 'new',
        otpType: 'registration',
        userQuery: 'demo@example.test',
        email: 'demo@example.test',
        username: 'demo_member',
        phone: '9876543210',
      });
      expect(requests('POST', '/api/register')).toHaveLength(0);
      routes[otpVerify] = () => response({ message: 'Invalid OTP' }, 400);
      await typeIn('Verification code', '123456');
      await press('Verify and register');
      expect(contents()).toContain('Invalid OTP');
      expect(requests('POST', '/api/register')).toHaveLength(0);
      routes[otpVerify] = ok;
      await typeIn('Verification code', '001234');
      await press('Verify and register');
      expect(requests('POST', '/api/email-otp/verify')[1].body).toEqual({
        userQuery: 'demo@example.test',
        otpType: 'registration',
        type: 'new',
        otp: '001234',
      });
      expect(requests('POST', '/api/register')[0].body).toMatchObject({
        fullName: 'Demo Person',
        role,
        username: 'demo_member',
        email: 'demo@example.test',
        terms: true,
        phone: '9876543210',
        countryCode: '+91',
        country: 'India',
        researchArea: role === 'Researcher' ? 'technology' : '',
        researchSubField: role === 'Researcher' ? 'ml' : '',
        investmentAmount: role === 'Investor' ? 'below-10lakh' : '',
      });
      expect(contents()).toContain('Account created.');
      expect(field('Enter password').props.value).toBe('');
      expect(field('Enter email or username').props.value).toBe('demo_member');
      expect(Keychain.setGenericPassword).not.toHaveBeenCalled();
    },
  );
  test('optional registration photo uses multipart after verification and keeps the selected member details', async () => {
    const runtime = globalThis as typeof globalThis & {
      FormData: typeof FormData;
    };
    const original = runtime.FormData;
    try {
      runtime.FormData = jest.requireActual(
        'react-native/Libraries/Network/FormData',
      ).default;
      await fill('Investor');
      jest.mocked(launchImageLibrary).mockResolvedValueOnce({
        assets: [
          {
            uri: 'file:///profile.jpg',
            fileName: 'profile.jpg',
            type: 'image/jpeg',
            fileSize: 5142,
          },
        ],
      });
      await press('Add a profile photo (optional)');
      await press('Open profile photo');
      expect(photoUris().filter(uri => uri === 'file:///profile.jpg')).toHaveLength(2);
      expect(requests('POST', '/api/media/authorize')).toHaveLength(0);
      await press('Close image viewer');
      expect(button('Remove photo')).toBeDefined();
      await press('I accept the Terms & Conditions');
      await press('Send registration code');
      await typeIn('Verification code', '000321');
      await press('Verify and register');
      const form = requests('POST', '/api/register')[0].body as unknown as {
        getParts(): Array<{
          fieldName: string;
          string?: string;
          uri?: string;
          type?: string;
        }>;
      };
      const parts = Object.fromEntries(
        form.getParts().map(p => [p.fieldName, p.string ?? p]),
      );
      expect(parts).toMatchObject({
        terms: 'true',
        fullName: 'Demo Person',
        role: 'Investor',
        profileImage: { type: 'image/jpeg', uri: 'file:///profile.jpg' },
      });
    } finally {
      runtime.FormData = original;
    }
  });
  test('a duplicate account from the registration service leaves the member able to correct the registration', async () => {
    await fill('Researcher');
    await press('I accept the Terms & Conditions');
    await press('Send registration code');
    routes['POST /api/register'] = () =>
      response({ message: 'Username already exists.' }, 409);
    await typeIn('Verification code', '001122');
    await press('Verify and register');
    expect(contents()).toContain('Username already exists.');
    await press('Edit registration');
    expect(field('Choose a username').props.value).toBe('demo_member');
    expect(Keychain.setGenericPassword).not.toHaveBeenCalled();
  });
  test('editing a registration requires a new code and preserves entered details', async () => {
    await fill('Socializer');
    await press('I accept the Terms & Conditions');
    await press('Send registration code');
    await press('Edit registration');
    expect(field('Your full name').props.value).toBe('Demo Person');
    await typeIn('you@example.com', 'other@example.test');
    await press('Send registration code');
    expect(sent()[1].body.userQuery).toBe('other@example.test');
    expect(requests('POST', '/api/register')).toHaveLength(0);
  });
  test('invalid fields and mismatched passwords cannot request registration codes', async () => {
    await fill('Researcher');
    await typeIn('Confirm password', 'Different1');
    await press('I accept the Terms & Conditions');
    await press('Send registration code');
    expect(contents()).toContain('Passwords do not match.');
    await typeIn('Choose a username', '!');
    await press('Send registration code');
    expect(contents()).toContain('for your username');
    expect(sent()).toHaveLength(0);
  });
  test('recovery handles expired codes, resend and leading zeros before requesting a temporary password exactly once', async () => {
    await atLogin();
    await press('Forgot password?');
    await typeIn('Email or username', ' Member ');
    await press('Send recovery code');
    expect(sent()[0].body).toEqual({
      userQuery: 'Member',
      type: 'old',
      otpType: 'forget_password',
    });
    const reset = () => requests('POST', '/api/email-otp/password-mail');
    const verify = 'Verify and reset password';
    await typeIn('Verification code', '12');
    await press(verify);
    expect(requests('POST', '/api/email-otp/verify')).toHaveLength(0);
    routes[otpVerify] = () => response({ message: 'OTP expired' }, 400);
    await typeIn('Verification code', '123456');
    await press(verify);
    expect(contents()).toContain('OTP expired');
    expect(reset()).toHaveLength(0);
    await press('Resend code');
    expect(sent()).toHaveLength(2);
    expect(field('Verification code').props.value).toBe('');
    routes[otpVerify] = ok;
    await typeIn('Verification code', '000789');
    const tap = button(verify).props.onPress;
    await act(async () => {
      tap();
      tap();
    });
    expect(reset().map(call => call.body)).toEqual([{ userQuery: 'Member' }]);
    expect(requests('POST', '/api/email-otp/verify')[1].body.otp).toBe(
      '000789',
    );
    expect(contents()).toContain('Check your email for a temporary password');
    expect(Keychain.setGenericPassword).not.toHaveBeenCalled();
  });
  test('failed temporary password delivery is never reported as a completed reset', async () => {
    routes['POST /api/email-otp/password-mail'] = () =>
      response({ status: 'error', message: 'Delivery failed' }, 500);
    await atLogin();
    await press('Forgot password?');
    await typeIn('Email or username', 'test@example.test');
    await press('Send recovery code');
    await typeIn('Verification code', '123456');
    await press('Verify and reset password');
    expect(contents()).toContain('Delivery failed');
    expect(button('Resend code')).toBeDefined();
    await press('Back to login');
    expect(field('Enter password').props.value).toBe('');
  });
});

describe('Phase 4A account controls, privacy and support', () => {
  const privacy = 'GET /api/settings/privacy/me';
  const write = 'POST /api/settings/privacy';
  const update = 'POST /api/update/';
  const changes = () => requests('POST', '/api/update/');
  const ok = () => response({ status: 'success' });
  const contact = {
    username: 'Tester',
    phone: '9876543210',
    email: 'tester@example.test',
    countryCode: '+91',
    fullName: 'Tester',
    user_id: 'me',
  };
  async function openSettings(role: Role = 'Socializer') {
    await start(role);
    await press('Open menu');
    await press('⚙Settings');
  }
  beforeEach(() => {
    routes[privacy] = () => response({ success: false, data: {} });
    routes['GET /api/userdetail'] = () => response({ user: contact });
    routes['POST /api/email-otp/send'] = ok;
    routes['POST /api/email-otp/verify'] = ok;
    routes[update] = ok;
  });
  test.each(['Socializer', 'Researcher', 'Investor'] as Role[])(
    '%s sees the web privacy sections, configured defaults and only permitted profile options',
    async role => {
      await openSettings(role);
      expect(contents()).toContain('Personal information privacy');
      expect(contents()).toContain('Professional information privacy');
      expect(contents().includes('Investor information privacy')).toBe(
        role === 'Investor',
      );
      expect(contents().includes('Entrepreneur / startup privacy')).toBe(
        role === 'Researcher',
      );
      expect(contents().includes('Product and process privacy')).toBe(
        role === 'Researcher',
      );
      expect(contents().includes('Researcher information privacy')).toBe(
        role !== 'Socializer',
      );
      await press('Profile privacy');
      expect(contents().includes('Blogs')).toBe(role !== 'Socializer');
      expect(contents()).not.toContain('User Id');
      expect(button('Username · Lock').props.accessibilityState.checked).toBe(
        true,
      );
      expect(button('Saved · Lock').props.accessibilityState.checked).toBe(
        true,
      );
      expect(button('Post · Public').props.accessibilityState.checked).toBe(
        true,
      );
      expect(button('Save privacy').props.disabled).toBe(true);
      expect(() => button('Request · Friends/Followers')).toThrow();
    },
  );
  test('only one section is written and a concurrent edit to a different rule is retained on reopen', async () => {
    let data = {
      profile: { Post: 'Public', Blogs: 'Lock', Message: 'Public' },
      personal: { Phone: 'Lock' },
    };
    routes[privacy] = () =>
      response({
        success: true,
        data: { userId: 'private-account-id', ...data },
      });
    routes[write] = body => {
      const saved = body.privacyData as unknown as {
        profile: typeof data.profile;
      };
      data = { ...data, profile: saved.profile };
      return response({ success: true });
    };
    await openSettings();
    await press('Profile privacy');
    await press('Post · Friends/Followers');
    data.profile.Message = 'Lock';
    await press('Save privacy');
    expect(contents()).toContain('Privacy settings saved.');
    const posted = requests('POST', '/api/settings/privacy')[0].body;
    expect(Object.keys(posted)).toEqual(['privacyData']);
    expect(Object.keys(posted.privacyData)).toEqual(['profile']);
    expect(posted.privacyData).toMatchObject({
      profile: { Post: 'Friends/Followers', Message: 'Lock', Blogs: 'Lock' },
    });
    expect(JSON.stringify(posted)).not.toContain('private-account-id');
    await press('Go back');
    await press('Open menu');
    await press('⚙Settings');
    await press('Profile privacy');
    expect(
      button('Post · Friends/Followers').props.accessibilityState.checked,
    ).toBe(true);
    expect(button('Message · Lock').props.accessibilityState.checked).toBe(
      true,
    );
  });
  test('same-rule conflict blocks overwriting an edit from another device', async () => {
    await openSettings();
    await press('Personal information privacy');
    await press('Phone · Lock');
    routes[privacy] = () =>
      response({
        success: true,
        data: { personal: { Phone: 'Friends/Followers' } },
      });
    await press('Save privacy');
    expect(contents()).toContain('changed on another device');
    await press('Close settings editor');
    await press('Personal information privacy');
    expect(
      button('Phone · Friends/Followers').props.accessibilityState.checked,
    ).toBe(true);
    expect(requests('POST', '/api/settings/privacy')).toHaveLength(0);
  });
  test('failed privacy save keeps the choice and works on retry', async () => {
    routes[write] = () =>
      response({ success: false, message: 'Save rejected' });
    await openSettings();
    await press('Personal information privacy');
    await press('Phone · Lock');
    await press('Save privacy');
    expect(contents()).toContain('Save rejected');
    expect(button('Phone · Lock').props.accessibilityState.checked).toBe(true);
    routes[write] = () => response({ success: true });
    await press('Save privacy');
    expect(contents()).toContain('Privacy settings saved.');
    expect(requests('POST', '/api/settings/privacy')).toHaveLength(2);
  });
  test('unrecognized privacy settings cannot silently replace saved data with defaults', async () => {
    routes[privacy] = () =>
      response({
        success: true,
        data: { personal: { Phone: 'unknown option' } },
      });
    await openSettings();
    expect(button('Retry privacy settings')).toBeDefined();
    expect(contents()).not.toContain('Personal information privacy');
    routes[privacy] = () =>
      response({ success: true, data: { personal: { Phone: 'Lock' } } });
    await press('Retry privacy settings');
    await press('Personal information privacy');
    expect(button('Phone · Lock').props.accessibilityState.checked).toBe(true);
  });
  test('a wrong current password leaves the session active and password retries do not enter storage', async () => {
    routes[update] = () =>
      response(
        { status: 'error', message: 'Current password is incorrect.' },
        401,
      );
    await openSettings();
    await press('Change password');
    await typeIn('Current password', 'prior password');
    await typeIn('New password', 'NextPassword321');
    await typeIn('Confirm new password', 'Wrong');
    await press('Save password');
    expect(changes()).toHaveLength(0);
    await typeIn('Confirm new password', 'NextPassword321');
    await press('Save password');
    expect(contents()).toContain('Current password is incorrect.');
    expect(Keychain.resetGenericPassword).not.toHaveBeenCalled();
    routes[update] = ok;
    await typeIn('Current password', 'old example');
    await press('Save password');
    expect(changes()[1].body).toEqual({
      type: 'password',
      currentPassword: 'old example',
      password: 'NextPassword321',
      confirmPassword: 'NextPassword321',
    });
    expect(contents()).toContain('Password updated.');
    expect(
      JSON.stringify(jest.mocked(Keychain.setGenericPassword).mock.calls),
    ).not.toContain('NextPassword321');
    expect(AsyncStorage.setItem).not.toHaveBeenCalled();
  });
  test('phone update requires a current password and normalizes the number', async () => {
    await openSettings();
    expect(contents()).toContain('tester@example.test');
    expect(contents()).toContain('+91 9876543210');
    await press('Change phone number');
    await typeIn('Phone number', '98765 12345');
    await press('Save phone number');
    expect(changes()).toHaveLength(0);
    await typeIn('Current password', 'current test');
    await press('Save phone number');
    expect(changes()[0].body).toEqual({
      type: 'phone',
      phone: '9876512345',
      countryCode: '+91',
      currentPassword: 'current test',
    });
    expect(contents()).toContain('Phone number updated.');
  });
  test('an expired signed-in session during an account edit clears the session', async () => {
    routes[update] = () => response({ message: 'Session expired' }, 401);
    await openSettings();
    await press('Change phone number');
    await typeIn('Current password', 'current test');
    await typeIn('Phone number', '9876543211');
    await press('Save phone number');
    expect(Keychain.resetGenericPassword).toHaveBeenCalled();
    expect(contents()).toContain('Your session has expired.');
  });
  test('email change requires independent verified codes for both addresses and keeps failures retryable', async () => {
    await openSettings();
    await press('Change email');
    await typeIn('New email', 'tester@example.test');
    await press('Send code to current email');
    expect(requests('POST', '/api/email-otp/send')).toHaveLength(0);
    await typeIn('New email', 'Other@Example.test ');
    await press('Send code to current email');
    await typeIn('Verification code', '123456');
    await press('Verify current email');
    expect(field('New email').props.editable).toBe(false);
    await press('Send code to new email');
    expect(requests('POST', '/api/email-otp/send').map(c => c.body)).toEqual([
      { type: 'old', otpType: 'email_change', userQuery: 'Tester' },
      {
        type: 'new',
        otpType: 'email_change_new',
        userQuery: 'other@example.test',
      },
    ]);
    routes['POST /api/email-otp/verify'] = () =>
      response({ status: 'error', message: 'Invalid OTP' }, 400);
    await typeIn('Verification code', '654321');
    await press('Verify and save email');
    expect(changes()).toHaveLength(0);
    routes['POST /api/email-otp/verify'] = ok;
    await typeIn('Verification code', '654322');
    await press('Verify and save email');
    expect(changes().map(c => c.body)).toEqual([
      { type: 'email', email: 'other@example.test' },
    ]);
    expect(contents()).toContain('Email address updated.');
  });
  test('support retains a failed draft, submits once per attempt and only clears on acknowledgement', async () => {
    routes['POST /api/feedback'] = () =>
      response({ message: 'Temporarily unavailable' }, 503);
    await start();
    await press('Open menu');
    await press('?Help');
    expect(button('Submit feedback').props.disabled).toBe(true);
    await typeIn('How can we help?', '  Sample issue  ');
    await press('Submit feedback');
    expect(contents()).toContain('Temporarily unavailable');
    expect(field('How can we help?').props.value).toBe('  Sample issue  ');
    routes['POST /api/feedback'] = ok;
    const retry = button('Retry feedback').props.onPress;
    await act(async () => {
      retry();
      retry();
    });
    expect(requests('POST', '/api/feedback').map(c => c.body)).toEqual([
      { message: 'Sample issue' },
      { message: 'Sample issue' },
    ]);
    expect(contents()).toContain('Your feedback was received.');
    expect(field('How can we help?').props.value).toBe('');
  });
  test('all signed-in support links route to public web pages', async () => {
    const open = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
    await start();
    await press('Open menu');
    await press('?Help');
    for (const name of [
      'User guide',
      'Terms & Conditions',
      'Privacy policy',
      'Platform rules',
      'Cookies',
      'About us',
    ])
      await press(name);
    expect(open.mock.calls.map(([url]) => url)).toEqual(
      [
        'userGuide',
        'termsAndConditions',
        'privacyPolicy',
        'platformRules',
        'cookiePolicy',
        'aboutUs',
      ].map(page => 'https://thinkersocial.com/assets/' + page + '.html'),
    );
  });
});

function online() {
  const handlers = new Map<string, Set<(...args: any[]) => void>>();
  function fire(event: string, ...args: any[]) {
    for (const handler of [...(handlers.get(event) || [])]) handler(...args);
  }
  const socket = {
    connected: true,
    connect: jest.fn(() => {
      socket.connected = true;
      fire('connect');
    }),
    disconnect: jest.fn(() => {
      socket.connected = false;
      fire('disconnect');
    }),
    on: (event: string, callback: (...args: any[]) => void) => {
      if (!handlers.has(event)) handlers.set(event, new Set());
      handlers.get(event)!.add(callback);
    },
    off: (event: string, callback: (...args: any[]) => void) =>
      handlers.get(event)?.delete(callback),
    emit: jest.fn((_event: string, ..._args: any[]) => {}),
  };
  jest
    .mocked(connectThinkerSocket)
    .mockReturnValueOnce(
      socket as unknown as ReturnType<typeof connectThinkerSocket>,
    );
  return { socket, fire };
}

describe('Phase 6D inbox previews and paging', () => {
  test('history order and loading earlier pages cannot replace the newest preview', async () => {
    routes['GET /api/user/messages'] = (_, path) =>
      path.includes('page=2')
        ? response({
            messages: [incoming('Page two', 'person0', '2025-12-11T08:00:00Z')],
          })
        : response({
            messages: [
              incoming('Latest confirmed'),
              incoming('Earlier text', 'person0', '2025-12-12T09:50:00Z'),
            ],
            pagination: { hasNextPage: true },
          });
    await openInbox();
    await press('Chat with Member 00');
    await press('Load older messages');
    await press('All chats');
    await visible('person0');
    await settle();
    expect(contents()).toContain('Latest confirmed');
    expect(contents()).not.toContain('Page two');
    expect(summaryRequests()).toHaveLength(0);
  });
  const t = '2025-12-12T10:00:00Z';
  const people = Array.from({ length: 25 }, (_, i) => ({
    id: 'person' + i,
    fullName: 'Member ' + String(i).padStart(2, '0'),
    role: 'Researcher',
    hasHistory: true,
    lastMessageAt: new Date(Date.parse(t) - i * 60000).toISOString(),
  }));
  const summaryRequests = () =>
    requests('GET', '/api/user/messages?').filter(c =>
      c.path.endsWith('limit=1'),
    );
  const pages = () => requests('GET', '/api/user/message-contacts');
  const rows = () => tree.root.findByType(WindowRows);
  const visible = async (...ids: string[]) => {
    await act(async () => rows().props.onVisibleKeys(ids));
  };
  const settle = async () => {
    await act(async () => {
      jest.advanceTimersByTime(210);
    });
  };
  const incoming = (text: string, sender = 'person0', timestamp = t) => ({
    sender,
    receiver: 'me',
    timestamp,
    text,
    isRead: false,
  });
  beforeEach(() => {
    jest.useFakeTimers();
    routes['GET /api/user/message-contacts'] = () =>
      response({
        contacts: people.slice(0, 6),
        pagination: { hasNextPage: false },
      });
    routes['GET /api/user/messages/unread-counts'] = () =>
      response({ status: 'success', unreadCounts: { person0: 2 } });
    routes['GET /api/user/messages'] = (_, path) => {
      const peer = new URL('https://local' + path).searchParams.get('user2')!;
      return response({ messages: [incoming('From ' + peer, peer)] });
    };
  });
  afterEach(() => {
    jest.useRealTimers();
  });
  test('preview a single latest message per visible peer without receipts or requests for offscreen rows', async () => {
    await openInbox();
    await visible('person0', 'person1');
    expect(summaryRequests()).toHaveLength(0);
    await settle();
    expect(summaryRequests().map(call => call.path)).toEqual([
      '/api/user/messages?user1=me&user2=person0&page=1&limit=1',
      '/api/user/messages?user1=me&user2=person1&page=1&limit=1',
    ]);
    expect(contents()).toContain('From person0');
    expect(contents()).toContain('From person1');
    expect(contents()).not.toContain('From person2');
    expect(requests('PATCH', '/api/user/messages/read')).toHaveLength(0);
    await visible('person1', 'person2');
    await settle();
    expect(summaryRequests()).toHaveLength(3);
    expect(contents()).not.toContain('From person0');
    expect(contents()).toContain('From person2');
  });
  test('scroll position, not the mounted buffer, selects rows for previews and paging', async () => {
    routes['GET /api/user/message-contacts'] = (_, path) =>
      response({
        contacts: path.includes('page=1')
          ? people.slice(0, 20)
          : people.slice(19),
        pagination: { hasNextPage: path.includes('page=1') },
      });
    await openInbox();
    const scroll = () => tree.root.findByType(ScrollView);
    await act(async () => {
      scroll().props.onLayout({ nativeEvent: { layout: { height: 190 } } });
      rows()
        .findAllByType(View)[0]
        .props.onLayout({ nativeEvent: { layout: { y: 0 } } });
    });
    await settle();
    expect(summaryRequests()).toHaveLength(2);
    expect(pages()).toHaveLength(1);
    await act(async () =>
      scroll().props.onScroll({ nativeEvent: { contentOffset: { y: 1770 } } }),
    );
    await settle();
    expect(pages().map(c => c.path)).toEqual([
      '/api/user/message-contacts?page=1&limit=20',
      '/api/user/message-contacts?page=2&limit=20',
    ]);
    expect(rows().props.rows).toHaveLength(25);
    expect(rows().props.rows[24].fullName).toBe('Member 24');
    expect(requests('PATCH', '/api/user/messages/read')).toHaveLength(0);
  });
  test('a preview requires matching participants and cannot read a different conversation', async () => {
    routes['GET /api/user/messages'] = () =>
      response({ messages: [incoming('Other chat', 'person1')] });
    await openInbox();
    await visible('person0');
    await settle();
    expect(contents()).not.toContain('Other chat');
    expect(button('Chat with Member 00')).toBeDefined();
  });
  test('a new message supersedes a stalled preview and older history, even on a delayed response', async () => {
    const { fire } = online();
    const wait = delayed();
    routes['GET /api/user/messages'] = () => wait.promise;
    await openInbox();
    await visible('person0');
    await settle();
    const fresh = incoming(
      'Latest **arrival**',
      'person0',
      '2025-12-12T10:04:00Z',
    );
    await act(async () => fire('newMessage', { ...fresh, _id: 'new' }));
    await act(async () =>
      wait.resolve(response({ messages: [incoming('Old history')] })),
    );
    await act(async () =>
      fire('newMessage', { ...incoming('Delayed echo'), _id: 'older' }),
    );
    await settle();
    expect(contents()).toContain('Latest arrival');
    expect(contents()).not.toContain('Old history');
    expect(contents()).not.toContain('Delayed echo');
    expect(summaryRequests()).toHaveLength(1);
    expect(requests('PATCH', '/api/user/messages/read')).toHaveLength(0);
  });
  test('preview requests are bounded, cancelled on opening a chat, and never mixed into history', async () => {
    const wait = delayed();
    routes['GET /api/user/messages'] = (_, path) =>
      path.endsWith('limit=1')
        ? wait.promise
        : response({ messages: [incoming('Open conversation')] });
    await openInbox();
    await visible(...people.slice(0, 6).map(c => c.id));
    await settle();
    expect(summaryRequests()).toHaveLength(2);
    await press('Chat with Member 00');
    await act(async () =>
      wait.resolve(response({ messages: [incoming('Cancelled')] })),
    );
    expect(summaryRequests()).toHaveLength(2);
    expect(contents()).toContain('Open conversation');
    expect(contents()).not.toContain('Cancelled');
  });
  test('a fresh metadata timestamp invalidates the cached line and a failed preview leaves a usable conversation', async () => {
    await openInbox();
    await visible('person0');
    await settle();
    expect(contents()).toContain('From person0');
    const newer = '2025-12-12T11:00:00Z';
    routes['GET /api/user/message-contacts'] = () =>
      response({ contacts: [{ ...people[0], lastMessageAt: newer }] });
    routes['GET /api/user/messages'] = () => response({}, 403);
    await act(async () =>
      tree.root.findByType(RouteScroll).props.refreshControl.props.onRefresh(),
    );
    await settle();
    expect(summaryRequests()).toHaveLength(2);
    expect(contents()).not.toContain('From person0');
    expect(button('Chat with Member 00')).toBeDefined();
    routes['GET /api/user/messages'] = () =>
      response({ messages: [incoming('Restored', 'person0', newer)] });
    await act(async () =>
      tree.root.findByType(RouteScroll).props.refreshControl.props.onRefresh(),
    );
    await settle();
    expect(contents()).toContain('Restored');
  });
  test('no lookup for a person with no previous conversation or a name excluded by search', async () => {
    routes['GET /api/user/message-contacts'] = () =>
      response({ contacts: [people[0], { id: 'new', fullName: 'Mira Rao' }] });
    await openInbox();
    await visible('person0', 'new');
    await typeIn('Search by name', '  MIRA   rao ');
    await settle();
    expect(button('Chat with Mira Rao')).toBeDefined();
    expect(summaryRequests()).toHaveLength(0);
  });
  test('a failed next page pauses automatic loading until retry, then drops overlap', async () => {
    let fail = true;
    routes['GET /api/user/message-contacts'] = (_, path) =>
      path.includes('page=1')
        ? response({
            contacts: people.slice(0, 20),
            pagination: { hasNextPage: true },
          })
        : fail
        ? response({}, 503)
        : response({
            contacts: people.slice(19),
            pagination: { hasNextPage: false },
          });
    await openInbox();
    await visible('person18');
    await visible('person19');
    expect(pages()).toHaveLength(2);
    fail = false;
    await press('Retry contacts');
    await visible('person24');
    expect(pages()).toHaveLength(3);
    expect(rows().props.rows).toHaveLength(25);
  });
  test('a confirmed send updates its preview and an unsent draft remains private', async () => {
    await openInbox();
    await press('Chat with Member 00');
    await typeIn('Write a message', '**Sent** text');
    await press('Send to Member 00');
    await typeIn('Write a message', 'Private note');
    await press('All chats');
    await visible('person0');
    await settle();
    expect(contents()).toContain('You: Sent text');
    expect(contents()).toContain('Draft');
    expect(contents()).not.toContain('Private note');
    expect(summaryRequests()).toHaveLength(0);
  });
  test('attachment types are readable without filenames, paths or media credentials', () => {
    for (const [fileName, label] of [
      ['image.jpg', 'Photo'],
      ['movie.mp4', 'Video'],
      ['recording.m4a', 'Audio'],
      ['report.pdf', 'Document'],
      ['other.zip', 'Attachment'],
    ]) {
      expect(
        previewText(
          {
            ...incoming(''),
            fileName,
            fileUrl: '/uploads/private?mediaToken=secret',
          },
          'me',
        ),
      ).toBe(label);
    }
  });
  test('line breaks, style delimiters, long emoji, profile IDs and links are safe for a one-line summary', () => {
    expect(previewText(incoming('**Study**\nCO~2~ *levels* 😊'), 'me')).toBe(
      'Study CO₂ levels 😊',
    );
    expect(
      previewText(
        incoming(
          'Meet https://thinkersocial.com/home?menu=profile&profileId=secret',
        ),
        'me',
      ),
    ).toBe('Meet Shared profile');
    expect(
      previewText(incoming('View https://example.com/doc?token=private'), 'me'),
    ).toBe('View Link');
    expect(previewText(incoming('👍'.repeat(135)), 'me')).toBe(
      '👍'.repeat(119) + '…',
    );
  });
});

describe('Phase 6C vertical inbox', () => {
  test('a detour to the member profile keeps the draft and returns to the same thread', async () => {
    await openChat();
    await typeIn('Write a message', 'Unsent note');
    await press('View profile of Alex');
    await press('Go back');
    expect(contents()).toContain('To Alex');
    expect(draft().props.value).toBe('Unsent note');
    await switchChat('Blair');
    expect(draft().props.value).toBe('');
    expect(sends()).toHaveLength(0);
  });
  test('sending to someone found beyond page one refreshes their place in the unfiltered list', async () => {
    routes['GET /api/user/message-contacts'] = (_, path) =>
      path.includes('?') && !sends().length
        ? response({ contacts: [alex], pagination: { hasNextPage: true } })
        : response({ contacts: [alex, casey] });
    await openInbox();
    await typeIn('Search by name', 'Casey');
    await press('Chat with Casey');
    await typeIn('Write a message', 'Hello');
    await press('Send to Casey');
    await press('All chats');
    await press('Clear conversation search');
    expect(chats()).toEqual(['Casey', 'Alex']);
  });
  const alex = {
    ...contacts[0],
    hasHistory: true,
    lastMessageAt: '2025-06-20T11:30:00Z',
    role: 'Researcher',
  };
  const blair = {
    ...contacts[1],
    lastMessageAt: '2025-06-20T11:45:00Z',
    role: 'Socializer',
  };
  const casey = {
    id: 'c',
    fullName: 'Casey',
    isOnline: true,
    username: 'private-user',
    role: 'Investor',
  };
  const chats = () =>
    tree.root
      .findAllByType(Pressable)
      .map(n => n.props.accessibilityLabel)
      .filter((label: string | undefined) => label?.startsWith('Chat with '))
      .map((label: string) => label.slice(10));
  const history = () => requests('GET', '/api/user/messages?');
  beforeEach(() => {
    routes['GET /api/user/message-contacts'] = () =>
      response({ contacts: [casey, alex, blair] });
    routes['GET /api/user/messages/unread-counts'] = () =>
      response({ status: 'success', unreadCounts: { a: 2 } });
    routes['PATCH /api/user/messages/read'] = () =>
      response({ status: 'success' });
  });
  test('the newest conversation leads, presence and unread status do not override it, and browsing never acknowledges a thread', async () => {
    online();
    await openInbox();
    expect(chats()).toEqual(['Blair', 'Alex', 'Casey']);
    expect(contents()).toContain('Start a conversation');
    expect(contents()).toContain('R · Researcher');
    expect(contents()).not.toContain('private-user');
    expect(
      tree.root.findAllByType(ScrollView).some(n => n.props.horizontal),
    ).toBe(false);
    expect(history()).toHaveLength(0);
    expect(requests('PATCH', '/api/user/messages/read')).toHaveLength(0);
    expect(
      tree.root
        .findAllByType(TextInput)
        .some(n => n.props.placeholder === 'Write a message'),
    ).toBe(false);
    await press('Chat with Blair');
    expect(history()).toHaveLength(1);
    expect(history()[0].path).toContain('user2=b');
    expect(contents()).toContain('2 unread');
    expect(requests('PATCH', '/api/user/messages/read')).toHaveLength(0);
    await switchChat('Alex');
    expect(
      requests('PATCH', '/api/user/messages/read').map(x => x.body.sender),
    ).toEqual(['a']);
  });
  test('search, unread, presence updates and clear work without revealing hidden usernames', async () => {
    const { fire } = online();
    await openInbox();
    await press('Unread conversations');
    expect(chats()).toEqual(['Alex']);
    await typeIn('Search by name', '  aLeX ');
    expect(chats()).toEqual(['Alex']);
    await typeIn('Search by name', 'private-user');
    expect(contents()).toContain('No matching conversations');
    await press('Show all contacts');
    expect(chats()).toHaveLength(3);
    await press('Online conversations');
    expect(chats()).toEqual(['Casey']);
    await act(async () => fire('onlineUsers', [{ id: 'b' }]));
    expect(chats()).toEqual(['Blair']);
    await act(async () =>
      fire('presenceChanged', { userId: 'b', isOnline: false }),
    );
    expect(contents()).toContain('No contacts online');
    expect(history()).toHaveLength(0);
  });
  test('unread empty and offline states do not show unrelated people', async () => {
    routes['GET /api/user/messages/unread-counts'] = () =>
      response({ status: 'success', unreadCounts: {} });
    await openInbox();
    await press('Unread conversations');
    expect(chats()).toEqual([]);
    expect(contents()).toContain('No unread messages');
    await press('Online conversations');
    expect(contents()).toContain('Waiting for connection');
    await press('Show all contacts');
    expect(chats()).toHaveLength(3);
  });
  test('a name search finds users outside page one with one directory request, restores the query after Back and keeps drafts private', async () => {
    routes['GET /api/user/message-contacts'] = (_, path) =>
      path.includes('?')
        ? response({ contacts: [alex], pagination: { hasNextPage: true } })
        : response({ contacts: [alex, blair, blair, casey] });
    await openInbox();
    expect(chats()).toEqual(['Alex']);
    await typeIn('Search by name', 'B');
    await typeIn('Search by name', 'Bla');
    expect(chats()).toEqual(['Blair']);
    expect(
      requests('GET', '/api/user/message-contacts').map(r => r.path),
    ).toEqual([
      '/api/user/message-contacts?page=1&limit=20',
      '/api/user/message-contacts',
    ]);
    await press('Chat with Blair');
    await typeIn('Write a message', 'Personal thought');
    await press('Go back');
    expect(chats()).toEqual(['Blair']);
    expect(field('Search by name').props.value).toBe('Bla');
    expect(contents()).toContain('Draft');
    expect(contents()).not.toContain('Personal thought');
    await press('Chat with Blair');
    expect(draft().props.value).toBe('Personal thought');
    await press('All chats');
    await press('Clear conversation search');
    expect(chats()).toEqual(['Alex']);
  });
  test('contact search failures offer retry without claiming no matches', async () => {
    let fail = true;
    routes['GET /api/user/message-contacts'] = (_, path) =>
      path.includes('?')
        ? response({ contacts: [alex], pagination: { hasNextPage: true } })
        : fail
        ? response({}, 503)
        : response({ contacts: [alex, casey] });
    await openInbox();
    await typeIn('Search by name', 'Casey');
    expect(contents()).not.toContain('No matching conversations');
    fail = false;
    await press('Retry contact search');
    expect(chats()).toEqual(['Casey']);
  });
  test('overlapping contact pages combine before sorting by date and retain unique recipients', async () => {
    routes['GET /api/user/message-contacts'] = (_, path) =>
      path.includes('page=1')
        ? response({
            contacts: [alex, casey],
            pagination: { hasNextPage: true },
          })
        : response({
            contacts: [blair, alex],
            pagination: { hasNextPage: false },
          });
    await openInbox();
    await press('Load more contacts');
    expect(chats()).toEqual(['Blair', 'Alex', 'Casey']);
    expect(history()).toHaveLength(0);
  });
  test('live files and messages promote their senders once and resist delayed older events', async () => {
    const { fire } = online();
    await openInbox();
    const incoming = {
      sender: 'c',
      receiver: 'me',
      fileUrl: '/files/test.png',
      _id: 'f1',
      timestamp: '2025-06-21T10:00:00Z',
    };
    await act(async () => {
      fire('newFile', incoming);
      fire('newFile', incoming);
    });
    expect(chats()).toEqual(['Casey', 'Blair', 'Alex']);
    await act(async () =>
      fire('newMessage', {
        sender: 'a',
        receiver: 'me',
        _id: 'fresh',
        text: 'Hidden text',
        timestamp: '2025-06-21T10:15:00Z',
      }),
    );
    await act(async () =>
      fire('newMessage', {
        sender: 'a',
        receiver: 'me',
        _id: 'old',
        text: 'Late',
        timestamp: '2025-06-19T10:15:00Z',
      }),
    );
    expect(chats()).toEqual(['Alex', 'Casey', 'Blair']);
    expect(contents()).not.toContain('Hidden text');
    expect(contents()).not.toContain('/files/test.png');
    expect(history()).toHaveLength(0);
    expect(requests('PATCH', '/api/user/messages/read')).toHaveLength(0);
  });
  test('a new sender refreshes contact metadata without opening their history', async () => {
    const { fire } = online();
    await openInbox();
    routes['GET /api/user/message-contacts'] = () =>
      response({
        contacts: [alex, casey, blair, { id: 'd', fullName: 'Devi' }],
      });
    await act(async () =>
      fire('newMessage', {
        sender: 'd',
        receiver: 'me',
        text: 'New contact',
        _id: 'd1',
      }),
    );
    expect(chats()).toEqual(['Devi', 'Blair', 'Alex', 'Casey']);
    expect(history()).toHaveLength(0);
  });
  test('a missed socket event updates ordering from REST counts without a manual refresh', async () => {
    jest.useFakeTimers();
    try {
      await openInbox();
      routes['GET /api/user/message-contacts'] = () =>
        response({
          contacts: [
            alex,
            { ...casey, lastMessageAt: '2025-06-22T10:00:00Z' },
            blair,
          ],
        });
      routes['GET /api/user/messages/unread-counts'] = () =>
        response({ status: 'success', unreadCounts: { a: 2, c: 1 } });
      await act(async () => jest.advanceTimersByTime(5100));
      expect(chats()).toEqual(['Casey', 'Blair', 'Alex']);
      expect(history()).toHaveLength(0);
    } finally {
      jest.useRealTimers();
    }
  });
  test('a failed send does not change recency and a successful retry moves the recipient first', async () => {
    await openInbox();
    await press('Chat with Casey');
    await typeIn('Write a message', 'Hi Casey');
    routes['POST /api/user/messages'] = () => response({}, 503);
    await press('Send to Casey');
    await press('All chats');
    expect(chats()).toEqual(['Blair', 'Alex', 'Casey']);
    routes['POST /api/user/messages'] = () => response({ status: 'success' });
    await press('Chat with Casey');
    await press('Retry');
    await press('Messages');
    expect(chats()).toEqual(['Casey', 'Blair', 'Alex']);
  });
  test('hardware Back returns to the inbox, closing a pending request without a receipt', async () => {
    const subscription = jest.spyOn(BackHandler, 'addEventListener');
    const pending = delayed();
    routes['GET /api/user/messages'] = () => pending.promise;
    await openChat();
    await act(async () => {
      const handlers = subscription.mock.calls;
      handlers[handlers.length - 1][1]({
        type: 'hardwareBackPress',
        timeStamp: 0,
      });
    });
    await act(async () =>
      pending.resolve(
        response({
          messages: [
            { sender: 'a', receiver: 'me', text: 'Private', isRead: false },
          ],
        }),
      ),
    );
    expect(chats()).toEqual(['Blair', 'Alex', 'Casey']);
    expect(requests('PATCH', '/api/user/messages/read')).toHaveLength(0);
    expect(contents()).not.toContain('Private');
  });
});

describe('Phase 6E conversation view', () => {
  const incoming = {
    sender: 'a',
    receiver: 'me',
    text: 'Morning walk',
    _id: 'first',
    isRead: true,
  };
  const outgoing = {
    sender: 'me',
    receiver: 'a',
    text: 'Meet you there',
    _id: 'second',
    isRead: false,
  };
  const list = () => tree.root.findByType(RouteScroll).props;
  const scroll = (y: number) => ({
    nativeEvent: {
      contentOffset: { y },
      contentSize: { height: 1500 },
      layoutMeasurement: { height: 500 },
    },
  });
  const readCalls = () => requests('PATCH', '/api/user/messages/read');
  async function away() {
    await act(async () => {
      list().onScrollBeginDrag(scroll(1000));
      list().onScroll(scroll(100));
      list().onScrollEndDrag(scroll(100));
    });
  }
  beforeEach(() => {
    routes['GET /api/user/messages/unread-counts'] = () =>
      response({ status: 'success', unreadCounts: {} });
    routes['PATCH /api/user/messages/read'] = () =>
      response({ status: 'success' });
  });
  test('chat list and composer have distinct identities while switching peers', async () => {
    const errors = jest.spyOn(console, 'error');
    try {
      await openChat();
      await typeIn('Write a message', 'Alex draft');
      await switchChat('Blair');
      expect(draft().props.value).toBe('');
      await switchChat('Alex');
      expect(draft().props.value).toBe('Alex draft');
      expect(
        errors.mock.calls.some(([message]) =>
          String(message).includes('same key'),
        ),
      ).toBe(false);
    } finally {
      errors.mockRestore();
    }
  });
  test('calendar boundaries use the local day, including yesterday across a new year', () => {
    const now = new Date(2026, 0, 1, 0, 1),
      late = new Date(2025, 11, 31, 23, 59).toISOString(),
      early = now.toISOString();
    expect(conversationTimes(late, undefined, now).day).toBe('Yesterday');
    expect(conversationTimes(early, late, now).day).toBe('Today');
    expect(conversationTimes(early, early, now).day).toBeUndefined();
    expect(conversationTimes(early, early, now).time).toEqual(
      now.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }),
    );
    expect(
      conversationTimes('2024-03-01T18:00Z', undefined, now).day,
    ).toContain('2024');
    expect(conversationTimes('bad time', undefined, now)).toEqual({});
    expect(conversationTimes()).toEqual({});
  });
  test('the newest confirmed message follows late messages and missing dates preserve server order', () => {
    const recent = { ...outgoing, timestamp: '2026-06-01T03:00Z' };
    const old = { ...incoming, timestamp: '2026-06-01T02:30Z' };
    expect(chronological([recent, old])).toEqual([old, recent]);
    expect(chronological([recent, incoming, old])).toEqual([
      recent,
      incoming,
      old,
    ]);
  });
  test('one divider per day with separate incoming, read and sent bubbles', async () => {
    const now = new Date();
    now.setHours(12, 0, 0, 0);
    const today = now.toISOString();
    now.setDate(now.getDate() - 1);
    routes['GET /api/user/messages'] = () =>
      response({
        messages: [
          { ...incoming, timestamp: now.toISOString() },
          { ...outgoing, timestamp: today, isRead: true },
          {
            ...outgoing,
            _id: 'third',
            timestamp: today,
            text: 'Bring **water**',
          },
        ],
      });
    await openChat();
    const bubbles = tree.root.findAllByType(MessageBubble);
    expect(bubbles.map(n => n.props.mine)).toEqual([false, true, true]);
    expect(contents().split('Today')).toHaveLength(2);
    expect(contents().split('Yesterday')).toHaveLength(2);
    expect(contents(bubbles[0])).not.toMatch(/Sent|Read|✓/);
    expect(contents(bubbles[1])).toContain('Read✓✓');
    expect(contents(bubbles[2])).toContain('Sent✓');
    expect(contents(bubbles[2])).toContain('Bring water');
  });
  test('a refreshed read receipt changes only the matching bubble and retains the draft', async () => {
    jest.useFakeTimers();
    try {
      online();
      let seen = false;
      routes['GET /api/user/messages'] = () =>
        response({ messages: [{ ...outgoing, isRead: seen }] });
      await openChat();
      await typeIn('Write a message', 'Saved text');
      expect(contents()).toContain('Sent✓');
      seen = true;
      await act(async () => {
        jest.advanceTimersByTime(12100);
      });
      expect(contents()).toContain('Read✓✓');
      expect(tree.root.findAllByType(MessageBubble)).toHaveLength(1);
      expect(draft().props.value).toBe('Saved text');
    } finally {
      jest.useRealTimers();
    }
  });
  test('typing clears on arrival, timeout, conversation change and disconnect', async () => {
    jest.useFakeTimers();
    try {
      const { fire, socket } = online();
      const typing = (userId = 'a') =>
        act(async () =>
          fire('userTyping', { userId, receiverId: 'me', isTyping: true }),
        );
      await openChat();
      await typing();
      expect(contents()).toContain('Alex is typing…');
      await act(async () => fire('newMessage', { ...incoming, isRead: false }));
      expect(contents()).not.toContain('typing…');
      await typing();
      await act(async () => {
        jest.advanceTimersByTime(5100);
      });
      expect(contents()).not.toContain('typing…');
      await typing();
      await switchChat('Blair');
      expect(contents()).not.toContain('typing…');
      await typing('b');
      expect(contents()).toContain('Blair is typing…');
      await act(async () => {
        socket.disconnect();
      });
      expect(contents()).not.toContain('typing…');
    } finally {
      jest.useRealTimers();
    }
  });
  test('reading history defers new receipts until jumping back to the latest message', async () => {
    const { fire } = online();
    routes['GET /api/user/messages'] = () => response({ messages: [outgoing] });
    await openChat();
    await away();
    expect(contents()).toContain('Jump to latest');
    await act(async () => fire('newMessage', { ...incoming, isRead: false }));
    expect(contents()).toContain('New messages');
    expect(readCalls()).toHaveLength(0);
    await press('Jump to latest');
    expect(contents()).not.toContain('Jump to latest');
    expect(readCalls()).toHaveLength(1);
  });
  test('scrolling back to the end or changing contacts clears jump controls', async () => {
    await openChat();
    await away();
    await act(async () => {
      list().onMomentumScrollBegin();
      list().onMomentumScrollEnd(scroll(1000));
    });
    expect(contents()).not.toContain('Jump to latest');
    await away();
    await switchChat('Blair');
    expect(contents()).toContain('Start a conversation with Blair');
    expect(contents()).not.toContain('Jump to latest');
  });
  test('older page insertion keeps the visible message at its existing offset', async () => {
    routes['GET /api/user/messages'] = (_, path) =>
      response(
        path.includes('page=2')
          ? { messages: [incoming] }
          : { messages: [outgoing], pagination: { hasNextPage: true } },
      );
    await openChat();
    const scrollTo = jest.fn(),
      scrollToEnd = jest.fn();
    const ref = list().scrollRef;
    ref.current = { scrollTo, scrollToEnd };
    await act(async () => {
      list().onContentSizeChange(400, 1500);
    });
    await away();
    await press('Load older messages');
    await act(async () => {
      list().onContentSizeChange(400, 1900);
    });
    expect(scrollTo).toHaveBeenCalledWith({ y: 500, animated: false });
    await act(async () => {
      list().onContentSizeChange(400, 1860);
    });
    expect(scrollTo).toHaveBeenLastCalledWith({ y: 460, animated: false });
    expect(contents()).not.toContain('New messages');
    await press('Jump to latest');
    expect(scrollToEnd).toHaveBeenCalledTimes(2);
    ref.current = null;
  });
});

describe('Phase 4B messaging', () => {
  const incoming = {
    _id: 'm1',
    sender: 'a',
    receiver: 'me',
    text: 'New arrival',
    isRead: false,
  };
  beforeEach(() => {
    routes['GET /api/user/messages/unread-counts'] = () =>
      response({ status: 'success', unreadCounts: {} });
    routes['PATCH /api/user/messages/read'] = () =>
      response({ status: 'success' });
  });
  test('REST-only delivery reaches an open chat while reconnecting and preserves the draft', async () => {
    jest.useFakeTimers();
    try {
      const { socket, fire } = online();
      await openChat();
      await typeIn('Write a message', 'Not sent yet');
      await act(async () => {
        socket.disconnect();
      });
      routes['GET /api/user/messages'] = () =>
        response({ messages: [incoming] });
      await act(async () => {
        jest.advanceTimersByTime(4100);
      });
      expect(contents()).toContain(incoming.text);
      expect(draft().props.value).toBe('Not sent yet');
      await act(async () => {
        fire('newMessage', incoming);
      });
      expect(contents().split(incoming.text)).toHaveLength(2);
      expect(requests('PATCH', '/api/user/messages/read')).toHaveLength(1);
    } finally {
      jest.useRealTimers();
    }
  });
  test('while disconnected a newly unread chat opens from its banner without a pull gesture or background reads', async () => {
    jest.useFakeTimers();
    try {
      const { socket } = online();
      const events = jest.spyOn(AppState, 'addEventListener');
      await start();
      await act(async () => {
        socket.disconnect();
      });
      routes['GET /api/user/messages/unread-counts'] = () =>
        response({ status: 'success', unreadCounts: { b: 1 } });
      await act(async () => {
        jest.advanceTimersByTime(5100);
      });
      expect(contents()).toContain('New message · Open chat');
      expect(requests('GET', '/api/user/messages?')).toHaveLength(0);
      await press('New message · Open chat');
      expect(contents()).toContain('To Blair');
      await act(async () => {
        events.mock.calls
          .filter(([kind]) => kind === 'change')
          .forEach(([, fn]) => (fn as (arg: string) => void)('background'));
      });
      const count = calls.length;
      await act(async () => {
        jest.advanceTimersByTime(30000);
      });
      expect(calls).toHaveLength(count);
    } finally {
      jest.useRealTimers();
    }
  });
  test('socket message and later counts produce one notice without fetching other conversations', async () => {
    jest.useFakeTimers();
    try {
      const { fire } = online();
      await start();
      await act(async () => fire('newMessage', incoming));
      expect(contents()).toContain('New message · Open chat');
      await press('Dismiss alert');
      routes['GET /api/user/messages/unread-counts'] = () =>
        response({ status: 'success', unreadCounts: { a: 1 } });
      await act(async () => {
        jest.advanceTimersByTime(12200);
      });
      expect(contents()).not.toContain('New message · Open chat');
      expect(requests('GET', '/api/user/messages?')).toHaveLength(0);
      routes['GET /api/user/messages/unread-counts'] = () =>
        response({ status: 'success', unreadCounts: { a: 1, b: 1 } });
      await act(async () => {
        jest.advanceTimersByTime(12200);
      });
      expect(contents()).toContain('New message · Open chat');
    } finally {
      jest.useRealTimers();
    }
  });
  test('typing, online and offline presence, active receipts and unread peers stay separate', async () => {
    const { fire, socket } = online();
    await openChat();
    await act(async () => {
      fire('onlineUsers', [{ id: 'a' }]);
    });
    expect(contents(button('View profile of Alex'))).toContain('To Alex');
    expect(contents(button('View profile of Alex'))).toContain(' · Online');
    await act(async () => {
      fire('presenceChanged', { userId: 'a', isOnline: false });
      fire('userTyping', { userId: 'b', receiverId: 'me', isTyping: true });
    });
    expect(contents()).not.toContain(' · Online');
    expect(contents()).not.toContain('typing…');
    await act(async () => {
      fire('userTyping', { userId: 'a', receiverId: 'me', isTyping: true });
    });
    expect(contents()).toContain('typing…');
    await typeIn('Write a message', 'Mine');
    expect(socket.emit).toHaveBeenCalledWith('typing', {
      receiverId: 'a',
      isTyping: true,
    });
    await act(async () => {
      fire('newMessage', incoming);
      fire('newMessage', incoming);
      fire('newMessage', { ...incoming, receiver: 'other', _id: 'drop' });
    });
    expect(contents().split('New arrival')).toHaveLength(2);
    expect(
      requests('PATCH', '/api/user/messages/read').map(c => c.body),
    ).toEqual([{ sender: 'a', receiver: 'me' }]);
    routes['GET /api/user/messages/unread-counts'] = () =>
      response({ status: 'success', unreadCounts: { b: 1 } });
    await act(async () =>
      fire('newMessage', {
        ...incoming,
        _id: 'b1',
        sender: 'b',
        text: 'Hidden until opened',
      }),
    );
    expect(contents()).toContain('1 unread');
    expect(contents()).not.toContain('Hidden until opened');
    await press('New message · Open chat');
    expect(contents()).toContain('To Blair');
    expect(
      requests('PATCH', '/api/user/messages/read').slice(-1)[0]?.body,
    ).toEqual({ sender: 'b', receiver: 'me' });
  });
  test('saved echo and acknowledgement render once without an extra REST send', async () => {
    const { socket, fire } = online();
    socket.emit.mockImplementation((name, data, ack) => {
      if (name !== 'sendMessage') return;
      const message = { ...data, _id: 'live', isRead: false };
      fire('newMessage', message);
      ack({ status: 'success', message });
    });
    await openChat();
    await typeIn('Write a message', 'One reply');
    await press('Send to Alex');
    expect(contents().split('One reply')).toHaveLength(2);
    expect(draft().props.value).toBe('');
    expect(sends()).toHaveLength(0);
    expect(socket.emit).toHaveBeenCalledWith('typing', {
      receiverId: 'a',
      isTyping: false,
    });
  });
  test('recipient privacy refusal keeps the draft and never bypasses socket denial', async () => {
    const { socket } = online();
    socket.emit.mockImplementation((name, data, ack) => {
      if (name === 'sendMessage')
        ack({
          status: 'error',
          message: 'Messaging is locked by the recipient.',
        });
    });
    await openChat();
    await typeIn('Write a message', 'Do not forward');
    await press('Send to Alex');
    expect(contents()).toContain('Messaging is locked');
    expect(draft().props.value).toBe('Do not forward');
    expect(sends()).toHaveLength(0);
  });
  test('resume refreshes the active chat, receipt state and preserves unsent text', async () => {
    const spy = jest.spyOn(AppState, 'addEventListener');
    const { socket, fire } = online();
    await openChat();
    await typeIn('Write a message', 'My draft');
    async function change(state: 'active' | 'background') {
      await act(async () => {
        spy.mock.calls
          .filter(([event]) => event === 'change')
          .forEach(([, fn]) => (fn as (arg: string) => void)(state));
      });
    }
    await change('background');
    expect(socket.disconnect).toHaveBeenCalled();
    await act(async () => fire('newMessage', incoming));
    expect(contents()).not.toContain(incoming.text);
    routes['GET /api/user/messages'] = () =>
      response({
        messages: [
          incoming,
          {
            _id: 'seen',
            sender: 'me',
            receiver: 'a',
            isRead: true,
            text: 'Seen on web',
          },
        ],
      });
    await change('active');
    expect(socket.connect).toHaveBeenCalled();
    expect(contents().split(incoming.text)).toHaveLength(2);
    expect(contents()).toContain('Seen on webRead');
    expect(draft().props.value).toBe('My draft');
  });
  test('a foreground activity event updates the badge and opens the refreshed list', async () => {
    const { fire } = online();
    routes['GET /api/notifications'] = () => response({ data: [] });
    await start();
    routes['GET /api/notifications'] = () =>
      response({
        data: [
          {
            _id: 'notification1',
            title: 'Followed you',
            actor_id: 'a',
            isRead: false,
          },
        ],
      });
    await act(async () => fire('newNotification'));
    expect(contents()).toContain('New activity · View alerts');
    expect(
      tree.root.findAll(
        n => n.props.accessibilityLabel === '1 unread notification',
      ).length,
    ).toBeGreaterThan(0);
    await press('New activity · View alerts');
    expect(contents()).toContain('Followed you');
    routes['GET /api/notifications'] = () =>
      response({
        data: [
          { _id: 'notification2', title: 'Another follow', isRead: false },
        ],
      });
    await act(async () => fire('newNotification'));
    expect(contents()).toContain('Another follow');
    expect(contents()).not.toContain('New activity · View alerts');
  });
  test('contact reordering cannot redirect a draft during reconnection', async () => {
    const { fire } = online();
    await openChat();
    await typeIn('Write a message', 'Alex only');
    routes['GET /api/user/message-contacts'] = () =>
      response({ contacts: [contacts[1]] });
    await act(async () => {
      fire('disconnect');
      fire('connect');
    });
    expect(contents()).toContain('To Alex');
    expect(draft().props.value).toBe('Alex only');
  });
  test('a server event arriving during history loading survives the earlier response', async () => {
    const { fire } = online();
    const pending = delayed();
    routes['GET /api/user/messages'] = () => pending.promise;
    await openChat();
    await act(async () => fire('newMessage', incoming));
    await act(async () => {
      pending.resolve(response({ messages: [] }));
    });
    expect(contents()).toContain(incoming.text);
  });
  test('a failed receipt retries without dropping or resending content', async () => {
    const { fire } = online();
    routes['PATCH /api/user/messages/read'] = () => response({}, 503);
    await openChat();
    await act(async () => fire('newMessage', incoming));
    routes['PATCH /api/user/messages/read'] = () =>
      response({ status: 'success' });
    await press('Retry marking as read');
    expect(contents()).not.toContain('Retry marking as read');
    expect(contents()).toContain(incoming.text);
    expect(sends()).toHaveLength(0);
  });
  test.each([
    ['Bold', '**'],
    ['Italic', '*'],
    ['Underline', '__'],
  ])('composes and renders web %s markers with emoji', async (name, mark) => {
    await openChat();
    await typeIn('Write a message', 'Hello');
    await press('Message formatting');
    await act(async () => {
      draft().props.onSelectionChange({
        nativeEvent: { selection: { start: 0, end: 5 } },
      });
    });
    await press(name);
    const end = draft().props.value.length;
    await act(async () => {
      draft().props.onSelectionChange({
        nativeEvent: { selection: { start: end, end } },
      });
    });
    await press('Emoji');
    await press('👍');
    await press('Send to Alex');
    expect(sends()[0].body.text).toEqual(mark + 'Hello' + mark + '👍');
    expect(contents()).toContain('Hello👍');
    expect(contents()).not.toContain(mark + 'Hello');
  });
});

describe('Phase 4B profile destinations and activity', () => {
  test('a member outside the contact page becomes the exact recipient', async () => {
    routes['GET /api/post'] = () =>
      response({ posts: [{ ...post, user_id: 'third', fullName: 'Casey' }] });
    routes['GET /api/userdetail'] = (_, path) =>
      response({
        user: path.includes('user_id=third')
          ? { fullName: 'Casey', role: 'Investor' }
          : overview,
      });
    routes['GET /api/follow/isFollowing'] = () =>
      response({ isFollowing: false });
    await start();
    await press('View profile of Casey');
    await press('Message');
    expect(contents()).toContain('To Casey');
    await typeIn('Write a message', 'Hi Casey');
    await press('Send to Casey');
    expect(sends()[0].body.receiver).toBe('third');
  });
  test('profile sharing is explicit, scoped to one chat and reversible before sending', async () => {
    await start();
    await press('Profile');
    await press('Spread profile');
    await press('By message');
    await press('Send to Blair');
    expect(contents()).toContain('Shared profile');
    expect(sends()).toHaveLength(0);
    await switchChat('Alex');
    expect(contents()).not.toContain('Shared profile');
    await switchChat('Blair');
    await press('Remove profile');
    expect(button('Send to Blair').props.disabled).toBe(true);
  });
  test('sends only the profile link and caption then displays a friendly internal link', async () => {
    await start();
    await press('Profile');
    await press('Spread profile');
    await press('By message');
    await press('Send to Blair');
    await typeIn('Write a message', 'My page');
    await press('Send to Blair');
    expect(sends()[0].body).toEqual({
      receiver: 'b',
      sender: 'me',
      text: 'My page\nhttps://thinkersocial.com/home?menu=profile&profileId=me',
    });
    expect(contents()).toContain('View shared profile');
    expect(contents()).not.toContain('profileId=');
    const link = tree.root.find(
      n => n.props.accessibilityLabel === 'View shared profile',
    );
    await act(async () => {
      link.props.onPress();
    });
    expect(contents()).toContain('Your profile');
  });
  test('spreading to a post honors the selected audience and carries no profile fields', async () => {
    routes['POST /api/post'] = () => response({ status: 'success' });
    await start();
    await press('Profile');
    await press('Spread profile');
    await press('As a post');
    await press('Only me');
    expect(requests('POST', '/api/post')).toHaveLength(0);
    await press('Publish profile post');
    expect(requests('POST', '/api/post')[0].body).toEqual({
      user_id: 'me',
      visibility: 'Lock',
      title: '',
      type: 'Post',
      content: 'https://thinkersocial.com/home?menu=profile&profileId=me',
    });
    expect(contents()).toContain('Profile shared in a post.');
  });
  test('an unread post alert retries a failed read then opens the matching post', async () => {
    const item = {
      _id: 'alert1',
      actor_id: 'a',
      post_id: 'first',
      title: 'Comment',
      actorDetail: { fullName: 'Alex' },
      isRead: false,
    };
    let read = false;
    routes['GET /api/notifications'] = () =>
      response({ data: [{ ...item, isRead: read }] });
    routes['PATCH /api/notifications/read'] = () => response({}, 503);
    routes['GET /api/post/single'] = () =>
      response({
        status: 'success',
        data: { ...post, content: 'The destination' },
      });
    await start();
    await press('Notifications');
    await press('Open post from Alex');
    expect(contents()).toContain('Tap the notification to retry');
    expect(requests('GET', '/api/post/single')).toHaveLength(0);
    routes['PATCH /api/notifications/read'] = () => {
      read = true;
      return response({ status: 'success' });
    };
    await press('Open post from Alex');
    expect(requests('PATCH', '/api/notifications/read')[1].body).toEqual({
      user_id: 'me',
      notification_id: 'alert1',
    });
    expect(requests('GET', '/api/post/single?post_id=first')).toHaveLength(1);
    expect(contents()).toContain('The destination');
    await press('Go back');
    await press('Open post from Alex');
    expect(requests('PATCH', '/api/notifications/read')).toHaveLength(2);
  });
  test('a mismatched post response does not reveal a different post', async () => {
    routes['GET /api/notifications'] = () =>
      response({
        data: [
          { _id: 'alert1', post_id: 'other', isRead: true, title: 'Private' },
        ],
      });
    routes['GET /api/post/single'] = () =>
      response({ status: 'success', data: { ...post, content: 'Wrong post' } });
    await start();
    await press('Notifications');
    await press('Open post from Thinkers');
    expect(requests('GET', '/api/post/single?post_id=other')).toHaveLength(1);
    expect(contents()).not.toContain('Wrong post');
  });
});
describe('Phase 4B message files', () => {
  const NativeXHR = globalThis.XMLHttpRequest;
  const formRuntime = globalThis as typeof globalThis & {
    FormData: typeof FormData;
  };
  const initialForm = formRuntime.FormData;
  beforeEach(() => {
    formRuntime.FormData = jest.requireActual(
      'react-native/Libraries/Network/FormData',
    ).default;
    globalThis.XMLHttpRequest =
      UploadRequest as unknown as typeof XMLHttpRequest;
    UploadRequest.all = [];
    routes['GET /api/config/public'] = () => response(limits);
    jest.mocked(AsyncStorage.setItem).mockResolvedValue(undefined);
  });
  afterEach(() => {
    globalThis.XMLHttpRequest = NativeXHR;
    formRuntime.FormData = initialForm;
  });
  test('sends one file to the selected user and keeps the text draft', async () => {
    await openChat();
    await switchChat('Blair');
    await typeIn('Write a message', 'My note');
    chooseSample('guide.pdf', 'application/pdf');
    await press('Attach file');
    expect(contents()).toContain('guide.pdf');
    await press('Send to Blair');
    const [xhr] = UploadRequest.all;
    expect(xhr.path).toBe(appConfig.apiBaseUrl + '/uploads');
    expect(xhr.headers.Authorization).toBe('Bearer ' + owner.token);
    const body = xhr.body as unknown as {
      getParts(): Array<{ fieldName: string; string?: string }>;
    };
    const fields = Object.fromEntries(
      body.getParts().map(part => [part.fieldName, part.string || 'binary']),
    );
    expect(fields).toEqual({ sender: 'me', receiver: 'b', file: 'binary' });
    await act(async () => {
      xhr.respond(200, {
        success: true,
        sender: 'me',
        receiver: 'b',
        fileUrl: '/uploads/guide.pdf',
        type: 'application/pdf',
        fileName: 'guide.pdf',
        _id: 'f1',
      });
    });
    expect(draft().props.value).toBe('My note');
    expect(contents()).not.toContain('Remove file');
    expect(sends()).toHaveLength(0);
  });
  test.each([
    ['bad.exe', 'application/octet-stream', 12, 'format is unavailable'],
    ['big.jpg', 'image/jpeg', 104857601, 'up to'],
    ['invalid.pdf', 'image/jpeg', 500, 'do not match'],
  ] as const)(
    'blocks invalid chat attachment %s',
    async (name, mime, size, error) => {
      await openChat();
      chooseSample(name, mime, size);
      await press('Attach file');
      expect(contents()).toContain(error);
      expect(UploadRequest.all).toHaveLength(0);
    },
  );
});

describe('Phase 5 network and accessibility regression checks', () => {
  test('twenty results with a mix of missing photos and returned profileImage cost one search and zero detail reads', async () => {
    jest.useFakeTimers();
    try {
      const users = Array.from({ length: 20 }, (_, i) => ({
        user_id: 'member' + i,
        fullName: 'Name ' + i + '!',
        role: 'Socializer',
        profileImage: i === 0 ? 'person.jpg' : null,
      }));
      routes['GET /api/user/search'] = () => response({ users });
      await start();
      const before = requests('GET', '/api/userdetail').length;
      await press('Search');
      await typeIn('Search people...', 'Name');
      await act(async () => {
        jest.advanceTimersByTime(310);
      });
      expect(contents()).toContain('Name 19!');
      expect(requests('GET', '/api/user/search')).toHaveLength(1);
      expect(requests('GET', '/api/userdetail')).toHaveLength(before);
      expect(photoUris()).toContain(appConfig.mediaUrl + '/uploads/person.jpg');
    } finally {
      jest.useRealTimers();
    }
  });
  test('nested connection results already provide a usable identity and photo', async () => {
    routes['GET /api/follow/following'] = () =>
      response({
        followings: [
          {
            _id: 'relation',
            user_id: 'me',
            target_user_id: {
              _id: 'person',
              fullName: 'Alex',
              role: 'Investor',
              profileImage: 'alex.jpg',
            },
          },
        ],
      });
    await start();
    await press('Profile');
    const before = requests('GET', '/api/userdetail').length;
    await press('◌Followings0');
    expect(button('View profile of Alex')).toBeDefined();
    expect(photoUris()).toContain(appConfig.mediaUrl + '/uploads/alex.jpg');
    expect(requests('GET', '/api/userdetail')).toHaveLength(before);
  });
  test('concurrent detail reads coalesce only within one session and only during the request', async () => {
    await start();
    const { getUserDetail } =
      jest.requireActual<typeof import('../src/api')>('../src/api');
    await Promise.all([
      getUserDetail('tokenA', 'person', 'me'),
      getUserDetail('tokenA', 'person', 'me'),
      getUserDetail('tokenB', 'person', 'me'),
    ]);
    expect(requests('GET', '/api/userdetail?user_id=person')).toHaveLength(2);
    await getUserDetail('tokenA', 'person', 'me');
    expect(requests('GET', '/api/userdetail?user_id=person')).toHaveLength(3);
  });
  test('navigation exposes labeled tabs, selection and a labeled drawer close button', async () => {
    await start();
    expect(button('Home').props.accessibilityRole).toBe('tab');
    expect(button('Home').props.accessibilityState.selected).toBe(true);
    expect(button('Messages').props.accessibilityState.selected).toBe(false);
    await press('Open menu');
    expect(button('Close menu').props.accessibilityRole).toBe('button');
    await press('Close menu');
    expect(contents()).not.toContain('Logout');
  });
});

test('the chat composer stays available when the keyboard opens and restores navigation on close', async () => {
  const listener = jest.spyOn(Keyboard, 'addListener');
  await openChat();
  await typeIn('Write a message', 'Keep this text');
  async function simulate(event: 'keyboardDidShow' | 'keyboardDidHide') {
    await act(async () => {
      for (const [type, cb] of listener.mock.calls) {
        if (type === event)
          (cb as (d: unknown) => void)({
            duration: 0,
            endCoordinates: {
              height: 310,
              screenY: 360,
              screenX: 0,
              width: 320,
            },
          });
      }
    });
  }
  await simulate('keyboardDidShow');
  expect(button('Send to Alex')).toBeDefined();
  expect(contents()).not.toContain('⌂Home');
  expect(draft().props.value).toBe('Keep this text');
  await simulate('keyboardDidHide');
  expect(button('Home').props.accessibilityRole).toBe('tab');
  expect(draft().props.value).toBe('Keep this text');
});

describe('Phase 6 store and support links', () => {
  async function openRequest() {
    await start();
    await press('Open menu');
    await press('⚙Settings');
    await press('Request account deletion');
  }
  test('account deletion requires the user to send an email and never adds identifiers or credentials', async () => {
    const link = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
    await openRequest();
    const before = calls.length;
    expect(link).not.toHaveBeenCalled();
    expect(contents()).toContain('privacy@thinkersocial.com');
    await press('Open email draft');
    const uri = decodeURIComponent(link.mock.calls[0][0]);
    expect(uri).toContain(
      'mailto:privacy@thinkersocial.com?subject=ThinkerSocial account and data deletion request',
    );
    expect(uri).not.toContain(owner.token);
    expect(uri).not.toContain(owner.username);
    expect(uri).not.toContain('user_id');
    expect(calls).toHaveLength(before);
    expect(Keychain.resetGenericPassword).not.toHaveBeenCalled();
    await press('Close deletion request');
    expect(contents()).toContain('Account and security');
  });
  test('mail handoff failure keeps a manual contact and the live policy available', async () => {
    const link = jest
      .spyOn(Linking, 'openURL')
      .mockRejectedValueOnce(Error('unavailable'))
      .mockResolvedValue(undefined);
    await openRequest();
    await press('Open email draft');
    expect(contents()).toContain('No email app opened');
    expect(contents()).toContain('privacy@thinkersocial.com');
    await press('Read privacy policy');
    expect(link).toHaveBeenLastCalledWith(
      'https://thinkersocial.com/assets/privacyPolicy.html',
    );
  });
});

describe('Create and edit use web post formatting', () => {
  async function select(placeholder: string, offset: number, end: number) {
    await act(async () => {
      const p = field(placeholder).props;
      p.onFocus();
      p.onSelectionChange({
        nativeEvent: { selection: { start: offset, end } },
      });
    });
  }
  test('formatting targets the selected field and posts a web-compatible title and body', async () => {
    routes['POST /api/post'] = () => response({ status: 'success' });
    await compose();
    await typeIn(composerTitle, 'Garden');
    await typeIn(composerBody, 'A small plot');
    await select(composerTitle, 0, 6);
    await press('Bold');
    expect(field(composerTitle).props.value).toBe('**Garden**');
    await select(composerBody, 2, 7);
    await press('Italic');
    await select(composerBody, 12, 14);
    await press('Underline');
    await press('Preview post');
    expect(contents()).toContain('Post preview');
    expect(contents()).toContain('A small plot');
    await press('Publish publicly');
    expect(requests('POST', '/api/post')[0].body).toMatchObject({
      title: '**Garden**',
      content: 'A *small* pl__ot__',
    });
  });
  test('script formatting and emoji survive draft storage', async () => {
    await compose();
    await typeIn(composerBody, 'CO2 m2');
    await select(composerBody, 5, 6);
    await press('Superscript');
    await select(composerBody, 2, 3);
    await press('Subscript');
    await select(composerBody, 10, 10);
    await press('Insert emoji');
    await press('Insert 😊');
    expect(field(composerBody).props.value).toBe('CO~2~ m^2^😊');
    await press('Preview post');
    expect(contents()).toContain('CO₂ m²😊');
    await press('Save draft');
    const saved = jest
      .mocked(AsyncStorage.setItem)
      .mock.calls.find(([key]) => key === draftKey)!;
    expect(JSON.parse(saved[1])[0].content).toBe('CO~2~ m^2^😊');
  });
  test('edit saves the formatted content only and renders the updated post', async () => {
    routes['GET /api/post'] = () =>
      response({
        posts: [{ ...post, content: 'Original text', title: 'Post title' }],
      });
    routes['PATCH /api/post/update'] = () => response({ status: 'success' });
    await start();
    await press('Post options');
    await press('Edit post');
    await select('Post content', 0, 8);
    await press('Bold');
    await press('Save changes');
    expect(requests('PATCH', '/api/post/update')[0].body).toEqual({
      post_id: 'first',
      content: '**Original** text',
    });
    expect(contents()).toContain('Original text');
    expect(contents()).not.toContain('**Original**');
  });
  test('formatted links keep their complete URL across collapse and expansion', async () => {
    const open = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
    const url = 'https://example.org/two_under_scores';
    routes['GET /api/post'] = () =>
      response({
        posts: [
          { ...post, content: 'a'.repeat(270) + ' **' + url + '** tail' },
        ],
      });
    await start();
    function link() {
      return tree.root.findAll(
        n =>
          n.props.accessibilityRole === 'link' &&
          n.props.accessibilityLabel === url,
      )[0];
    }
    await act(async () => link().props.onPress());
    await press('Read More');
    expect(contents()).toContain(url + ' tail');
    expect(contents()).not.toContain('**');
    await act(async () => link().props.onPress());
    expect(open.mock.calls.map(c => c[0])).toEqual([url, url]);
  });
});

describe('Phase 6B message editor', () => {
  async function caret(offset: number, end = offset) {
    await act(async () => {
      draft().props.onSelectionChange({
        nativeEvent: { selection: { start: offset, end } },
      });
    });
  }
  const value = () => draft().props.value;
  const active = (label: string) =>
    button(label).props.accessibilityState.selected;
  test('the toolbar starts compact and Enter is reserved for a newline', async () => {
    await openChat();
    expect(button('Message formatting').props.accessibilityState.expanded).toBe(
      false,
    );
    expect(draft().props.multiline).toBe(true);
    expect(draft().props.submitBehavior).toBe('newline');
    await typeIn('Write a message', 'Plan\nOne more thought');
    await press('Message formatting');
    expect(button('Bold')).toBeDefined();
    await press('Message formatting');
    expect(value()).toBe('Plan\nOne more thought');
    expect(sends()).toHaveLength(0);
    await press('Send to Alex');
    expect(sends()[0].body.text).toBe('Plan\nOne more thought');
  });
  test('a caret in the middle formats only newly inserted text and can leave the style', async () => {
    await openChat();
    await typeIn('Write a message', 'Hi there');
    await caret(3);
    await press('Message formatting');
    await press('Bold');
    expect(value()).toBe('Hi there');
    expect(active('Bold')).toBe(true);
    await typeIn('Write a message', 'Hi new there');
    expect(value()).toBe('Hi **new **there');
    expect(active('Bold')).toBe(true);
    await press('Bold');
    expect(active('Bold')).toBe(false);
    expect(value()).toBe('Hi **new **there');
    await press('Send to Alex');
    expect(sends()[0].body.text).toBe('Hi **new **there');
  });
  test('rapid Android input can deliver multiple raw keystrokes before seeing the formatted draft', async () => {
    await openChat();
    await press('Message formatting');
    await press('Bold');
    for (const word of ['G', 'Ga', 'Gar', 'Garden']) {
      await typeIn('Write a message', word);
      expect(value()).toBe('**' + word + '**');
    }
    await typeIn('Write a message', '**Gardens**');
    expect(value()).toBe('**Gardens**');
    await press('Send to Alex');
    expect(sends()[0].body.text).toBe('**Gardens**');
  });
  test('removing a style from a selected word preserves styling on either side', async () => {
    await openChat();
    await typeIn('Write a message', '**One two three**');
    await press('Message formatting');
    await caret(6, 9);
    await press('Bold');
    expect(value()).toBe('**One **two** three**');
  });
  test('an armed format creates no empty message and can be cancelled', async () => {
    await openChat();
    await press('Message formatting');
    await press('Italic');
    expect(value()).toBe('');
    expect(button('Send to Alex').props.disabled).toBe(true);
    await press('Italic');
    expect(active('Italic')).toBe(false);
    await typeIn('Write a message', 'plain');
    expect(value()).toBe('plain');
    await caret(2);
    await press('Bold');
    await caret(4);
    expect(active('Bold')).toBe(false);
  });
  test('stacked toolbar choices apply only to a selected phrase and can be undone', async () => {
    await openChat();
    await typeIn('Write a message', 'New idea here');
    await press('Message formatting');
    await caret(4, 8);
    await press('Bold');
    await press('Italic');
    expect(value()).toBe('New ***idea*** here');
    expect(active('Bold')).toBe(true);
    expect(active('Italic')).toBe(true);
    await press('Preview');
    expect(contents()).toContain('New idea here');
    expect(contents()).not.toContain('***');
    await press('Italic');
    expect(value()).toBe('New **idea** here');
    await press('Bold');
    expect(value()).toBe('New idea here');
  });
  test('superscript and subscript have the same draft, preview and sent representation as posts', async () => {
    await openChat();
    await typeIn('Write a message', 'CO2 and m2');
    await press('Message formatting');
    await caret(9, 10);
    await press('Superscript');
    await caret(2, 3);
    await press('Subscript');
    expect(value()).toBe('CO~2~ and m^2^');
    await press('Preview');
    expect(contents()).toContain('CO₂ and m²');
    await press('Hide preview');
    expect(contents()).not.toContain('CO₂ and m²');
    await press('Send to Alex');
    expect(sends()[0].body.text).toBe('CO~2~ and m^2^');
    expect(contents()).toContain('CO₂ and m²');
    expect(value()).toBe('');
  });
  test('emoji inserts at the saved cursor, leaves the suffix alone and can replace selected text', async () => {
    await openChat();
    await typeIn('Write a message', 'Hi Alex');
    await caret(2);
    await press('Emoji');
    await press('😊');
    expect(value()).toBe('Hi😊 Alex');
    await caret(2, 4);
    await press('Emoji');
    await press('👍');
    expect(value()).toBe('Hi👍 Alex');
  });
  test('preview and pending formats are isolated by recipient', async () => {
    await openChat();
    await typeIn('Write a message', 'Alex only');
    await press('Message formatting');
    await press('Preview');
    await press('Italic');
    await switchChat('Blair');
    expect(contents()).not.toContain('Alex only');
    await typeIn('Write a message', 'For Blair');
    expect(value()).toBe('For Blair');
    await switchChat('Alex');
    expect(value()).toBe('Alex only');
    expect(button('Message formatting').props.accessibilityState.expanded).toBe(
      false,
    );
    await press('Message formatting');
    expect(active('Italic')).toBe(false);
  });
  test('long messages keep their text when a formatting operation would exceed the server limit', async () => {
    await openChat();
    const msg = 'A'.repeat(4999);
    await typeIn('Write a message', msg);
    await press('Message formatting');
    await caret(0, 1);
    await press('Underline');
    expect(value()).toBe(msg);
    expect(contents()).toContain('Not enough space');
    expect(draft().props.maxLength).toBe(5000);
    await press('Send to Alex');
    expect(sends()[0].body.text).toBe(msg);
  });
  test('a formatted incoming link keeps all its path and no closing markers', async () => {
    const url = 'https://example.org/a_b_c';
    const open = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
    routes['GET /api/user/messages'] = () =>
      response({
        messages: [
          {
            sender: 'a',
            receiver: 'me',
            text: 'Visit **' + url + '** today',
            isRead: true,
          },
        ],
      });
    await openChat();
    const link = tree.root.findAll(
      n =>
        n.props.accessibilityRole === 'link' &&
        n.props.accessibilityLabel === url,
    )[0];
    await act(async () => link.props.onPress());
    expect(open).toHaveBeenCalledWith(url);
    expect(contents()).not.toContain('**');
  });
});
