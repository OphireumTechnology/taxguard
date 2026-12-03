export interface ParsedAdminRecoveryCallback {
  isResetPath: boolean;
  hasExplicitError: boolean;
  isExpiredError: boolean;
  errorCode: string | null;
  errorDescription: string | null;
  tokenHash: string | null;
  pkceCode: string | null;
  hashAccessToken: string | null;
  type: string | null;
}

export function parseAdminRecoveryCallback(loc: Location | { pathname?: string; search?: string; hash?: string }): ParsedAdminRecoveryCallback {
  const pathname = (loc.pathname || '').replace(/\/+$/, '').toLowerCase();
  const search = new URLSearchParams(loc.search || '');
  const rawHash = (loc.hash || '').replace(/^#/, '');
  const hashParams = new URLSearchParams(rawHash.startsWith('?') ? rawHash.slice(1) : rawHash);

  const errorCode = search.get('error_code') || hashParams.get('error_code') || search.get('error') || hashParams.get('error');
  const errorDescription = search.get('error_description') || hashParams.get('error_description');
  const type = search.get('type') || hashParams.get('type');
  const tokenHash = search.get('token_hash') || hashParams.get('token_hash');
  const pkceCode = search.get('code');
  const hashAccessToken = hashParams.get('access_token');

  const isResetPath = pathname === '/admin/reset-password';
  const hasExplicitError = Boolean(errorCode || errorDescription);
  const isExpiredError = Boolean(
    errorCode?.toLowerCase().includes('expired') ||
      errorDescription?.toLowerCase().includes('expired')
  );

  return {
    isResetPath,
    hasExplicitError,
    isExpiredError,
    errorCode,
    errorDescription,
    tokenHash,
    pkceCode,
    hashAccessToken,
    type,
  };
}

export function isAdminRecoveryCallback(loc: Location | { pathname?: string; search?: string; hash?: string }): boolean {
  const parsed = parseAdminRecoveryCallback(loc);
  return parsed.isResetPath && (parsed.type === 'recovery' || Boolean(parsed.tokenHash) || Boolean(parsed.pkceCode) || Boolean(parsed.hashAccessToken) || parsed.hasExplicitError);
}
