/**
 * Client registration input validation (moved from ./auth so that the phone parsing library is not part of the
 * initial browser bundle; audit finding 5). Behaviour is unchanged.
 */
import { validateEmailFormat, validatePasswordStrength, type ControlledAuthErrorCode } from './auth';
import { validateInternationalPhone } from '../utils/phoneFormat';

export interface RegistrationValidationInput {
  firstName?: string;
  lastName?: string;
  fullName?: string;
  email: string;
  phone?: string;
  password?: string;
  confirmPassword?: string;
  requireConfirmPassword?: boolean;
  acceptedTerms?: boolean;
  requireTerms?: boolean;
  category?: string;
  company?: string;
  middleName?: string;
  preferredChannel?: string;
  timeZone?: string;
  referralSource?: string;
}

export function validateRegistrationInput(input: RegistrationValidationInput): {
  valid: boolean;
  code?: ControlledAuthErrorCode;
  message?: string;
  normalizedEmail?: string;
  normalizedPhoneE164?: string | null;
} {
  const nameToCheck =
    input.fullName?.trim() ||
    [input.firstName?.trim(), input.lastName?.trim()].filter(Boolean).join(' ');

  if (!nameToCheck || nameToCheck.length < 2) {
    return {
      valid: false,
      code: 'VALIDATION_FAILED',
      message: 'First and last name are required.'
    };
  }

  if (input.firstName !== undefined && !input.firstName.trim()) {
    return {
      valid: false,
      code: 'VALIDATION_FAILED',
      message: 'First name is required.'
    };
  }

  if (input.lastName !== undefined && !input.lastName.trim()) {
    return {
      valid: false,
      code: 'VALIDATION_FAILED',
      message: 'Last name is required.'
    };
  }

  if (/[\x00-\x1f\x7f]/.test(nameToCheck) || (input.middleName && /[\x00-\x1f\x7f]/.test(input.middleName))) {
    return {
      valid: false,
      code: 'VALIDATION_FAILED',
      message: 'Names may not contain control characters.'
    };
  }

  const emailCheck = validateEmailFormat(input.email);
  if (!emailCheck.valid) {
    return {
      valid: false,
      code: 'VALIDATION_FAILED',
      message: emailCheck.message
    };
  }

  let normalizedPhoneE164: string | null = null;
  if (input.phone !== undefined) {
    const phoneCheck = validateInternationalPhone(input.phone, {
      defaultCountry: 'US',
      required: true
    });
    if (!phoneCheck.valid || !phoneCheck.e164) {
      return {
        valid: false,
        code: 'VALIDATION_FAILED',
        message: phoneCheck.error || 'A valid mobile telephone number is required.'
      };
    }
    normalizedPhoneE164 = phoneCheck.e164;
  }

  if (input.category && input.category !== 'individual') {
    if (!input.company || !input.company.trim()) {
      return {
        valid: false,
        code: 'VALIDATION_FAILED',
        message: 'Entity or business legal name is required for business classifications.'
      };
    }
  }

  const pwCheck = validatePasswordStrength(input.password || '');
  if (!pwCheck.valid) {
    return {
      valid: false,
      code: 'VALIDATION_FAILED',
      message: pwCheck.message
    };
  }

  if (input.requireConfirmPassword || input.confirmPassword !== undefined) {
    if ((input.password || '') !== (input.confirmPassword || '')) {
      return {
        valid: false,
        code: 'VALIDATION_FAILED',
        message: 'Password confirmation does not match.'
      };
    }
  }

  if (input.requireTerms && !input.acceptedTerms) {
    return {
      valid: false,
      code: 'VALIDATION_FAILED',
      message: 'Please accept the Terms of Service, Privacy Policy and IRC § 7216 disclosure to proceed.'
    };
  }

  return {
    valid: true,
    normalizedEmail: input.email.trim().toLowerCase(),
    normalizedPhoneE164
  };
}
