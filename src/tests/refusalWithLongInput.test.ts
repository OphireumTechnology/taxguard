import { describe, expect, it } from 'vitest';
import { domainRefusal } from '../server/middleware/routeSafety';
import { ClientRequestService } from '../server/taxguard/operations/clientRequest.service';

// Several refusals repeat the number that was asked for. A caller chooses it, so its length must not turn a refusal into a server error.
describe('a refusal that repeats what the caller sent', () => {
  it('stays a refusal for a very long number, and does not send it back', async () => {
    const error = await new ClientRequestService().submitResponse({ requestId: '9'.repeat(400), clientId: 'c' }).catch(e => e);
    expect(domainRefusal(error)).toEqual({ code: 'REQUEST_NOT_FOUND', message: 'REQUEST_NOT_FOUND' });
  });
  it('gives only the code when the text has several lines', () => {
    expect(domainRefusal(new Error('TASK_NOT_FOUND: first\nsecond'))).toEqual({ code: 'TASK_NOT_FOUND', message: 'TASK_NOT_FOUND' });
  });
  it('keeps short reasons readable and unexpected failures unanswered', () => {
    expect(domainRefusal(new Error('CLIENT_MISMATCH: Not your request.'))?.message).toBe('CLIENT_MISMATCH: Not your request.');
    for (const text of ['connection lost', 'ERROR: ' + 'x'.repeat(400), 'relation "x" does not exist\nTASK_NOT_FOUND']) expect(domainRefusal(new Error(text))).toBeNull();
  });
});
