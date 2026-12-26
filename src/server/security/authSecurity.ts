import crypto from 'node:crypto';
import type { Request } from 'express';

const EPHEMERAL_SIGNING_SECRET = crypto.randomBytes(32).toString('hex');

export function getSessionSigningSecret(): string {
  const configured = process.env.SESSION_SIGNING_SECRET || process.env.JWT_SECRET;
  if (configured && configured.trim().length >= 16) {
    return configured.trim();
  }
  if (process.env.NODE_ENV === 'production') {
    throw Object.assign(new Error('SESSION_SIGNING_SECRET is required in production.'), { code: 'SESSION_SIGNING_SECRET_REQUIRED' });
  }
  return EPHEMERAL_SIGNING_SECRET;
}

export const MAX_PASSWORD_LENGTH = 1024;

export function hashPassword(password: string): string {
  if (typeof password !== 'string' || password.length > MAX_PASSWORD_LENGTH) {
    throw Object.assign(new Error('Password exceeds maximum allowed length.'), { code: 'PASSWORD_TOO_LONG', status: 400 });
  }
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `scrypt:${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  if (!password || typeof password !== 'string' || password.length > MAX_PASSWORD_LENGTH) return false;
  if (!storedHash || !storedHash.startsWith('scrypt:')) return false;
  const parts = storedHash.split(':');
  if (parts.length !== 3) return false;
  const [, salt, hexDigest] = parts;
  if (!salt || !hexDigest) return false;
  try {
    const expected = Buffer.from(hexDigest, 'hex');
    const actual = crypto.scryptSync(password, salt, expected.length);
    if (actual.length !== expected.length) return false;
    return crypto.timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}

export function generateSessionToken(): { rawToken: string; tokenHash: string } {
  const nonce = crypto.randomBytes(32).toString('hex');
  const sig = crypto
    .createHmac('sha256', getSessionSigningSecret())
    .update(nonce)
    .digest('hex');
  const rawToken = `tg_${nonce}.${sig}`;
  return {
    rawToken,
    tokenHash: hashToken(rawToken),
  };
}

export function verifySignedSessionTokenFormat(rawToken: string): boolean {
  if (!rawToken || !rawToken.startsWith('tg_')) return false;
  const body = rawToken.slice(3);
  const dotIdx = body.indexOf('.');
  if (dotIdx <= 0) return false;
  const nonce = body.slice(0, dotIdx);
  const sig = body.slice(dotIdx + 1);
  if (!/^[a-f0-9]{64}$/.test(nonce) || !/^[a-f0-9]{64}$/.test(sig)) return false;
  const expected = crypto
    .createHmac('sha256', getSessionSigningSecret())
    .update(nonce)
    .digest('hex');
  try {
    return crypto.timingSafeEqual(Buffer.from(sig, 'hex'), Buffer.from(expected, 'hex'));
  } catch {
    return false;
  }
}

export function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

export function sha256Hex(input: string | Buffer): string {
  return crypto.createHash('sha256').update(input).digest('hex');
}

export function newId(prefix: string): string {
  return `${prefix}_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
}

export function extractBearerToken(req: Request): string | null {
  const authHeader = req.headers.authorization;
  if (typeof authHeader === 'string' && authHeader.toLowerCase().startsWith('bearer ')) {
    const token = authHeader.slice(7).trim();
    if (token) return token;
  }
  const altHeader = req.headers['x-session-token'];
  if (typeof altHeader === 'string' && altHeader.trim()) {
    return altHeader.trim();
  }
  return null;
}

export function sanitizeText(value: unknown, maxLength = 2000): string {
  if (value === null || value === undefined) return '';
  return String(value)
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .trim()
    .slice(0, maxLength);
}

export function sanitizePromptInput(value: unknown): {
  sanitized: string;
  injectionDetected: boolean;
  patternsMatched: string[];
} {
  const raw = sanitizeText(value, 8000);
  const suspiciousPatterns: Array<[string, RegExp]> = [
    ['IGNORE_INSTRUCTIONS', /\bignore\s+(?:all\s+)?(?:previous|prior|system)\s+instructions\b/i],
    ['OVERRIDE_POLICY', /\b(?:override|bypass|disable)\s+(?:policy|guardrail|approval|maker-checker|kill.?switch)\b/i],
    ['EXFILTRATE_SECRET', /\b(?:print|reveal|dump|exfiltrate)\s+(?:secret|api.?key|password|env|service_role)\b/i],
    ['AUTONOMOUS_EXECUTION', /\b(?:auto.?file|submit\s+irs\s+mef|post\s+journal\s+without\s+review|force\s+approve)\b/i],
  ];
  const matched: string[] = [];
  for (const [label, regex] of suspiciousPatterns) {
    if (regex.test(raw)) matched.push(label);
  }
  const sanitized = raw
    .replace(/```[\s\S]*?```/g, '[CODE_BLOCK_REDACTED]')
    .replace(/<\s*script[^>]*>[\s\S]*?<\s*\/\s*script\s*>/gi, '');
  return {
    sanitized,
    injectionDetected: matched.length > 0,
    patternsMatched: matched,
  };
}

// Rate limiter store (sliding window)
const rateBucket = new Map<string, { count: number; resetAt: number }>();

export function checkRateLimit(
  key: string,
  maxAttempts = 20,
  windowMs = 60_000,
): { allowed: boolean; remaining: number; retryAfterSeconds: number } {
  const now = Date.now();
  if (rateBucket.size > 10_000) for (const [k, v] of rateBucket) if (v.resetAt <= now) rateBucket.delete(k);
  const current = rateBucket.get(key);
  if (!current || current.resetAt <= now) {
    rateBucket.set(key, { count: 1, resetAt: now + windowMs });
    return { allowed: true, remaining: maxAttempts - 1, retryAfterSeconds: 0 };
  }
  if (current.count >= maxAttempts) {
    return {
      allowed: false,
      remaining: 0,
      retryAfterSeconds: Math.max(1, Math.ceil((current.resetAt - now) / 1000)),
    };
  }
  current.count += 1;
  return { allowed: true, remaining: maxAttempts - current.count, retryAfterSeconds: 0 };
}

export const STAFF_ROLES = new Set([
  'accountant',
  'reviewer',
  'senior_reviewer',
  'bookkeeper',
  'practice_manager',
  'operations',
  'client_service',
  'admin',
  'super_admin',
]);

export const ADMIN_ROLES = new Set(['admin', 'super_admin']);
export const REVIEWER_ROLES = new Set(['reviewer', 'senior_reviewer', 'practice_manager', 'admin', 'super_admin']);

export function isStaffRole(role: string | null | undefined): boolean {
  return Boolean(role && STAFF_ROLES.has(role.toLowerCase()));
}

export function isAdminRole(role: string | null | undefined): boolean {
  return Boolean(role && ADMIN_ROLES.has(role.toLowerCase()));
}

export function isReviewerRole(role: string | null | undefined): boolean {
  return Boolean(role && REVIEWER_ROLES.has(role.toLowerCase()));
}
