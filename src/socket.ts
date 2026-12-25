import { io, Socket } from 'socket.io-client';
import { appConfig } from './config';

export function connectThinkerSocket(token: string, userId: string): Socket {
  return io(appConfig.socketUrl, {
    // Prefer a direct connection, but allow networks that reject WebSocket upgrades.
    transports: ['websocket', 'polling'],
    tryAllTransports: true,
    // The server requires the configured application origin for native connections.
    extraHeaders: { Origin: appConfig.webAppUrl },
    auth: { token },
    query: { userId },
    reconnection: true,
    reconnectionAttempts: Infinity,
    reconnectionDelay: 1000,
  });
}
