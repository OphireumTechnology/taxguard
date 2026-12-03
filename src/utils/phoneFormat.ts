import { AsYouType, parsePhoneNumberFromString, type CountryCode } from 'libphonenumber-js';

export interface SupportedPhoneCountry {
  code: CountryCode;
  name: string;
  dialCode: string;
  example: string;
}

export const SUPPORTED_PHONE_COUNTRIES: SupportedPhoneCountry[] = [
  { code: 'US', name: 'United States', dialCode: '+1', example: '(803) 555-0199' },
  { code: 'CA', name: 'Canada', dialCode: '+1', example: '(416) 555-0199' },
  { code: 'GB', name: 'United Kingdom', dialCode: '+44', example: '020 7946 0958' },
  { code: 'AU', name: 'Australia', dialCode: '+61', example: '0412 345 678' },
  { code: 'DE', name: 'Germany', dialCode: '+49', example: '030 123456' },
  { code: 'FR', name: 'France', dialCode: '+33', example: '01 23 45 67 89' },
  { code: 'MX', name: 'Mexico', dialCode: '+52', example: '55 1234 5678' },
];

export function detectCountryFromPhone(value: string): CountryCode | null {
  if (!value || !value.trim()) return null;
  try {
    const parsed = parsePhoneNumberFromString(value.trim());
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
  if (!value || !value.trim()) return '';
  try {
    const parsed = parsePhoneNumberFromString(value.trim(), country);
    if (parsed && parsed.isValid()) {
      return parsed.country === 'US' ? parsed.formatNational() : parsed.formatInternational();
    }
  } catch {
    // fallback
  }
  return value;
}

export function validateInternationalPhone(
  value: string,
  options: { defaultCountry?: CountryCode; required?: boolean } = {}
): { valid: boolean; e164: string | null; error?: string } {
  const { defaultCountry = 'US', required = false } = options;
  const trimmed = (value || '').trim();
  if (!trimmed) {
    return required
      ? { valid: false, e164: null, error: 'Phone number is required.' }
      : { valid: true, e164: null };
  }
  try {
    const parsed = parsePhoneNumberFromString(trimmed, defaultCountry);
    if (parsed && parsed.isValid()) {
      return { valid: true, e164: parsed.number };
    }
  } catch {
    // fallback to digit check
  }
  const digits = trimmed.replace(/\D/g, '');
  if (digits.length >= 10 && digits.length <= 15) {
    return { valid: true, e164: trimmed.startsWith('+') ? `+${digits}` : `+1${digits.slice(-10)}` };
  }
  return { valid: false, e164: null, error: 'Please enter a valid phone number.' };
}

export function isIntakeStorablePhone(value: string, defaultCountry: CountryCode = 'US'): boolean {
  return validateInternationalPhone(value, { defaultCountry, required: true }).valid;
}
