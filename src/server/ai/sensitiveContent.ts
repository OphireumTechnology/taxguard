/**
 * The one rule set for data that must never reach an AI agent, its queue, its log or a model: taxpayer numbers,
 * payment cards, bank accounts and credentials. Every AI entry point uses it, so no path can be weaker than another.
 * It reads plain text. Something that was encoded or split up on purpose is not found: the first protection is that the
 * agents receive references and counts, never documents.
 */
export type SensitiveKind = 'TAXPAYER_ID' | 'PAYMENT_CARD' | 'BANK_ACCOUNT' | 'CREDENTIAL';

const CREDENTIALS: readonly RegExp[] = [
  /-----BEGIN [A-Z ]*PRIVATE KEY(?: BLOCK)?-----/i,
  /\bsk-[A-Za-z0-9_-]{20,}/,
  /\b(?:sk|rk)_(?:live|test)_[A-Za-z0-9]{16,}/,
  /\b(?:whsec|sb_secret)_[A-Za-z0-9_-]{16,}/,
  /\bBearer\s+[A-Za-z0-9._~+/=-]{16,}/i,
  /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\./, // signed token
  /\bAIza[0-9A-Za-z_-]{35}(?![0-9A-Za-z_-])/,
  /\b(?:gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,})/,
  /\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/,
  /\b(?:GOCSPX-|ya29\.|xox[abeoprs]-)[A-Za-z0-9._-]{16,}/, // Google sign-in secret and access token, Slack
  /\bsbp_[a-f0-9]{40}\b/, // Supabase management
  /\b[a-z][a-z0-9+.-]{1,30}:\/\/[^\s/:@]*:[^\s/@]+@/i, // an address with a password in it, as of a database
  /\b(?:password|passwd|pwd|passcode|api[ _-]?key|client[ _-]?secret|access[ _-]?token)["']?\s*(?:[=:]|is\b)\s*["']?(?=\S*\d)\S{8,}/i,
  /\b(?:password|passwd|pwd|passcode)["']?\s*[=:]\s*["']?\S{12,}/i,
  /\b(?:api[ _-]?key|client[ _-]?secret|access[ _-]?token)["']?\s*[=:]\s*["']?[A-Za-z0-9._~+/=-]{8,}/i,
];
const BANK_ACCOUNTS: readonly RegExp[] = [
  // Named, with at least eight digits: ledger accounts are shorter, and a date is not an account.
  /\b(?:routing|aba|rtn|bank account|(?:checking|savings) account|account (?:number|no\.?|#))(?![a-z])\D{0,20}(?!\d{4}-\d{2}-\d{2}\b)\d(?:[ -]?\d){7,16}(?!\d)/i,
];
const IBAN_SHAPE = /\b[A-Z]{2}\d{2}(?:[ -]?[A-Z0-9]{4}){2,7}(?:[ -]?[A-Z0-9]{1,3})?\b/gi;
const TAXPAYER_IDS: readonly RegExp[] = [
  /\b\d{3}([-. ])\d{2}\1\d{4}\b/, // 123-45-6789
  /\b(?:ssn|itin|ein|tin|social security|taxpayer id\w*)\b\D{0,20}\d{2,3}[-. ]?\d{2}[-. ]?\d{4,5}\b/i, // named, however it is written
  /(?<![\w-])\d{2}-\d{7}(?![\w-])/, // employer number 12-3456789
  /(?<![\d.,-] ?)\d([ .-])\d\1\d\1\d\1\d\1\d\1\d\1\d\1\d(?! ?[\d.,-])/, // nine digits written one by one
];
/** Nine digits on their own that are possible as a social security or individual taxpayer number. */
const BARE_NINE = /(?<![\w$.,-])(?!000|666)\d{3}(?!00)\d{2}(?!0000)\d{4}(?![\w-]|[.,]\d)/;
/** Fields that hold an amount or a size, where nine digits are ordinary. */
const QUANTITY = /(?:amount|cents|balance|total|bytes|size)$/i;
const UUIDS = /\b[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\b/gi;
const CARD_SHAPE = /(?<![\w-])(?:\d{13,19}|\d{4}(?:[ -]\d{4}){2,3}[ -]\d{1,7}|\d{4}[ -]\d{6}[ -]\d{5})(?![\w-])/g;

const validCheckDigit = (digits: string) =>
  [...digits].reverse().map(Number).reduce((sum, d, i) => sum + (i % 2 ? (d * 2 > 9 ? d * 2 - 9 : d * 2) : d), 0) % 10 === 0;

/** International account numbers carry a check: the rest of a division by 97 is 1. */
const IBAN_COUNTRIES = new Set([
  'AD','AE','AL','AT','AZ','BA','BE','BG','BH','BR','BY','CH','CR','CY','CZ','DE','DK','DO','EE','EG','ES','FI','FO','FR',
  'GB','GE','GI','GL','GR','GT','HR','HU','IE','IL','IQ','IS','IT','JO','KW','KZ','LB','LC','LI','LT','LU','LV','LY','MC',
  'MD','ME','MK','MR','MT','MU','NL','NO','PK','PL','PS','PT','QA','RO','RS','SA','SC','SD','SE','SI','SK','SM','ST','SV',
  'TL','TN','TR','UA','VA','VG','XK',
]);
const validIban = (value: string) => {
  const text = value.replace(/[ -]/g, '').toUpperCase();
  if (text.length < 15 || text.length > 34 || !IBAN_COUNTRIES.has(text.slice(0, 2))) return false;
  let rest = 0; for (const c of text.slice(4) + text.slice(0, 4)) { const n = parseInt(c, 36); rest = (rest * (n > 9 ? 100 : 10) + n) % 97; }
  return rest === 1;
};

/** Full-width digits, other dashes, special spaces and invisible characters must not hide a number. */
const plain = (text: string) => text.normalize('NFKC').replace(/[\u200B-\u200F\u2060\uFEFF\u00AD]/g, '')
  .replace(/[\u2010-\u2015\u2212\uFE58\uFE63]/g, '-').replace(/[\u00A0\u2000-\u200A\u202F]/g, ' ');

export function sensitiveText(value: string, field = ''): SensitiveKind | null {
  const text = plain(value);
  if (CREDENTIALS.some(p => p.test(text))) return 'CREDENTIAL';
  if (TAXPAYER_IDS.some(p => p.test(text)) || (!QUANTITY.test(field) && BARE_NINE.test(text))) return 'TAXPAYER_ID';
  const withoutUuids = text.replace(UUIDS, '');
  if (BANK_ACCOUNTS.some(p => p.test(text)) || [...withoutUuids.matchAll(IBAN_SHAPE)].some(([m]) => validIban(m))) return 'BANK_ACCOUNT';
  for (const [match] of withoutUuids.matchAll(CARD_SHAPE)) {
    const digits = match.replace(/\D/g, '');
    if (digits.length >= 13 && digits.length <= 19 && validCheckDigit(digits)) return 'PAYMENT_CARD';
  }
  return null;
}

/**
 * First sensitive value anywhere in a JSON-like value. Field names are read too. A plain number is checked for a card
 * only: nine digits as a number are usually an amount in cents, so a taxpayer number must be refused by its field name.
 */
export function findSensitive(value: unknown, field = ''): SensitiveKind | null {
  if (typeof value === 'string') return sensitiveText(value, field);
  if (typeof value === 'number') return Number.isSafeInteger(value) && /^[3-6]\d{12,15}$/.test(String(value)) && validCheckDigit(String(value)) ? 'PAYMENT_CARD' : null;
  if (!value || typeof value !== 'object') return null;
  if (Array.isArray(value)) { for (const item of value) { const hit = findSensitive(item, field); if (hit) return hit; } return null; }
  for (const [key, item] of Object.entries(value)) { const hit = sensitiveText(key) ?? findSensitive(item, key); if (hit) return hit; }
  return null;
}
