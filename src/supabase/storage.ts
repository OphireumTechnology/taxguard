import { isSupabaseConfigured, supabase } from './config';

export async function getSecureDownloadUrl(
  docOrPath: string | { storagePath?: string; id?: string; [key: string]: any },
  bucket = 'tax-documents',
  expiresInSeconds = 300
): Promise<string | null> {
  const storagePath = typeof docOrPath === 'string' ? docOrPath : docOrPath?.storagePath || docOrPath?.id || '';
  if (!isSupabaseConfigured() || !supabase || !storagePath) return null;
  try {
    const { data, error } = await supabase.storage
      .from(bucket)
      .createSignedUrl(storagePath, expiresInSeconds);
    if (error) return null;
    return data?.signedUrl ?? null;
  } catch {
    return null;
  }
}
