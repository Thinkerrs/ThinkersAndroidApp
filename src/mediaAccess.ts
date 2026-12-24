import { toByteArray } from 'base64-js';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { ApiError, appConfig, authenticatedRequest, mediaUrl } from './config';

// Only send canonical local upload paths to the authorization service.
// An existing signed query is never forwarded as part of a refresh request.
export function localPath(value: string) {
  const path = mediaUrl(value).split('?')[0];
  if (!path.startsWith(appConfig.mediaUrl + '/uploads/')) return;
  const relative = path.slice(appConfig.mediaUrl.length);
  return /^\/uploads\/(?:profile-assets\/|profile-images\/)?[\w-][\w.-]*$/.test(
    relative,
  )
    ? relative
    : undefined;
}
const pending = new Map<string, Promise<string>>();
export function authorizeMedia(token: string, value: string) {
  const path = localPath(value);
  if (!path) return Promise.reject(new Error('Invalid attachment.'));
  const key = token + '\n' + path;
  let request = pending.get(key);
  if (!request) {
    request = authenticatedRequest<{ url?: string }>(
      '/api/media/authorize',
      token,
      { method: 'POST', body: JSON.stringify({ path }) },
    )
      .then(result => {
        const url = result?.url;
        if (
          !url ||
          !url.startsWith(path + '?mediaToken=') ||
          !/^\?mediaToken=[\w.-]+$/.test(url.slice(path.length))
        )
          throw new Error('Media access could not be confirmed.');
        return url;
      })
      .finally(() => pending.delete(key));
    pending.set(key, request);
  }
  return request;
}

// Expiry is a refresh hint only. The server always decides authorization.
// Opaque links can still renew once on a native Image or Video load error.
export function expiresAt(uri: string) {
  const part = uri.match(/[?&]mediaToken=[\w-]+\.([\w-]+)\./)?.[1];
  if (!part || part.length > 4096) return;
  try {
    const base64 = part.replace(/-/g, '+').replace(/_/g, '/');
    const decoded = String.fromCharCode(
      ...toByteArray(base64.padEnd(Math.ceil(base64.length / 4) * 4, '=')),
    );
    const exp = JSON.parse(decoded).exp;
    if (Number.isSafeInteger(exp) && exp > 0) return exp * 1000;
  } catch {
    /* A provider can return opaque tokens. */
  }
}

type State = { uri: string; problem?: string; busy?: boolean };
export function useMediaAccess(token: string, value: string) {
  const [state, setState] = useState<State>({ uri: mediaUrl(value) });
  const { uri, busy, problem } = state;
  const mounted = useRef(true);
  const loading = useRef(false);
  const attempted = useRef(false);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const refresh = useCallback(async () => {
    if (!mounted.current || loading.current) return;
    loading.current = true;
    attempted.current = true;
    setState({ uri: '', busy: true });
    try {
      const next = mediaUrl(await authorizeMedia(token, value));
      if (!mounted.current) return;
      if ((expiresAt(next) ?? Infinity) <= Date.now())
        throw Error('Expired media.');
      setState({ uri: next });
      return next;
    } catch (error) {
      if (mounted.current) {
        const denied =
          error instanceof ApiError && [403, 404].includes(error.status);
        setState({
          uri: '',
          problem: denied
            ? 'This attachment is no longer available.'
            : 'Unable to load this attachment.',
        });
      }
    } finally {
      loading.current = false;
    }
  }, [token, value]);
  const failed = useCallback(() => {
    if (!mounted.current || loading.current) return;
    if (!attempted.current && localPath(value)) refresh();
    else setState({ uri: '', problem: 'Unable to display this attachment.' });
  }, [value, refresh]);
  useEffect(() => {
    const expiry = expiresAt(uri);
    if (!expiry || !localPath(uri)) return;
    // Never reschedule a tight loop for a short-lived or identical response.
    const delay = expiry - Date.now();
    if (delay <= 0) {
      refresh();
      return;
    }
    const timer = setTimeout(
      () => refresh(),
      Math.min(2147483647, Math.max(1, delay - (delay > 60000 ? 30000 : 0))),
    );
    const listener = AppState.addEventListener('change', mode => {
      if (mode === 'active' && Date.now() >= expiry) refresh();
    });
    return () => {
      clearTimeout(timer);
      listener.remove();
    };
  }, [uri, refresh]);
  // Do not mount even a cached image or player with a known expired URL.
  const expired = (expiresAt(uri) ?? Infinity) <= Date.now();
  return {
    uri: expired ? '' : uri,
    busy: busy || expired,
    problem,
    failed,
    refresh,
  };
}
