import type { DocumentItem } from '../types';
import { getStoredToken } from '../services/api';

export async function getSecureDownloadUrl(docItem: DocumentItem): Promise<string> {
  const token = getStoredToken();
  const res = await fetch(`/api/vault/documents/${encodeURIComponent(docItem.id)}/download`, {
    headers: token ? { Authorization: `Bearer ${token}`, 'x-session-token': token } : {},
  });
  if (!res.ok) {
    throw new Error('Document download authorization was denied or vault storage is offline.');
  }
  const data = await res.json();
  if (!data?.url) {
    throw new Error('Signed download URL unavailable.');
  }
  return data.url;
}
