import { expect, it } from 'vitest';
import { permitsSyntheticReviewer } from '../server/ai/workforce/authority';
import type { SyntheticStagingPermissionConfig } from '../server/ai/workforce/contracts';

const disabled = { allow_a10_synthetic_staging_decisions: false };
it('checks historical reviewer eligibility separately from permission to write', () => {
  expect(permitsSyntheticReviewer('reviewer', disabled)).toBe(true);
  expect(permitsSyntheticReviewer('bookkeeper', disabled)).toBe(false);
});
it('honors explicit restrictions', () => {
  expect(permitsSyntheticReviewer('reviewer', { ...disabled, synthetic_reviewer_roles: [] })).toBe(false);
  expect(permitsSyntheticReviewer('ea', { ...disabled, synthetic_reviewer_roles: ['ea'] })).toBe(true);
});
it('rejects malformed configuration and substring matches', () => {
  for (const roles of ['senior_reviewer', null, ['reviewer', 'unknown']]) {
    const policy = { ...disabled, synthetic_reviewer_roles: roles } as unknown as SyntheticStagingPermissionConfig;
    expect(permitsSyntheticReviewer('reviewer', policy)).toBe(false);
  }
});
