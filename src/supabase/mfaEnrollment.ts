export interface TotpEnrollment {
  factorId: string;
  qrCode: string;
  secret: string;
  uri: string;
}

export async function beginTotpEnrollment(): Promise<TotpEnrollment> {
  throw new Error('TOTP enrollment requires an active identity provider.');
}

export async function confirmTotpEnrollment(_factorId: string, _code: string): Promise<{ accessToken?: string }> {
  throw new Error('TOTP enrollment requires an active identity provider.');
}

export async function cancelTotpEnrollment(_factorId: string): Promise<void> {
  return;
}
