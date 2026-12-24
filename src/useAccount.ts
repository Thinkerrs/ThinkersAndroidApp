import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { AppState } from 'react-native';
import { clearSession, logout, restoreSession, validateSession } from './auth';
import type { Session } from './auth';
import { ApiError, onSessionExpired } from './config';
import { disableAlerts } from './inboxAlerts';
import { connectThinkerSocket } from './socket';

type Account =
  | { kind: 'pending' }
  | { kind: 'blocked'; reason: 'offline' | 'unavailable' | 'device' | 'clear' }
  | { kind: 'login'; expired?: boolean }
  | { kind: 'active'; session: Session };

export function useAccount() {
  const [account, setAccount] = useState<Account>({ kind: 'pending' });
  const [checkFailed, setCheckFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const leaving = useRef(false);
  const [connection, setConnection] =
    useState<ReturnType<typeof connectThinkerSocket>>();

  const close = useCallback(
    async (session: Session | null, expired = false) => {
      if (leaving.current) return;
      leaving.current = true;
      setAccount({ kind: 'pending' });
      setCheckFailed(false);
      try {
        if (session) await disableAlerts(session.userId);
        if (expired) await clearSession();
        else await logout(session);
        setAccount({ kind: 'login', expired });
      } catch {
        setAccount({ kind: 'blocked', reason: 'clear' });
      } finally {
        leaving.current = false;
      }
    },
    [],
  );

  useEffect(() => {
    let active = true;
    async function restore() {
      try {
        const saved = await restoreSession();
        if (!active) return;
        if (!saved) {
          setAccount({ kind: 'login' });
          return;
        }
        await validateSession(saved);
        if (active) setAccount({ kind: 'active', session: saved });
      } catch (error) {
        if (!active) return;
        if (error instanceof ApiError && error.status === 401) {
          await close(null, true);
        } else {
          const reason =
            error instanceof ApiError
              ? error.status === 0
                ? 'offline'
                : 'unavailable'
              : 'device';
          setAccount({ kind: 'blocked', reason });
        }
      }
    }
    restore();
    return () => {
      active = false;
    };
  }, [attempt, close]);

  const session = account.kind === 'active' ? account.session : null;
  // Install the expiry handler before child screen effects issue requests.
  useLayoutEffect(() => {
    if (session)
      return onSessionExpired(session.token, () => {
        close(session, true);
      });
  }, [session, close]);

  const [recheck, setRecheck] = useState(0);
  useEffect(() => {
    if (!session) return;
    let active = true;
    let checking = false;
    const validate = async () => {
      if (checking || !active || leaving.current) return;
      checking = true;
      try {
        await validateSession(session);
        if (active) setCheckFailed(false);
      } catch (error) {
        if (!active) return;
        if (error instanceof ApiError && error.status === 401)
          await close(session, true);
        else setCheckFailed(true);
      } finally {
        checking = false;
      }
    };
    const listener = AppState.addEventListener('change', state => {
      if (state === 'active') validate();
    });
    const socket = connectThinkerSocket(session.token, session.userId);
    setConnection(socket);
    socket.on('connect_error', error => {
      if (/authentication|user identity|account not found/i.test(error.message))
        validate();
    });
    if (recheck) validate();
    return () => {
      active = false;
      listener.remove();
      socket.disconnect();
      setConnection(undefined);
    };
  }, [session, close, recheck]);

  const retry = () => {
    if (account.kind === 'active') {
      setRecheck(n => n + 1);
      return;
    }
    if (account.kind === 'blocked' && account.reason === 'clear') {
      close(null);
      return;
    }
    setAccount({ kind: 'pending' });
    setAttempt(n => n + 1);
  };
  return {
    account,
    connection,
    checkFailed,
    retry,
    signOut: () => close(session),
    signedIn: (next: Session) => {
      setRecheck(0);
      setAccount({ kind: 'active', session: next });
    },
  };
}
