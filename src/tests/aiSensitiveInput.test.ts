import { describe, expect, it } from 'vitest';
import { assertSafeMetadataPayload } from '../server/ai/workforce/authority';
import { invokeApprovedGateway } from '../server/ai/workforce/gatewayBridge';
import { findSensitive } from '../server/ai/sensitiveContent';
import { TaxGuardAiPolicy } from '../server/ai/TaxGuardAiPolicy';

// Ordinary references must keep working: the filter of the AI agents refuses sensitive data, not every long number.
describe('sensitive input filter of the AI agents', () => {
  it.each(['11111111-1111-4111-8111-111111111111', '4111111111111112', 'INV-2025-000123456', 'REF-123456789', '2025-12-31T10:00:00.000Z', 'a'.repeat(64), '1735689600000', '12345678', '1234567890',
    'Account 1010, 9 lines, $1,234,567.89', '$123456789', '123456789.00', '000123456', '666123456', '123004567', '123450000'])(
    'accepts %s', text => { expect(assertSafeMetadataPayload({ text })).toEqual({ text }); });
  // MR39 accepted nine digits without a name. MR40 refuses them when they are possible as a taxpayer number.
  it.each(['5555-5555-5555-4444', 'ITIN 900-70-1234', 'eyJzeW50aGV0aWM.eyJzeW50aGV0aWM.sig', 'Bearer abcdefghijklmnopqrst', '123456789', 'client 123456789 asked', '900701234', '12-3456789', 'EIN 123456789',
    '123\u201145\u20116789', '123\u201345\u20136789', '123\u00a045\u00a06789', '12\u200b3456789', '\uff11\uff12\uff13-\uff14\uff15-\uff16\uff17\uff18\uff19', 'AI' + 'za' + 'S'.repeat(35), 'wh' + 'sec_' + 'S'.repeat(32)])(
    'refuses %s', text => { expect(() => assertSafeMetadataPayload({ a: [{ text }] })).toThrow('WORKFORCE_SENSITIVE_CONTENT_BLOCKED'); });
  it.each(['social_security_number', 'card_number', 'Authorization'])('refuses a field named %s', name => {
    expect(() => assertSafeMetadataPayload({ [name]: 'x' })).toThrow('WORKFORCE_RAW_CONTENT_OR_SECRET_FORBIDDEN'); });
  it('reads numbers and field names too', () => {
    expect(findSensitive({ amount_cents: '123456789', gross: 123456789, at: 1735689600000 })).toBeNull();
    expect(findSensitive({ value: 4111111111111111 })).toBe('PAYMENT_CARD');
    expect(findSensitive({ '123-45-6789': true })).toBe('TAXPAYER_ID');
  });
  it('checks once more before anything could leave for a model', async () => {
    let sent = 0;
    const config = { prompt_id: 'p', prompt_version: '1', model_id: 'm', model_version: '1', token_budget: 10, cost_budget_usd: 1, timeout_ms: 1000 } as never;
    const transport = { provider: 'TEST', invoke: async () => { sent++; throw new Error('must not be reached'); } } as never;
    await expect(invokeApprovedGateway({ config, requestedDataClasses: [], structuredInput: { note: 'taxpayer 123456789' }, validateOutput: x => x, transport })).rejects.toThrow('AI_PROTECTED_DATA_DENIED');
    expect(sent).toBe(0);
  });
});
// MR46: kinds that passed before. All values are made up and put together here, so that no secret scanner reads one.
describe('credentials and bank accounts that the filter did not know before MR46', () => {
  const x = (n: number) => 'S1'.repeat(n).slice(0, n);
  const refused: Array<[string, string, string]> = [
    ['Google sign-in secret', 'GOC' + 'SPX-' + x(28), 'CREDENTIAL'], ['Google access token', 'ya' + '29.' + x(40), 'CREDENTIAL'], ['Slack token', 'xo' + 'xb-' + x(30), 'CREDENTIAL'],
    ['Supabase management token', 'sb' + 'p_' + 'a1b2c3d4'.repeat(5), 'CREDENTIAL'], ['database address', 'postgresql://someone:' + 'made-up' + '@db.example.test:5432/x', 'CREDENTIAL'],
    ['database address in a sentence', 'please use mongodb+srv://u:' + 'made-up' + '@c.example.test now', 'CREDENTIAL'], ['PGP key', '-----BEGIN PGP PRIVATE' + ' KEY BLOCK-----', 'CREDENTIAL'],
    ['password', 'the password is ' + 'Made-Up-1', 'CREDENTIAL'], ['routing number', 'routing 021000021', 'BANK_ACCOUNT'], ['bank account', 'Bank account number: 0001 2345 6789', 'BANK_ACCOUNT'],
    ['IBAN', 'DE89 3704 0044 0532 0130 00', 'BANK_ACCOUNT'], ['taxpayer number, digit by digit', '1 2 3 4 5 6 7 8 9', 'TAXPAYER_ID'],
  ];
  it.each(refused)('refuses a %s', (_name, text, kind) => {
    expect(findSensitive({ question: [text] })).toBe(kind);
    expect(() => assertSafeMetadataPayload({ text })).toThrow('WORKFORCE_SENSITIVE_CONTENT_BLOCKED');
    expect(() => TaxGuardAiPolicy.validate({ requestId: 'r', tenantId: 't', actorId: 'a', taskType: 'summary', task: `use ${text}` } as never)).toThrow('TAXGUARD_AI_SECRET_MATERIAL_BLOCKED');
  });
  it.each(['account number 40100 is wrong', 'ledger account 1010 Cash', 'password reset is not working', 'the password is expired', 'https://www.irs.gov/pub/irs-pdf/f1040.pdf', 'GB12 ABCD 1234 5678 9012',
    'account number changed on 2025-12-31', 'rows 1 2 3 4 5 6 7 8 9 10', 'ACCOUNT_CODE 4000', 'checking account reconciled for 2025', 'mailto:someone@example.test'])('still accepts "%s"', text => { expect(findSensitive({ text })).toBeNull(); });
});
describe('free text for the assistant follows the same filter', () => {
  const x = (n: number) => 'S'.repeat(n);
  const texts = ['AI' + 'za' + x(35), 'gh' + 'p_' + x(36), 'AK' + 'IA' + x(16), 'sk' + '_live_' + x(24), '4111 1111 1111 1111', '123\u201145\u20116789', 'eyJzeW50aGV0aWM.eyJzeW50aGV0aWM.sig'];
  const request = { requestId: 'r', tenantId: 't', actorId: 'a', taskType: 'summary', task: 'Explain the synthetic checklist' };
  it.each(texts)('refuses text %#, in every field', text => {
    for (const part of [{ task: `use ${text}` }, { context: text }, { evidence: ['fine', text] }])
      expect(() => TaxGuardAiPolicy.validate({ ...request, ...part } as never)).toThrow('TAXGUARD_AI_SECRET_MATERIAL_BLOCKED');
  });
  it('accepts an ordinary question', () => { expect(() => TaxGuardAiPolicy.validate(request as never)).not.toThrow(); });
});
