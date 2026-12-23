import {
  pick,
  types,
  isErrorWithCode,
  errorCodes,
} from '@react-native-documents/picker';
import { launchImageLibrary } from 'react-native-image-picker';
import { authenticatedRequest } from './config';
import { uploadProfileAsset } from './api';
export type AssetType =
  | 'entityLogo'
  | 'companyLogo'
  | 'pitchDeck'
  | 'projection';
export const isAsset = (key: string): key is AssetType =>
  ['entityLogo', 'companyLogo', 'pitchDeck', 'projection'].includes(key);
const MB = 1024 * 1024;
const images: Record<string, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  gif: 'image/gif',
  webp: 'image/webp',
};
const documents: Record<string, string> = {
  pdf: 'application/pdf',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
};
type Selection = {
  uri: string;
  name: string;
  type?: string | null;
  size?: number | null;
};
export function checkedFile(file: Selection, kind: AssetType | 'avatar') {
  const ext = file.name.split('.').pop()?.toLowerCase() || '';
  const expected =
    kind === 'pitchDeck' ? 'pdf' : kind === 'projection' ? 'xlsx' : undefined;
  const limit = expected ? 20 : 5;
  const mime = expected
    ? ext === expected
      ? documents[ext]
      : undefined
    : images[ext];
  if (
    !file.name.includes('.') ||
    !mime ||
    typeof mime !== 'string' ||
    (file.type &&
      file.type !== 'application/octet-stream' &&
      file.type !== mime)
  ) {
    throw new Error(
      expected
        ? 'Select a ' + expected.toUpperCase() + ' file.'
        : 'Select a JPG, PNG, GIF or WebP image.',
    );
  }
  if (file.size != null && (file.size <= 0 || file.size > limit * MB))
    throw new Error('Select a non-empty file up to ' + limit + ' MB.');
  return { uri: file.uri, name: file.name, type: mime };
}
export async function choosePhoto(
  kind: 'entityLogo' | 'companyLogo' | 'avatar',
) {
  const result = await launchImageLibrary({
    mediaType: 'photo',
    selectionLimit: 1,
  });
  if (result.didCancel) return;
  if (result.errorCode)
    throw new Error('The image picker could not open this image.');
  const asset = result.assets?.[0];
  if (!asset?.uri) return;
  const extension =
    Object.keys(images).find(key => images[key] === asset.type) || 'jpg';
  return checkedFile(
    {
      uri: asset.uri,
      name: asset.fileName || 'profile.' + extension,
      type: asset.type,
      size: asset.fileSize,
    },
    kind,
  );
}
export function assetUrl(value: string) {
  return /^\/uploads\/profile-assets\/[\w-][\w.-]*\.(?:pdf|xlsx|png|jpe?g|gif|webp)(?:\?mediaToken=[\w.-]+)?$/i.test(
    value,
  );
}
export async function chooseAttachment(token: string, kind: AssetType) {
  let file;
  if (kind === 'pitchDeck' || kind === 'projection') {
    try {
      const [document] = await pick({
        type: [kind === 'pitchDeck' ? types.pdf : types.xlsx],
        allowMultiSelection: false,
      });
      if (!document) return;
      file = checkedFile({ ...document, name: document.name || '' }, kind);
    } catch (error) {
      if (
        isErrorWithCode(error) &&
        error.code === errorCodes.OPERATION_CANCELED
      )
        return;
      throw error;
    }
  } else file = await choosePhoto(kind);
  if (!file) return;
  const result = await uploadProfileAsset(token, file, kind);
  if (result?.status !== 'success' || !result.url || !assetUrl(result.url))
    throw new Error('The attachment was not confirmed. Please try again.');
  return result.url;
}
export async function freshAsset(token: string, value: string) {
  if (!assetUrl(value)) throw new Error('Invalid attachment');
  const path = value.split('?')[0];
  const result = await authenticatedRequest<{ url: string }>(
    '/api/media/authorize',
    token,
    { method: 'POST', body: JSON.stringify({ path }) },
  );
  if (
    !result.url ||
    !assetUrl(result.url) ||
    !result.url.startsWith(path + '?mediaToken=')
  )
    throw new Error('Attachment unavailable');
  return result.url;
}
