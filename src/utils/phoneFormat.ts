import { AsYouType, parsePhoneNumberFromString, type CountryCode } from 'libphonenumber-js';

export interface PhoneCountryMeta {
  code: CountryCode;
  name: string;
  dialCode: string;
  nationalExample: string;
}

export const SUPPORTED_PHONE_COUNTRIES: PhoneCountryMeta[] = [
  { code: 'US', name: 'United States', dialCode: '+1', nationalExample: '(803) 200-1257' },
  { code: 'CA', name: 'Canada', dialCode: '+1', nationalExample: '(416) 555-0199' },
  { code: 'GB', name: 'United Kingdom', dialCode: '+44', nationalExample: '20 7946 0958' },
  { code: 'AU', name: 'Australia', dialCode: '+61', nationalExample: '412 345 678' },
  { code: 'DE', name: 'Germany', dialCode: '+49', nationalExample: '30 123456' },
  { code: 'FR', name: 'France', dialCode: '+33', nationalExample: '6 12 34 56 78' },
  { code: 'MX', name: 'Mexico', dialCode: '+52', nationalExample: '55 1234 5678' },
  { code: 'IN', name: 'India', dialCode: '+91', nationalExample: '98765 43210' },
];

export function deduplicateCountryCode(raw: string, country: CountryCode = 'US'): string {
  const trimmed = (raw || '').trim();
  if (!trimmed) return '';
  const meta = SUPPORTED_PHONE_COUNTRIES.find((c) => c.code === country);
  if (!meta) return trimmed;
  const escaped = meta.dialCode.replace('+', '\\+');
  const dupRegex = new RegExp(`^(${escaped})\\s*\\1\\s*`);
  return trimmed.replace(dupRegex, '$1 ');
}

export function detectCountryFromPhone(raw: string): CountryCode | null {
  const parsed = parsePhoneNumberFromString(raw || '');
  return parsed?.country ?? null;
}

export function stripSelectedDialCodeForDisplay(raw: string, country: CountryCode = 'US'): string {
  const trimmed = (raw || '').trim();
  if (!trimmed) return '';
  const meta = SUPPORTED_PHONE_COUNTRIES.find((c) => c.code === country);
  if (!meta) return trimmed;
  if (trimmed.startsWith(meta.dialCode)) {
    return trimmed.slice(meta.dialCode.length).trimStart();
  }
  return trimmed;
}

export function formatPhoneAsYouType(raw: string, country: CountryCode = 'US'): string {
  if (!raw) return '';
  try {
    return new AsYouType(country).input(raw);
  } catch {
    return raw;
  }
}

export function formatPhoneDisplay(raw: string | undefined | null, defaultCountry: CountryCode = 'US'): string {
  if (!raw) return '';
  const parsed = parsePhoneNumberFromString(raw, defaultCountry);
  if (parsed) {
    return parsed.country === 'US' ? parsed.formatNational() : parsed.formatInternational();
  }
  return raw;
}

export function validateInternationalPhone(
  raw: string,
  opts: { defaultCountry?: CountryCode; required?: boolean } = {}
): { valid: boolean; e164: string | null; error?: string } {
  const trimmed = (raw || '').trim();
  if (!trimmed) {
    return opts.required
      ? { valid: false, e164: null, error: 'Phone number is required.' }
      : { valid: true, e164: null };
  }
  const parsed = parsePhoneNumberFromString(trimmed, opts.defaultCountry || 'US');
  if (parsed && parsed.isValid()) {
    return { valid: true, e164: parsed.number };
  }
  const digits = trimmed.replace(/\D/g, '');
  if (digits.length >= 10 && digits.length <= 15) {
    return { valid: true, e164: trimmed.startsWith('+') ? `+${digits}` : `+1${digits}` };
  }
  return { valid: false, e164: null, error: 'Please enter a valid telephone number.' };
}

export function isIntakeStorablePhone(raw: string): boolean {
  const trimmed = (raw || '').trim();
  if (!trimmed) return true;
  if (/[a-zA-Z]/.test(trimmed)) return false;
  return /^[+\d\s()-]{7,24}$/.test(trimmed);
}
