export async function getSecureDownloadUrl(
  storageKeyOrDoc: string | { id?: string; documentId?: string; storageKey?: string; [key: string]: any }
): Promise<string> {
  const key =
    typeof storageKeyOrDoc === 'string'
      ? storageKeyOrDoc
      : storageKeyOrDoc.storageKey || storageKeyOrDoc.documentId || storageKeyOrDoc.id || '';
  return `/api/documents/${encodeURIComponent(key)}/download`;
}
