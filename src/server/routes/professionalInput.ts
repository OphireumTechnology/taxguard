import { sanitizeText } from '../security/authSecurity';

/**
 * Readers for values that become part of a professional record. None of them has a default: a missing or unusable
 * value is refused, because a certified fact, a balance or a cited authority must come from the person who enters it.
 */
const refuse = (field: string) =>
  Object.assign(new Error(`A valid ${field} is required.`), { status: 400, code: 'PROFESSIONAL_INPUT_REQUIRED' });

export function requiredText(value: unknown, field: string, maxLength: number): string {
  const text = typeof value === 'string' ? sanitizeText(value, maxLength).trim() : '';
  if (!text) throw refuse(field);
  return text;
}

/** An amount in dollars that fits NUMERIC(14,2). Zero is an answer; an empty value is not. */
export function requiredAmount(value: unknown, field: string): number {
  const amount = typeof value === 'number' ? value
    : typeof value === 'string' && /^-?\d+(\.\d{1,2})?$/.test(value.trim()) ? Number(value) : NaN;
  if (!Number.isFinite(amount) || Math.abs(amount) >= 1e12) throw refuse(field);
  return amount;
}

/** A calendar date that exists, as YYYY-MM-DD. */
export function requiredDate(value: unknown, field: string): string {
  const text = typeof value === 'string' ? value.trim() : '';
  const date = /^\d{4}-\d{2}-\d{2}$/.test(text) ? new Date(`${text}T00:00:00Z`) : null;
  if (!date || Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== text) throw refuse(field);
  return text;
}

export function requiredBoolean(value: unknown, field: string): boolean {
  if (typeof value !== 'boolean') throw refuse(field);
  return value;
}
