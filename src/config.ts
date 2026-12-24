import {measure} from './diagnostics';
/**
 * Production endpoints inherited from ThinkersNewApp/.env.production.
 * Keep these values in one place so Android and iOS can share the same API contract.
 */
export const appConfig = {
  appName: 'ThinkerSocial',
  webAppUrl: 'https://app.thinkersocial.com',
  apiBaseUrl: 'https://api.thinkersocial.com',
  socketUrl: 'https://api.thinkersocial.com',
  mediaUrl: 'https://api.thinkersocial.com',
} as const;

export function mediaUrl(filename: string) {
  if (!filename) return '';
  if (/^https?:\/\//i.test(filename)) return filename;
  if (filename.startsWith('/uploads/'))
    return `${appConfig.mediaUrl}${filename}`;
  return `${appConfig.mediaUrl}/uploads/${filename.replace(/^\/+/, '')}`;
}

export class ApiError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
    this.name = 'ApiError';
  }
}

// Capture the observer when a request starts. A late response from an
// earlier login must never sign out a newer session, even for the same user.
type ExpiryObserver = { token: string; expire: () => void };
let currentSession: ExpiryObserver | undefined;
export function onSessionExpired(token: string, expire: () => void) {
  const observer = { token, expire };
  currentSession = observer;
  return () => {
    if (currentSession === observer) currentSession = undefined;
  };
}

export async function apiRequest<T>(
  path: string,
  options: RequestInit = {},
): Promise<T> {
  const method = options.method?.toUpperCase() || 'GET';
  return measure('network', () => sendRequest<T>(path, options),
    method !== 'GET' && method !== 'HEAD' && !['/api/profile','/api/media/authorize'].includes(method === 'POST' ? path : ''));
}

async function sendRequest<T>(path:string, options:RequestInit): Promise<T> {
  const isMultipart =
    typeof FormData !== 'undefined' && options.body instanceof FormData;
  const controller = options.signal ? null : new AbortController();
  const timeout = controller
    ? setTimeout(() => controller.abort(), isMultipart ? 120000 : 30000)
    : null;
  try {
    const response = await fetch(`${appConfig.apiBaseUrl}${path}`, {
      ...options,
      signal: options.signal || controller?.signal,
      headers: {
        Accept: 'application/json',
        ...(isMultipart ? {} : { 'Content-Type': 'application/json' }),
        ...(options.headers || {}),
      },
    });
    if (!response.ok) {
      let message = 'ThinkerSocial could not complete this request.';
      try {
        const error = (await response.json()) as { message?: string };
        if (error?.message) message = error.message;
      } catch {
        /* Non-JSON gateway failures still carry a useful HTTP status. */
      }
      throw new ApiError(message, response.status);
    }
    if (response.status === 204) return undefined as T;
    const text = await response.text();
    return (text ? JSON.parse(text) : undefined) as T;
  } catch (error) {
    if (error instanceof ApiError) throw error;
    if (error instanceof SyntaxError)
      throw new ApiError('Unexpected response from ThinkerSocial.', 502);
    throw new ApiError(
      controller?.signal.aborted
        ? 'The request timed out.'
        : 'Unable to connect. Check your internet connection.',
      0,
    );
  } finally {
    if (timeout !== null) clearTimeout(timeout);
  }
}

export async function authenticatedRequest<T>(
  path: string,
  token: string,
  options: RequestInit = {},
): Promise<T> {
  return withSession(token, () =>
    apiRequest<T>(path, {
      ...options,
      headers: { ...(options.headers || {}), Authorization: `Bearer ${token}` },
    }),
  );
}

// Fetch and upload requests must expire only the session that started them.
export async function withSession<T>(
  token: string,
  send: () => Promise<T>,
): Promise<T> {
  const observer = currentSession;
  try {
    const data = await send();
    const envelope = data as
      | { profileLocked?: string; status?: string; message?: string }
      | undefined;
    if (envelope?.profileLocked)
      throw new ApiError('This profile section is private.', 403);
    if (envelope?.status === 'error')
      throw new ApiError(envelope.message || 'Request was not accepted.', 400);
    return data;
  } catch (error) {
    if (
      error instanceof ApiError &&
      error.status === 401 &&
      observer &&
      observer === currentSession &&
      observer.token === token
    ) {
      currentSession = undefined;
      observer.expire();
    }
    throw error;
  }
}
