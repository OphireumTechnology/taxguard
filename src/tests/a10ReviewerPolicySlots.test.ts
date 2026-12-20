import { it } from 'vitest';
import { strictEqual } from 'node:assert';
import { permitsSyntheticReviewer } from '../server/ai/workforce/authority';

function permits(roles: unknown) {
  return permitsSyntheticReviewer('reviewer', {
    allow_a10_synthetic_staging_decisions: true,
    synthetic_reviewer_roles: roles,
  } as Parameters<typeof permitsSyntheticReviewer>[1]);
}

it('rejects incomplete reviewer policies even after a role match', () => {
  const roles = ['reviewer', 'ea'];
  Reflect.deleteProperty(roles, 1);
  strictEqual(permits(roles), false);
});

it('ignores inherited reviewer grants', () => {
  const roles = new Array(1);
  Object.setPrototypeOf(roles, ['reviewer']);
  strictEqual(permits(roles), false);
});

it('requires a complete valid list containing the reviewer', () => {
  strictEqual(permits(['ea', 'reviewer']), true);
  strictEqual(permits(['reviewer', 'invalid']), false);
  strictEqual(permits(['ea']), false);
  strictEqual(permits([]), false);
  strictEqual(permits(undefined), true);
});
