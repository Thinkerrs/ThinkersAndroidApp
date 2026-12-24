import { NativeModules } from 'react-native';
import { apiRequest } from '../src/config';
import {
  metric,
  measure,
  registerDiagnostics,
  report,
} from '../src/diagnostics';
jest.mock('react-native', () => ({
  NativeModules: {
    ThinkerHealth: {
      metric: jest.fn(),
      route: jest.fn(),
      report: jest.fn(),
      clear: jest.fn(),
    },
  },
}));
const native = NativeModules.ThinkerHealth;
const originalFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = originalFetch;
  jest.clearAllMocks();
});
test('a failed write records only metric, duration and screen', async () => {
  globalThis.fetch = jest
    .fn()
    .mockRejectedValue(Error('confidential network detail'));
  await expect(
    apiRequest('/api/post?email=private@example.test', {
      method: 'POST',
      body: 'secret post',
      headers: { Authorization: 'Bearer sensitive' },
    }),
  ).rejects.toThrow();
  expect(native.metric.mock.calls).toEqual([
    ['request', 0, 'startup'],
    ['write', 0, 'startup'],
    ['network', expect.any(Number), 'startup'],
  ]);
});
test('failed reads and cancelled profile lookups never count as writes', async () => {
  globalThis.fetch = jest.fn().mockRejectedValue(Error('offline'));
  await expect(
    apiRequest('/api/profile', { method: 'POST' }),
  ).rejects.toThrow();
  await expect(apiRequest('/api/post')).rejects.toThrow();
  expect(
    native.metric.mock.calls.filter((row: string[]) => row[0] === 'write'),
  ).toHaveLength(0);
});
test('feed measurements preserve the response and omit post content and media paths', async () => {
  const result = { posts: [{ content: 'private', image: 'private.jpg' }] };
  expect(await measure('feed', async () => result)).toBe(result);
  metric('media');
  expect(native.metric.mock.calls).toEqual([
    ['feed', expect.any(Number), 'startup'],
    ['media', 0, 'startup'],
  ]);
});
test('a runtime exception still reaches the prior handler without logging its details', () => {
  const runtime = globalThis as typeof globalThis & {
    ErrorUtils?: {
      getGlobalHandler: () => jest.Mock;
      setGlobalHandler: jest.Mock;
    };
  };
  const saved = runtime.ErrorUtils;
  const previous = jest.fn(),
    set = jest.fn();
  try {
    runtime.ErrorUtils = {
      getGlobalHandler: () => previous,
      setGlobalHandler: set,
    };
    registerDiagnostics();
    const error = Error('sensitive text');
    set.mock.calls[0][0](error, false);
    expect(previous).toHaveBeenCalledWith(error, false);
    expect(native.metric.mock.calls).toEqual([['javascript', 0, 'startup']]);
  } finally {
    runtime.ErrorUtils = saved;
  }
});
test('clearing diagnostics reloads the native summary without sending a request', async () => {
  native.report.mockResolvedValue({ build: 'demo', rows: [] });
  globalThis.fetch = jest.fn();
  await expect(report(true)).resolves.toEqual({ build: 'demo', rows: [] });
  expect(native.clear).toHaveBeenCalledTimes(1);
  expect(globalThis.fetch).not.toHaveBeenCalled();
});
