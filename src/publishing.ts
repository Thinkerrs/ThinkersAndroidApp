import { metric } from './diagnostics';
import {
  pick,
  types,
  isErrorWithCode,
  errorCodes,
  releaseLongTermAccess,
} from '@react-native-documents/picker';
import { Platform } from 'react-native';
import { apiRequest, appConfig, ApiError, withSession } from './config';
import type { Message, Publication, Published } from './api';

export const kinds = [
  'Text',
  'Image',
  'Video',
  'Audio',
  'Document',
  'Blog',
] as const;
export type Kind = (typeof kinds)[number];
export type MediaKind = Exclude<Kind, 'Text' | 'Blog'>;
export type Attachment = {
  uri: string;
  name: string;
  type: string;
  size: number;
  kind: MediaKind;
  temporary?: boolean;
};
export type Composition = {
  title: string;
  content: string;
  type: Kind;
  visibility: Publication['visibility'];
  file?: Attachment;
};
export const empty: Composition = {
  title: '',
  content: '',
  type: 'Text',
  visibility: 'Public',
};
export const audiences = [
  {
    value: 'Public',
    label: 'Public',
    action: 'Publish publicly',
    help: 'Anyone can see this post.',
  },
  {
    value: 'Friends/Followers',
    label: 'Friends/Followers',
    action: 'Publish to friends and followers',
    help: 'Only your friends and followers can see this post.',
  },
  {
    value: 'Lock',
    label: 'Only me',
    action: 'Publish privately',
    help: 'Only you can see this post.',
  },
] as const;
export type Limits = {
  uploads: { fileBytes: number; videoBytes: number };
  uploadFormats: Record<string, string[]>;
};
export async function getLimits() {
  const policy = await apiRequest<Limits>('/api/config/public');
  const { fileBytes, videoBytes } = policy?.uploads || {};
  if (
    ![fileBytes, videoBytes].every(n => Number.isSafeInteger(n) && n > 0) ||
    !policy?.uploadFormats ||
    typeof policy.uploadFormats !== 'object'
  )
    throw new Error('Invalid upload settings.');
  return policy;
}

export function wordCount(value: string) {
  return value.trim().split(/\s+/).filter(Boolean).length;
}
export function publicationError(item: Composition) {
  const title = item.title.trim();
  const content = item.content.trim();
  if (title.length > 150) return 'Use a title of 150 characters or fewer.';
  if (item.content.length > 100000) return 'Use 100,000 characters or fewer.';
  if (item.type === 'Blog') {
    if (!title) return 'Add a blog title.';
    const words = wordCount(content);
    if (words < 500 || words > 5000) return 'Blogs need 500 to 5,000 words.';
  }
  if (item.type === 'Text' && !title && !content)
    return 'Add a title or content.';
  if (
    item.type !== 'Text' &&
    item.type !== 'Blog' &&
    (!item.file || item.file.kind !== item.type)
  )
    return 'Select a file before publishing.';
  if (item.file && !title) return 'Add a title for this attachment.';
  return '';
}
export function postFields(item: Composition, userId: string): Publication {
  return {
    user_id: userId,
    title: item.title.trim(),
    content: item.content.trim(),
    visibility: item.visibility,
    type: item.type === 'Blog' ? 'Blog' : 'Post',
  };
}
export function formatSize(bytes: number) {
  const unit =
    bytes >= 1073741824
      ? 'GiB'
      : bytes >= 1048576
      ? 'MiB'
      : bytes >= 1024
      ? 'KiB'
      : 'B';
  const value =
    bytes / { GiB: 1073741824, MiB: 1048576, KiB: 1024, B: 1 }[unit];
  return (
    (Number.isInteger(value) ? String(value) : value.toFixed(1)) + ' ' + unit
  );
}
const pickerTypes: Record<MediaKind, string[]> = {
  Image: [types.images],
  Video: [types.video],
  Audio: [types.audio],
  Document: [types.pdf, types.pptx, types.docx, types.xlsx],
};
type Candidate = {
  uri: string;
  name: string | null;
  type: string | null;
  size: number | null;
};
export function validateAttachment(
  candidate: Candidate,
  mode: MediaKind | 'Blog',
  policy: Limits,
): Attachment {
  const { uri, size } = candidate;
  const name = candidate.name || '';
  if (
    !/^(?:content|file):\/\//.test(uri) ||
    !name.includes('.') ||
    /[/\\\r\n"\0]/.test(name)
  )
    throw new Error('Choose a local file with a valid name.');
  const ext = name.split('.').pop()!.toLowerCase();
  const accepted = policy.uploadFormats[ext];
  if (!Array.isArray(accepted) || !accepted.length)
    throw new Error('This format is unavailable. Choose another file.');
  const declared = candidate.type?.toLowerCase().split(';')[0];
  const type =
    declared && declared !== 'application/octet-stream'
      ? declared
      : accepted[0];
  if (!accepted.includes(type))
    throw new Error('The file type and extension do not match.');
  const kind: MediaKind = type.startsWith('image/')
    ? 'Image'
    : type.startsWith('video/')
    ? 'Video'
    : type.startsWith('audio/')
    ? 'Audio'
    : 'Document';
  if (mode !== 'Blog' && mode !== kind)
    throw new Error('Choose a file for the selected type.');
  if (size == null || !Number.isSafeInteger(size) || size <= 0)
    throw new Error('Choose a non-empty file with a known size.');
  const maximum =
    kind === 'Video' ? policy.uploads.videoBytes : policy.uploads.fileBytes;
  if (size > maximum)
    throw new Error('Choose a file up to ' + formatSize(maximum) + '.');
  return { uri, name, type, size, kind };
}

export async function releaseFile(uri: string) {
  if (Platform.OS === 'android' && uri.startsWith('content://')) {
    try {
      await releaseLongTermAccess([uri]);
    } catch {
      /* A provider may already have released this URI. */
    }
  }
}
export async function chooseFile(
  mode: MediaKind | 'Blog',
  policy: Limits,
  release: (uri: string) => void,
) {
  try {
    const [file] = await pick({
      mode: 'open',
      requestLongTermAccess: true,
      allowMultiSelection: false,
      type:
        mode === 'Blog' ? Object.values(pickerTypes).flat() : pickerTypes[mode],
    });
    if (!file) return;
    try {
      const selected = validateAttachment(file, mode, policy);
      if (file.bookmarkStatus === 'error') selected.temporary = true;
      return selected;
    } catch (error) {
      release(file.uri);
      throw error;
    }
  } catch (error) {
    if (isErrorWithCode(error) && error.code === errorCodes.OPERATION_CANCELED)
      return;
    throw error;
  }
}

export type Progress = { bytes: number; total: number };
export class Cancelled extends Error {}
const contentTypes = {
  Image: 'picture',
  Video: 'video',
  Audio: 'audio',
  Document: 'document',
};

// Native FormData streams the URI. Do not read the file into the JS heap.
// Keep the session observer captured at request start, just like JSON calls.
export function uploadPost(
  token: string,
  data: Publication,
  file: Attachment,
  signal: AbortSignal,
  progress: (value: Progress) => void,
) {
  return uploadForm<Published>(
    token,
    '/api/post',
    { ...data, contentType: contentTypes[file.kind] },
    'media',
    file,
    signal,
    progress,
    result => result.status === 'success',
  );
}

export async function chooseMessageFile() {
  const limits = await getLimits();
  try {
    const [file] = await pick({
      type: Object.values(pickerTypes).flat(),
      allowMultiSelection: false,
    });
    if (file) return validateAttachment(file, 'Blog', limits);
  } catch (error) {
    if (isErrorWithCode(error) && error.code === errorCodes.OPERATION_CANCELED)
      return;
    throw error;
  }
}
export function uploadMessage(
  token: string,
  sender: string,
  receiver: string,
  file: Attachment,
  signal: AbortSignal,
  progress: (value: Progress) => void,
) {
  return uploadForm<Message & { success: boolean; message?: string }>(
    token,
    '/uploads',
    { sender, receiver },
    'file',
    file,
    signal,
    progress,
    result =>
      result.success === true &&
      result.sender === sender &&
      result.receiver === receiver &&
      !!result.fileUrl,
  );
}
function uploadForm<T extends { message?: string }>(
  token: string,
  path: string,
  data: Record<string, string>,
  field: string,
  file: Attachment,
  signal: AbortSignal,
  progress: (value: Progress) => void,
  confirmed: (result: T) => boolean,
) {
  return withSession<T>(
    token,
    () =>
      new Promise<T>((resolve, reject) => {
        const body = new FormData();
        for (const [key, value] of Object.entries(data))
          body.append(key, value);
        body.append(field, {
          uri: file.uri,
          name: file.name,
          type: file.type,
        } as unknown as Blob);
        const xhr = new XMLHttpRequest();
        let finished = false;
        const finish = (result: T | Error) => {
          if (finished) return;
          finished = true;
          signal.removeEventListener('abort', cancel);
          if (result instanceof Error) {
            if (!(result instanceof Cancelled)) metric('write');
            reject(result);
          } else resolve(result);
        };
        function cancel() {
          finish(new Cancelled('Upload cancelled.'));
          xhr.abort();
        }
        if (signal.aborted) {
          finish(new Cancelled('Upload cancelled.'));
          return;
        }
        xhr.open('POST', appConfig.apiBaseUrl + path);
        xhr.setRequestHeader('Accept', 'application/json');
        xhr.setRequestHeader('Authorization', 'Bearer ' + token);
        xhr.timeout = 30 * 60 * 1000;
        xhr.upload.onprogress = event => {
          if (!finished)
            progress({
              bytes: Math.min(
                event.loaded,
                event.total > 0 ? event.total : file.size,
              ),
              total: event.total > 0 ? event.total : file.size,
            });
        };
        xhr.onload = () => {
          if (finished) return;
          let result: T | undefined;
          try {
            result = JSON.parse(xhr.responseText);
          } catch {
            /* Some proxies return HTML on an upload failure. */
          }
          if (xhr.status < 200 || xhr.status >= 300) {
            finish(
              new ApiError(
                result?.message ||
                  (xhr.status === 413
                    ? 'This upload exceeds the server limit. Choose a smaller file.'
                    : 'Upload failed. Please try again.'),
                xhr.status,
              ),
            );
          } else if (!result || !confirmed(result)) {
            finish(
              new Error(
                result?.message ||
                  (field === 'file'
                    ? 'Check the conversation before retrying.'
                    : 'Publication was not confirmed. Check Home before retrying.'),
              ),
            );
          } else finish(result);
        };
        xhr.onerror = () =>
          finish(
            new Error(
              'Unable to upload. Check your connection or reselect the file, then try again.',
            ),
          );
        xhr.ontimeout = () =>
          finish(
            new Error(
              field === 'file'
                ? 'Upload timed out. Check the conversation before retrying.'
                : 'Upload timed out. Check Home before retrying.',
            ),
          );
        xhr.onabort = () => finish(new Cancelled('Upload cancelled.'));
        signal.addEventListener('abort', cancel);
        try {
          xhr.send(body);
        } catch {
          finish(new Error('Unable to read the file. Select it again.'));
        }
      }),
  );
}
