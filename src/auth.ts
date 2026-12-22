import AsyncStorage from '@react-native-async-storage/async-storage';
import {apiRequest} from './config';

const SESSION_KEY = '@thinkersocial/session';

export type AuthUser = {
  userId: string;
  username: string;
  role: 'Socializer' | 'Researcher' | 'Investor';
};

export type Session = AuthUser & {token: string; profilePicture?: string | null};

type LoginResponse = {
  status: string;
  message?: string;
  user_id: string;
  username: string;
  user_role: AuthUser['role'];
  token: string;
  termsReacceptanceRequired?: boolean;
};

export class ApiError extends Error {
  status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

export async function login(identifier: string, password: string): Promise<Session> {
  const response = await apiRequest<LoginResponse>('/api/login', {
    method: 'POST',
    body: JSON.stringify({identifier, password}),
  });

  const session: Session = {
    token: response.token,
    userId: response.user_id,
    username: response.username,
    role: response.user_role,
  };
  await AsyncStorage.setItem(SESSION_KEY, JSON.stringify(session));
  return session;
}

export async function restoreSession(): Promise<Session | null> {
  const raw = await AsyncStorage.getItem(SESSION_KEY);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as Session;
  } catch {
    await AsyncStorage.removeItem(SESSION_KEY);
    return null;
  }
}

export async function logout(session: Session | null): Promise<void> {
  try {
    if (session) {
      await apiRequest('/api/logout', {
        method: 'POST',
        headers: {Authorization: `Bearer ${session.token}`},
        body: JSON.stringify({user_id: session.userId}),
      });
    }
  } finally {
    await AsyncStorage.removeItem(SESSION_KEY);
  }
}
