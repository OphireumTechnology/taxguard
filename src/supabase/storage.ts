import { vaultService } from '../services/vaultService';

/**
 * Secure document download. The browser never signs storage URLs and never receives one: the server vault authorizes the
 * request (signed-in session, client and tenant scope, staff assignment, completed malware scan), compares the stored file
 * with the checksum of its upload and sends exactly those bytes
 * (POST /api/vault/clients/:clientId/documents/:documentId/versions/:version/download).
 * Any refusal is raised to the caller; there is no local substitute.
 */
export async function getSecureDownload(document: { id: string; clientId: string; version: number }): Promise<Blob> {
  if (!document?.id || !document.clientId || !Number.isInteger(document.version)) throw new Error('DOCUMENT_REFERENCE_INVALID');
  return vaultService.download(document.clientId, document.id, document.version);
}
