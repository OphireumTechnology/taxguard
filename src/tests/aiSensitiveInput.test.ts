import { describe, expect, it } from 'vitest';
import { assertSafeMetadataPayload } from '../server/ai/workforce/authority';

// Ordinary references must keep working: the filter of the AI agents refuses sensitive data, not every long number.
describe('sensitive input filter of the AI agents', () => {
  it.each(['11111111-1111-4111-8111-111111111111', '4111111111111112', 'INV-2025-000123456', '2025-12-31T10:00:00.000Z', 'a'.repeat(64), '1735689600000', 'Account 1010, 9 lines, $1,234,567.89', '123456789'])(
    'accepts %s', text => { expect(assertSafeMetadataPayload({ text })).toEqual({ text }); });
  it.each(['5555-5555-5555-4444', 'ITIN 900-70-1234', 'eyJzeW50aGV0aWM.eyJzeW50aGV0aWM.sig', 'Bearer abcdefghijklmnopqrst'])(
    'refuses %s', text => { expect(() => assertSafeMetadataPayload({ a: [{ text }] })).toThrow('WORKFORCE_SENSITIVE_CONTENT_BLOCKED'); });
  it.each(['social_security_number', 'card_number', 'Authorization'])('refuses a field named %s', name => {
    expect(() => assertSafeMetadataPayload({ [name]: 'x' })).toThrow('WORKFORCE_RAW_CONTENT_OR_SECRET_FORBIDDEN'); });
});
