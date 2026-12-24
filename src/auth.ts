import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Keychain from 'react-native-keychain';
import { apiRequest, ApiError, authenticatedRequest } from './config';

const LEGACY_KEY = '@thinkersocial/session';
const service = 'com.thinkersocial.mobile.session';
export type AuthUser = {
  userId: string;
  username: string;
  role: 'Socializer' | 'Researcher' | 'Investor';
};
export type Session = AuthUser & {
  token: string;
  profilePicture?: string | null;
};
type LoginResponse = {
  status: string;
  message?: string;
  user_id: string;
  username: string;
  user_role: AuthUser['role'];
  token: string;
  termsReacceptanceRequired?: boolean;
};

function valid(value: unknown): value is Session {
  if (!value || typeof value !== 'object') return false;
  const s = value as Session;
  return (
    [s.userId, s.token, s.username].every(
      v => typeof v === 'string' && v.trim().length > 0,
    ) && ['Socializer', 'Researcher', 'Investor'].includes(s.role)
  );
}
function parse(raw: string) {
  try {
    const data: unknown = JSON.parse(raw);
    return valid(data) ? data : null;
  } catch {
    return null;
  }
}
async function persist(session: Session) {
  const saved = await Keychain.setGenericPassword(
    session.userId,
    JSON.stringify(session),
    {
      service,
      accessible: Keychain.ACCESSIBLE.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
      storage: Keychain.STORAGE_TYPE.AES_GCM_NO_AUTH,
    },
  );
  if (!saved) throw new Error('Unable to protect this session on your device.');
}

export async function login(
  identifier: string,
  password: string,
): Promise<Session | { pendingTerms: Session }> {
  const result = await apiRequest<LoginResponse>('/api/login', {
    method: 'POST',
    body: JSON.stringify({ identifier, password }),
  });
  const session = {
    token: result?.token,
    userId: result?.user_id,
    username: result?.username,
    role: result?.user_role,
  };
  if (result?.status !== 'success' || !valid(session))
    throw new Error('Sign-in could not be verified.');
  // Keep a provisional login out of storage and the signed-in navigation stack.
  if (result.termsReacceptanceRequired) return { pendingTerms: session };
  return saveLogin(session);
}

async function saveLogin(session: Session) {
  await persist(session);
  await AsyncStorage.removeItem(LEGACY_KEY);
  return session;
}

export async function acceptTerms(session: Session) {
  const result = await authenticatedRequest<{ status: string }>(
    '/api/accept-terms',
    session.token,
    { method: 'POST', body: '{}' },
  );
  if (result?.status !== 'success')
    throw Error('Could not confirm acceptance. Please retry.');
  return saveLogin(session);
}

export function declineTerms(session: Session) {
  // The provisional token never became an active device session.
  return authenticatedRequest('/api/logout', session.token, {
    method: 'POST',
    body: JSON.stringify({ user_id: session.userId }),
  }).catch(() => undefined);
}

// A background job must never migrate, delete or replace a foreground login.
export async function readProtectedSession() {
  const saved = await Keychain.getGenericPassword({ service });
  if (!saved) return null;
  const session = parse(saved.password);
  return session && saved.username === session.userId ? session : null;
}

export async function restoreSession(): Promise<Session | null> {
  const saved = await Keychain.getGenericPassword({ service });
  if (saved) {
    // A previous migration may have stopped after the protected write.
    await AsyncStorage.removeItem(LEGACY_KEY);
    const session = parse(saved.password);
    if (session && saved.username === session.userId) return session;
    await clearSession();
    return null;
  }
  const raw = await AsyncStorage.getItem(LEGACY_KEY);
  if (raw === null) return null;
  const legacy = parse(raw);
  if (legacy) await persist(legacy);
  // Leave a valid original available for retry only if the secure write failed.
  await AsyncStorage.removeItem(LEGACY_KEY);
  return legacy;
}

export async function clearSession() {
  // Never fall back to an old session after a secure credential is removed.
  await AsyncStorage.removeItem(LEGACY_KEY);
  if (!(await Keychain.resetGenericPassword({ service }))) {
    if (await Keychain.getGenericPassword({ service }))
      throw new Error('Unable to clear saved login.');
  }
}

export async function validateSession(session: Session) {
  const result = await apiRequest<{ status: string }>('/api/session', {
    headers: { Authorization: 'Bearer ' + session.token },
  });
  if (result?.status !== 'success')
    throw new ApiError('Session validation is temporarily unavailable.', 503);
}

export async function logout(session: Session | null): Promise<void> {
  // Local logout is independent of the remote presence update.
  if (session) {
    apiRequest('/api/logout', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + session.token },
      body: JSON.stringify({ user_id: session.userId }),
    }).catch(() => undefined);
  }
  await clearSession();
}
