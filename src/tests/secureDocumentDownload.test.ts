import fs from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearStoredToken, setStoredToken } from '../services/api';
import { vaultMessage, vaultService } from '../services/vaultService';
import { getSecureDownload } from '../supabase/storage';

// Client document downloads go through the server vault: it authorizes the request, compares the stored file with the
// checksum of its upload and answers with exactly those bytes. There is no storage link that could later give another
// file, and a refusal never produces a substitute. Synthetic values; fetch is stubbed.
const calls: Array<{ url: string; method: string; auth: string | null; cache?: string }> = [];
const serve = (status: number, body: BodyInit, type = 'application/json', during?: () => void) => vi.stubGlobal('fetch', vi.fn(async (input: string, init: RequestInit = {}) => {
  calls.push({ url: String(input), method: init.method || 'GET', auth: new Headers(init.headers).get('Authorization'), cache: init.cache }); during?.();
  return new Response(body, { status, headers: { 'content-type': type } });
}));
const download = () => vaultService.download('client-1', 'doc-1', 2);
beforeEach(() => { calls.length = 0; setStoredToken('synthetic-session'); });
afterEach(() => { clearStoredToken(); vi.unstubAllGlobals(); });

describe('secure document download', () => {
  it('asks the server vault for the exact document version with the session and returns the bytes it sends', async () => {
    serve(200, '%PDF-1.4 synthetic', 'application/pdf');
    const file = await download();
    expect(await file.text()).toBe('%PDF-1.4 synthetic'); expect(file.type).toBe('application/pdf');
    expect(calls).toHaveLength(1); expect(calls[0]).toMatchObject({ method: 'POST', auth: 'Bearer synthetic-session', cache: 'no-store' });
    expect(new URL(calls[0].url, 'http://x').pathname).toBe('/api/vault/clients/client-1/documents/doc-1/versions/2/download');
  });
  it('raises refusals and answers that are not an accepted file instead of returning anything', async () => {
    serve(422, JSON.stringify({ code: 'DOCUMENT_INTEGRITY_MISMATCH' })); const refusal = await download().catch(e => e);
    expect(refusal).toMatchObject({ status: 422, code: 'DOCUMENT_INTEGRITY_MISMATCH' }); expect(vaultMessage(refusal)).toContain('is not the file that was uploaded');
    for (const [body, type] of [['<html></html>', 'text/html'], ['{"url":"https://storage.example.test"}', 'application/json'], ['', 'application/pdf']]) { serve(200, body, type); await expect(download(), type).rejects.toMatchObject({ code: 'INVALID_VAULT_RESPONSE' }); }
  });
  it('gives nothing to a person who signed out or changed while the file was on its way', async () => {
    serve(200, '%PDF-1.4 synthetic', 'application/pdf', () => setStoredToken('another-session')); await expect(download()).rejects.toMatchObject({ code: 'SESSION_CHANGED' });
    clearStoredToken(); calls.length = 0; await expect(download()).rejects.toMatchObject({ code: 'AUTH_REQUIRED' }); expect(calls).toEqual([]);
  });
  it('does not ask for a document without a client or a version', async () => {
    serve(200, '%PDF-1.4 synthetic', 'application/pdf');
    for (const [client, document, version] of [['', 'doc-1', 1], ['client-1', '', 1], ['client-1', 'doc-1', NaN]] as const) await expect(vaultService.download(client, document, version)).rejects.toMatchObject({ code: 'DOCUMENT_INPUT_INVALID' });
    expect(calls).toEqual([]);
  });
  it('the storage module gives the same checked bytes and passes on every refusal', async () => {
    const doc = { id: 'doc-1', clientId: 'client-1', version: 2 };
    serve(200, '%PDF-1.4 synthetic', 'application/pdf');
    expect(await (await getSecureDownload(doc)).text()).toBe('%PDF-1.4 synthetic');
    expect(calls).toHaveLength(1); expect(calls[0]).toMatchObject({ method: 'POST', auth: 'Bearer synthetic-session' });
    expect(new URL(calls[0].url, 'http://x').pathname).toBe('/api/vault/clients/client-1/documents/doc-1/versions/2/download');
    serve(409, JSON.stringify({ code: 'DOCUMENT_NOT_AVAILABLE' })); await expect(getSecureDownload(doc)).rejects.toMatchObject({ status: 409, code: 'DOCUMENT_NOT_AVAILABLE' });
    serve(200, '{"url":"https://storage.example.test"}'); await expect(getSecureDownload(doc)).rejects.toMatchObject({ code: 'INVALID_VAULT_RESPONSE' });
    calls.length = 0; await expect(getSecureDownload({ id: 'doc-1', clientId: '', version: 1 })).rejects.toThrow('DOCUMENT_REFERENCE_INVALID'); expect(calls).toEqual([]);
  });
  it('ends the session in this browser when the server no longer accepts it', async () => {
    serve(401, JSON.stringify({ code: 'AUTH_REQUIRED' })); await expect(download()).rejects.toMatchObject({ status: 401 });
    calls.length = 0; await expect(download()).rejects.toMatchObject({ code: 'AUTH_REQUIRED' }); expect(calls).toEqual([]);
  });
  it('no part of the vault makes a storage link, and the documents view never fabricates a file', () => {
    for (const file of ['src/server/taxguard/documents/vaultIntegrations.ts', 'src/server/taxguard/documents/documentVaultStore.ts', 'src/server/routes/vault.routes.ts', 'src/services/vaultService.ts', 'src/supabase/storage.ts',
      'src/components/portal/views/DocumentsView.tsx', 'src/components/documents/ClientDocumentVaultPanel.tsx', 'src/components/documents/StaffDocumentReviewPanel.tsx'])
      expect(fs.readFileSync(file, 'utf8'), file).not.toMatch(/createSignedUrl|signedUrl|window\.open|supabase\.storage/);
    const view = fs.readFileSync('src/components/portal/views/DocumentsView.tsx', 'utf8');
    expect(view).not.toMatch(/new Blob\(|createObjectURL|Encrypted Vault Verified/);
    expect(view).toContain('setDownloadError(`${docItem.fileName}: ${vaultMessage(error)}`)');
  });
});
