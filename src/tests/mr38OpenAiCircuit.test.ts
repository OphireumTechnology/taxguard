import OpenAI from 'openai';
import { afterEach, expect, it, vi } from 'vitest';
import { OpenAIReasoningProvider } from '../server/ai/OpenAIReasoningProvider';

afterEach(() => vi.unstubAllEnvs());
const request = { promptPurpose: 'ISSUE_SPOTTING', taxYear: 2025, knowledgeSourceIds: [], ruleEvaluationIds: [], findingIds: [] } as any;
async function codes(error: unknown, calls: number) {
  vi.stubEnv('OPENAI_MODEL', 'synthetic-model');
  const { OPENAI_PURPOSES } = await import('../server/ai/OpenAIReasoningProvider') as any;
  if (OPENAI_PURPOSES) request.promptPurpose = OPENAI_PURPOSES[0];
  const create = vi.fn(async () => { throw error; });
  const client = { responses: { create } } as any;
  const seen: string[] = [];
  // A new provider object per request, as the service does: the circuit belongs to the client.
  for (let i = 0; i < calls; i++) seen.push(await new OpenAIReasoningProvider(client).reason(request).catch((e: any) => e.code));
  return { seen, sent: create.mock.calls.length };
}

it('MR38: pauses OpenAI after repeated failures without sending more requests', async () => {
  const { seen, sent } = await codes(new OpenAI.APIConnectionError({ message: 'synthetic' }), 7);
  expect(sent).toBe(5);
  expect(seen.slice(5)).toEqual(['TAXGUARD_AI_PROVIDER_PAUSED', 'TAXGUARD_AI_PROVIDER_PAUSED']);
});
it('MR38: a refused request does not pause it', async () => {
  const { seen, sent } = await codes(new OpenAI.APIError(400, { message: 'synthetic' }, 'synthetic', new Headers()), 7);
  expect(sent).toBe(7);
  expect(new Set(seen)).toEqual(new Set(['TAXGUARD_AI_PROVIDER_FAILURE']));
});
