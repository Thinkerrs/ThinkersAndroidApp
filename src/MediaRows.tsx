import React, {
  createContext,
  useContext,
  useState,
  useLayoutEffect,
} from 'react';
import type { RemotePost } from './api';
import type { Browse } from './ImageViewer';
import { localPath } from './mediaAccess';
import { WindowRows } from './WindowRows';

export type PostFile = NonNullable<
  NonNullable<RemotePost['metadata']>['media']
>;
export function fileKind(file: PostFile, hint?: string) {
  const ext =
    (file.filename || '').split('?')[0].split('.').pop()?.toLowerCase() || '';
  const mime = file.mimetype?.toLowerCase().split(';')[0] || '';
  // Legacy rows sometimes label every non-video attachment "picture".
  if (
    ['pdf', 'doc', 'docx', 'ppt', 'pptx', 'xls', 'xlsx', 'csv', 'txt'].includes(
      ext,
    ) ||
    mime === 'application/pdf' ||
    /spreadsheet|officedocument|msword|ms-excel/.test(mime)
  )
    return 'document';
  if (['mp3', 'wav', 'm4a'].includes(ext) || mime.startsWith('audio/'))
    return 'audio';
  if (
    ['mp4', 'mov', 'webm', 'avi', 'mkv'].includes(ext) ||
    mime.startsWith('video/')
  )
    return 'video';
  if (ext === 'ogg') return 'audio';
  if (
    ['jpg', 'jpeg', 'png', 'webp', 'avif', 'gif', 'bmp'].includes(ext) ||
    mime.startsWith('image/')
  )
    return 'picture';
  if (hint === 'audio' || hint === 'video' || hint === 'small')
    return hint === 'audio' ? 'audio' : 'video';
  return 'document';
}

type Item = {
  id: string;
  path: string;
  kind: 'picture' | 'audio' | 'video' | 'small';
};
type Session = { anchor: string; current: string };
type RowMedia = {
  open: () => void;
  suspended: boolean;
  viewer?: {
    item: Item;
    original: boolean;
    browse?: Browse;
    close: () => void;
  };
};
export type MediaViewer = NonNullable<RowMedia['viewer']>;
const Context = createContext<RowMedia | undefined>(undefined);
export const useRowMedia = () => useContext(Context);

type Attachment = { file?: PostFile; hint?: string; small?: boolean };
type ListProps<T> = React.ComponentProps<typeof WindowRows<T>> & {
  attachment: (row: T) => Attachment;
};

// Build the sequence from the already filtered page(s), including rows outside
// the render window. Index by row identity, since two posts can share a file.
export function MediaRows<T>({ attachment, render, ...list }: ListProps<T>) {
  const [session, setSession] = useState<Session>();
  function entryFor(row: T, index: number): Item | undefined {
    const { file, hint, small } = attachment(row);
    if (!file?.filename) return;
    const canonical = localPath(file.filename);
    if (!canonical) return;
    const type = fileKind(file, hint);
    if (type === 'document') return;
    const id = JSON.stringify([list.rowKey(row, index), canonical]);
    return {
      id,
      path: file.filename,
      kind: type === 'video' && (small || hint === 'small') ? 'small' : type,
    };
  }
  // Avoid scanning offscreen attachments on every render of the feed or chat.
  const items: Item[] = [];
  if (session)
    list.rows.forEach((row, i) => {
      const entry = entryFor(row, i);
      if (entry) items.push(entry);
    });
  const index = session
    ? items.findIndex(item => item.id === session.current)
    : -1;
  const item = items[index];
  const active = !!item && items.some(entry => entry.id === session?.anchor);
  useLayoutEffect(() => {
    if (session && !active) setSession(undefined);
  }, [active, session]);

  function move(delta: -1 | 1) {
    if (!session) return;
    const next = items[index + delta];
    if (next) setSession({ ...session, current: next.id });
  }
  return (
    <WindowRows
      {...list}
      render={(row, i) => {
        const id = entryFor(row, i)?.id;
        if (!id) return render(row, i);
        const value: RowMedia = {
          open: () => setSession({ anchor: id, current: id }),
          suspended: active,
          viewer:
            active && session?.anchor === id
              ? {
                  item,
                  original: item.id === id,
                  browse:
                    items.length > 1
                      ? { index, count: items.length, move }
                      : undefined,
                  close: () => setSession(undefined),
                }
              : undefined,
        };
        return (
          <Context.Provider value={value}>{render(row, i)}</Context.Provider>
        );
      }}
    />
  );
}
