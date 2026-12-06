import { apiEndpoint } from '../config/apiEndpoint';
import type { DocumentItem } from '../types';

export async function getSecureDownloadUrl(
  storagePathOrDoc: string | DocumentItem,
): Promise<string> {
  const target =
    typeof storagePathOrDoc === 'string'
      ? storagePathOrDoc
      : storagePathOrDoc?.id || storagePathOrDoc?.fileName || '';
  if (!target) return '';
  if (/^https?:\/\//i.test(target)) return target;
  return apiEndpoint(`/api/vault/documents/${encodeURIComponent(target)}/download`);
}
