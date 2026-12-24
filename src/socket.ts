import { io, Socket } from 'socket.io-client';
import { appConfig } from './config';

export function connectThinkerSocket(token: string, userId: string): Socket {
  return io(appConfig.socketUrl, {
    transports: ['websocket'],
    // The server requires the configured application origin for native connections.
    extraHeaders: { Origin: appConfig.webAppUrl },
    auth: { token },
    query: { userId },
    reconnection: true,
    reconnectionAttempts: Infinity,
    reconnectionDelay: 1000,
  });
}
