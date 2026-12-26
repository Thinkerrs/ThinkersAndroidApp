import { metric } from './diagnostics';
import type { Socket } from 'socket.io-client';
import { sendMessage } from './api';
import type { Message } from './api';
import { messageKey } from './LiveInbox';

export function mergeMessages(...groups: Message[][]) {
  const result: Message[] = [];
  const positions = new Map<string, number>();
  for (const row of groups.flat()) {
    const id = messageKey(row);
    const index = id ? positions.get(id) : undefined;
    if (index === undefined) {
      if (id) positions.set(id, result.length);
      result.push(row);
    } else {
      const old = result[index];
      result[index] = { ...old, ...row, isRead: old.isRead || row.isRead };
    }
  }
  return result;
}

export const profileUrl = (id: string) =>
  'https://thinkersocial.com/home?menu=profile&profileId=' +
  encodeURIComponent(id);
export function sharedProfile(url: string) {
  return /^https:\/\/(?:(?:app|www)\.)?thinkersocial\.com\/home\?menu=profile&profileId=([a-z0-9_-]{1,80})$/i.exec(
    url,
  )?.[1];
}
export const messageLimit = 5000;
export function shareText(id: string, caption: string) {
  return [caption.trim(), profileUrl(id)].filter(Boolean).join('\n');
}

// The REST route stores text but does not broadcast it. Use it only when
// disconnected before submission. A lost acknowledgement is not a safe retry.
export async function deliver(
  socket: Socket | undefined,
  token: string,
  sender: string,
  receiver: string,
  text: string,
): Promise<Message> {
  if (!text.trim() || text.length > messageLimit)
    throw Error('Enter a message of up to 5,000 characters.');
  if (!socket?.connected) {
    const result = await sendMessage(token, sender, receiver, text);
    if (result?.status !== 'success')
      throw Error(result?.message || 'Delivery was not confirmed.');
    return {
      sender,
      receiver,
      text,
      timestamp: new Date().toISOString(),
      isRead: false,
    };
  }
  return new Promise<Message>((resolve, reject) => {
    let finished = false;
    const timer = setTimeout(
      () =>
        finish(
          undefined,
          'Delivery is uncertain. Refresh the conversation before retrying.',
        ),
      15000,
    );
    function finish(row?: Message, error?: string) {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      socket!.off('newMessage', echo);
      if (row) resolve(row);
      else {
        metric('write');
        reject(Error(error || 'Delivery was not confirmed.'));
      }
    }
    function matches(row?: Message) {
      return (
        row?.sender === sender &&
        row?.receiver === receiver &&
        row?.text === text
      );
    }
    function echo(row: Message) {
      if (matches(row)) finish(row);
    }
    socket.on('newMessage', echo);
    try {
      socket.emit(
        'sendMessage',
        { sender, receiver, text },
        (reply: { status?: string; message?: Message | string }) => {
          const row = reply?.message;
          if (
            reply?.status === 'success' &&
            typeof row === 'object' &&
            matches(row)
          )
            finish(row);
          else finish(undefined, typeof row === 'string' ? row : undefined);
        },
      );
    } catch {
      finish();
    }
  });
}
