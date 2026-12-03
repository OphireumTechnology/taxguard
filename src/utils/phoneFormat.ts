import { AsYouType, parsePhoneNumberFromString, type CountryCode } from 'libphonenumber-js';

export interface SupportedPhoneCountry {
  code: CountryCode;
  name: string;
  dialCode: string;
  example: string;
}

export const SUPPORTED_PHONE_COUNTRIES: SupportedPhoneCountry[] = [
  { code: 'US', name: 'United States', dialCode: '+1', example: '(678) 205-9486' },
  { code: 'CA', name: 'Canada', dialCode: '+1', example: '(416) 555-0199' },
  { code: 'GB', name: 'United Kingdom', dialCode: '+44', example: '020 7946 0958' },
  { code: 'AU', name: 'Australia', dialCode: '+61', example: '0412 345 678' },
  { code: 'DE', name: 'Germany', dialCode: '+49', example: '030 123456' },
  { code: 'FR', name: 'France', dialCode: '+33', example: '01 23 45 67 89' },
  { code: 'MX', name: 'Mexico', dialCode: '+52', example: '55 1234 5678' },
  { code: 'IN', name: 'India', dialCode: '+91', example: '098765 43210' },
  { code: 'JM', name: 'Jamaica', dialCode: '+1', example: '(876) 555-0142' },
  { code: 'BB', name: 'Barbados', dialCode: '+1', example: '(246) 555-0190' },
  { code: 'TT', name: 'Trinidad & Tobago', dialCode: '+1', example: '(868) 555-0123' },
];

export function detectCountryFromPhone(raw: string): CountryCode | null {
  const cleaned = (raw || '').trim();
  if (!cleaned) return null;
  const parsed = parsePhoneNumberFromString(cleaned);
  return parsed?.country ?? null;
}

export function formatPhoneAsYouType(raw: string, defaultCountry: CountryCode = 'US'): string {
  const cleaned = (raw || '').trim();
  if (!cleaned) return '';
  try {
    const formatter = new AsYouType(defaultCountry);
    return formatter.input(cleaned);
  } catch {
    return raw;
  }
}

export function formatPhoneDisplay(raw: string, defaultCountry: CountryCode = 'US'): string {
  const cleaned = (raw || '').trim();
  if (!cleaned) return '';
  try {
    const parsed = parsePhoneNumberFromString(cleaned, defaultCountry);
    if (!parsed) return cleaned;
    return parsed.country === defaultCountry ? parsed.formatNational() : parsed.formatInternational();
  } catch {
    return cleaned;
  }
}

export interface PhoneValidationResult {
  valid: boolean;
  e164: string | null;
  error?: string;
}

export function validateInternationalPhone(
  raw: string,
  options: { defaultCountry?: CountryCode; required?: boolean } = {}
): PhoneValidationResult {
  const { defaultCountry = 'US', required = false } = options;
  const cleaned = (raw || '').trim();
  if (!cleaned) {
    if (required) {
      return { valid: false, e164: null, error: 'Phone number is required.' };
    }
    return { valid: true, e164: null };
  }

  try {
    const parsed = parsePhoneNumberFromString(cleaned, defaultCountry);
    if (parsed && parsed.isValid()) {
      return { valid: true, e164: parsed.number };
    }
    const digits = cleaned.replace(/\D/g, '');
    if (digits.length >= 10 && digits.length <= 15) {
      return { valid: true, e164: cleaned.startsWith('+') ? `+${digits}` : `+1${digits.slice(-10)}` };
    }
    return {
      valid: false,
      e164: null,
      error: 'Please enter a valid phone number including area code.',
    };
  } catch {
    return {
      valid: false,
      e164: null,
      error: 'Please enter a valid phone number.',
    };
  }
}

export function isIntakeStorablePhone(raw: string): boolean {
  const cleaned = (raw || '').trim();
  if (!cleaned) return true;
  if (/[a-zA-Z]/.test(cleaned)) return false;
  const digits = cleaned.replace(/\D/g, '');
  return digits.length >= 7 && digits.length <= 15 && /^[+\d\s().-]+$/.test(cleaned);
}
