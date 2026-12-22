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
  if (filename.startsWith('/uploads/')) return `${appConfig.mediaUrl}${filename}`;
  return `${appConfig.mediaUrl}/uploads/${filename.replace(/^\/+/, '')}`;
}

export async function apiRequest<T>(path: string, options: RequestInit = {}): Promise<T> {
  const isMultipart = typeof FormData !== 'undefined' && options.body instanceof FormData;
  const response = await fetch(`${appConfig.apiBaseUrl}${path}`, {
    ...options,
    headers: {
      Accept: 'application/json',
      ...(isMultipart ? {} : {'Content-Type': 'application/json'}),
      ...(options.headers || {}),
    },
  });

  if (!response.ok) {
    let message = `ThinkerSocial API request failed: ${response.status}`;
    try {
      const error = (await response.json()) as {message?: string};
      if (error.message) message = error.message;
    } catch {
      // Preserve the HTTP status when the server does not return JSON.
    }
    const apiError = new Error(message) as Error & {status?: number};
    apiError.status = response.status;
    throw apiError;
  }

  if (response.status === 204) return undefined as T;
  const text = await response.text();
  return (text ? JSON.parse(text) : undefined) as T;
}

export function authenticatedRequest<T>(path: string, token: string, options: RequestInit = {}) {
  return apiRequest<T>(path, {
    ...options,
    headers: {
      ...(options.headers || {}),
      Authorization: `Bearer ${token}`,
    },
  });
}

