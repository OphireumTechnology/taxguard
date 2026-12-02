import {
  AsYouType,
  parsePhoneNumberFromString,
  type CountryCode,
} from 'libphonenumber-js';

export interface SupportedPhoneCountry {
  code: CountryCode;
  name: string;
  dialCode: string;
  example: string;
}

export const SUPPORTED_PHONE_COUNTRIES: SupportedPhoneCountry[] = [
  { code: 'US', name: 'United States', dialCode: '+1', example: '(678) 205-9486' },
  { code: 'CA', name: 'Canada', dialCode: '+1', example: '(416) 555-0192' },
  { code: 'GB', name: 'United Kingdom', dialCode: '+44', example: '020 7946 0958' },
  { code: 'AU', name: 'Australia', dialCode: '+61', example: '0412 345 678' },
  { code: 'DE', name: 'Germany', dialCode: '+49', example: '030 1234567' },
  { code: 'FR', name: 'France', dialCode: '+33', example: '01 42 68 55 00' },
  { code: 'MX', name: 'Mexico', dialCode: '+52', example: '55 1234 5678' },
  { code: 'IN', name: 'India', dialCode: '+91', example: '098100 12345' },
  { code: 'JP', name: 'Japan', dialCode: '+81', example: '03-1234-5678' },
];

export function detectCountryFromPhone(value: string): CountryCode | null {
  const trimmed = (value || '').trim();
  if (!trimmed) return null;
  try {
    const parsed = parsePhoneNumberFromString(trimmed, 'US');
    return parsed?.country ?? null;
  } catch {
    return null;
  }
}

export function formatPhoneAsYouType(value: string, country: CountryCode = 'US'): string {
  if (!value) return '';
  try {
    return new AsYouType(country).input(value);
  } catch {
    return value;
  }
}

export function formatPhoneDisplay(value: string, country: CountryCode = 'US'): string {
  const trimmed = (value || '').trim();
  if (!trimmed) return '';
  try {
    const parsed = parsePhoneNumberFromString(trimmed, country);
    if (parsed) {
      return parsed.country === 'US' || parsed.country === 'CA'
        ? parsed.formatNational()
        : parsed.formatInternational();
    }
  } catch {
    // fallback
  }
  return trimmed;
}

export function validateInternationalPhone(
  value: string,
  options: { defaultCountry?: CountryCode; required?: boolean } = {}
): { valid: boolean; e164: string | null; error?: string } {
  const trimmed = (value || '').trim();
  const defaultCountry = options.defaultCountry ?? 'US';
  if (!trimmed) {
    if (options.required) {
      return { valid: false, e164: null, error: 'Phone number is required.' };
    }
    return { valid: true, e164: null };
  }
  try {
    const parsed = parsePhoneNumberFromString(trimmed, defaultCountry);
    if (parsed && parsed.isPossible()) {
      return { valid: true, e164: parsed.number };
    }
  } catch {
    // fallback
  }
  const digits = trimmed.replace(/\D/g, '');
  if (digits.length >= 7 && digits.length <= 15) {
    return { valid: true, e164: trimmed.startsWith('+') ? trimmed : `+1${digits}` };
  }
  return { valid: false, e164: null, error: 'Enter a valid telephone number.' };
}

export function isIntakeStorablePhone(value: string): boolean {
  const trimmed = (value || '').trim();
  if (!trimmed) return false;
  if (/[a-zA-Z]/.test(trimmed)) return false;
  const digits = trimmed.replace(/\D/g, '');
  return digits.length >= 7 && digits.length <= 15 && /^[+\d\s().-]+$/.test(trimmed);
}
