export interface ParsedAdminRecoveryCallback {
  isRecovery: boolean;
  isResetPath: boolean;
  type: string | null;
  code: string | null;
  pkceCode: string | null;
  tokenHash: string | null;
  accessToken: string | null;
  hashAccessToken: string | null;
  refreshToken: string | null;
  error: string | null;
  errorDescription: string | null;
  hasExplicitError: boolean;
  isExpiredError: boolean;
}

export function parseAdminRecoveryCallback(loc: Location | URL): ParsedAdminRecoveryCallback {
  const pathname = (loc.pathname || '').toLowerCase();
  const searchParams = new URLSearchParams(loc.search || '');
  const hashRaw = (loc.hash || '').replace(/^#/, '');
  const hashParams = new URLSearchParams(hashRaw.includes('=') ? hashRaw : '');

  const type = searchParams.get('type') || hashParams.get('type');
  const code = searchParams.get('code');
  const pkceCode = searchParams.get('code');
  const tokenHash = searchParams.get('token_hash') || hashParams.get('token_hash');
  const hashAccessToken = hashParams.get('access_token');
  const accessToken = hashAccessToken || searchParams.get('access_token');
  const refreshToken = hashParams.get('refresh_token') || searchParams.get('refresh_token');
  const error = searchParams.get('error') || hashParams.get('error');
  const errorDescription = searchParams.get('error_description') || hashParams.get('error_description');

  const isResetPath = pathname === '/admin/reset-password' || pathname.endsWith('/admin/reset-password');
  const hasExplicitError = Boolean(error);
  const isExpiredError = Boolean(error && /expired|invalid|otp/i.test(`${error} ${errorDescription || ''}`));
  const isRecovery = Boolean(
    isResetPath || type === 'recovery' || (pathname.includes('/admin') && (code || tokenHash)),
  );

  return {
    isRecovery,
    isResetPath,
    type,
    code,
    pkceCode,
    tokenHash,
    accessToken,
    hashAccessToken,
    refreshToken,
    error,
    errorDescription,
    hasExplicitError,
    isExpiredError,
  };
}

export function isAdminRecoveryCallback(loc: Location | URL): boolean {
  return parseAdminRecoveryCallback(loc).isRecovery;
}
