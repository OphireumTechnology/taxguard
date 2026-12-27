import { describe, expect, it } from 'vitest';
import { AiWorkforceRequestError, workforceErrorMessage } from '../services/aiWorkforceService';
import { practiceManagerRequestAllowed } from '../server/practiceManagerAccess';

// Gap R31: the agents' own list names managers, the general list for managers does not. Until the owner decides, a manager
// stays refused; the panel says so in plain words instead of showing a code that looks like a fault.
describe('AI advice of a case, for a practice manager', () => {
  it('stays closed', () => {
    for (const [method, path] of [['GET', '/api/ai-workforce/cases/case1/advisories?tenant_id=t'], ['POST', '/api/ai-workforce/agents/A01/execute'], ['POST', '/api/ai-workforce/advisories/x/decisions']])
      expect(practiceManagerRequestAllowed('practice_manager', method, path), path).toBe(false);
  });
  it('is explained without a code', () => {
    const text = workforceErrorMessage(new AiWorkforceRequestError(403, 'PRACTICE_MANAGER_CAPABILITY_DENIED'));
    expect(text).toBe('AI advice is not open to practice managers. The rest of the case works as usual.');
  });
});
