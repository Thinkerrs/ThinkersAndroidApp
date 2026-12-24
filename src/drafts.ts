import AsyncStorage from '@react-native-async-storage/async-storage';
import { audiences, empty, kinds } from './publishing';
import type { Attachment, Composition } from './publishing';

export type Draft = Composition & { id: string; updated: number };
function key(userId: string) {
  if (!userId) throw new Error('Sign in again before accessing drafts.');
  return '@thinkersocial/drafts/' + userId;
}
function attachment(value: unknown): Attachment | undefined {
  if (value == null) return;
  const item = value as Attachment;
  if (
    !['Image', 'Video', 'Audio', 'Document'].includes(item.kind) ||
    typeof item.uri !== 'string' ||
    (!item.uri.startsWith('content://') && !item.uri.startsWith('file://')) ||
    typeof item.name !== 'string' ||
    typeof item.type !== 'string' ||
    !Number.isSafeInteger(item.size) ||
    item.size <= 0
  )
    throw new Error('Invalid draft attachment');
  return {
    uri: item.uri,
    kind: item.kind,
    type: item.type,
    name: item.name,
    size: item.size,
    temporary: item.temporary === true,
  };
}
export async function readDrafts(userId: string): Promise<Draft[]> {
  const value = await AsyncStorage.getItem(key(userId));
  if (value == null) return [];
  const decoded = JSON.parse(value);
  if (!Array.isArray(decoded)) throw Error('Invalid draft list.');
  // Build 10 stored only title, content and type. Keep every existing draft.
  const ids = new Set<string>();
  return decoded
    .map((row, index) => {
      if (
        !row ||
        typeof row.content !== 'string' ||
        typeof row.title !== 'string' ||
        !kinds.includes(row.type)
      )
        throw Error('Invalid draft.');
      const id =
        typeof row.id === 'string' && row.id ? row.id : 'legacy-' + index;
      const visibility = audiences.find(
        item => item.value === row.visibility,
      )?.value;
      if (ids.has(id) || (row.visibility != null && !visibility))
        throw Error('Unable to restore draft settings.');
      ids.add(id);
      const file = attachment(row.file);
      if (file && row.type !== 'Blog' && file.kind !== row.type)
        throw Error('Unexpected attachment type.');
      return {
        id,
        title: row.title,
        content: row.content,
        type: row.type,
        visibility: visibility ?? empty.visibility,
        file,
        updated: Number.isSafeInteger(row.updated) ? row.updated : 0,
      };
    })
    .sort((a, b) => b.updated - a.updated);
}
export async function writeDrafts(userId: string, items: Draft[]) {
  await AsyncStorage.setItem(key(userId), JSON.stringify(items));
}
