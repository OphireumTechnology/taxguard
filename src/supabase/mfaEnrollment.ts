export interface TotpEnrollment {
  factorId: string;
  secret: string;
  qrCode: string;
}

export async function beginTotpEnrollment(): Promise<TotpEnrollment> {
  const res = await fetch('/api/auth/mfa/enroll', { method: 'POST' });
  if (!res.ok) {
    throw new Error('Staff authenticator enrollment is unavailable without a configured identity provider.');
  }
  return res.json();
}

export async function confirmTotpEnrollment(factorId: string, code: string): Promise<void> {
  const res = await fetch('/api/auth/mfa/verify', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ factorId, code }),
  });
  if (!res.ok) {
    throw new Error('Authenticator verification failed.');
  }
}

export async function cancelTotpEnrollment(_factorId: string): Promise<void> {
  return;
}
