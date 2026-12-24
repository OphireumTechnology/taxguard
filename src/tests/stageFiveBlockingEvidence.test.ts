import { describe, expect, it } from 'vitest';
import { evaluateStageFiveServerGate, type StageFiveGateSnapshot } from '../server/taxguard/stageFiveServerGate';

const valid: StageFiveGateSnapshot = {
  stageFourComplete: true,
  reconciliationsExecuted: true,
  variancesResolved: true,
  unresolvedBlockingExceptions: 0,
  professionalReviewComplete: true,
  hardExitGatePassed: true,
};

describe('stage 05 blocking evidence', () => {
  it('preserves optional and explicitly empty evidence', () => {
    expect(evaluateStageFiveServerGate(valid).passed).toBe(true);
    expect(evaluateStageFiveServerGate({ ...valid, blockingReasons: [] }).passed).toBe(true);
  });

  it('preserves valid blocking reasons', () => {
    const decision = evaluateStageFiveServerGate({ ...valid, blockingReasons: ['Pending review'] });
    expect(decision.passed).toBe(false);
    expect(decision.evidence.blockingReasons).toContain('Pending review');
  });

  it.each([null, false, 0, 1, '', 'blocked', {}, [''], [' '], [null], [1], Array(1)])(
    'denies malformed evidence without throwing: %s',
    (value) => {
      const decision = evaluateStageFiveServerGate({
        ...valid, blockingReasons: value as unknown as string[],
      });
      expect(decision.passed).toBe(false);
      expect(decision.evidence.blockingReasons).toContain('Stage 05 requirement failed: invalid blocking evidence');
    },
  );
});
