import { afterEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { AUDIT_READ_TIMEOUT_MS, auditErrorText } from '../components/admin/AuditCenterPanel';

afterEach(() => {
  vi.restoreAllMocks();
});

describe('AuditCenterPanel request timeout hardening (R23)', () => {
  it('defines a bounded positive read timeout and maps AUDIT_REQUEST_TIMEOUT to a retryable message', () => {
    expect(AUDIT_READ_TIMEOUT_MS).toBeGreaterThan(0);
    expect(AUDIT_READ_TIMEOUT_MS).toBeLessThanOrEqual(30_000);
    expect(auditErrorText({ code: 'AUDIT_REQUEST_TIMEOUT', status: 504 })).toMatch(/timed out/i);
    expect(auditErrorText({ code: 'AUDIT_REQUEST_TIMEOUT', status: 504 })).toMatch(/retry/i);
  });

  it('aborts hung fetches via AbortController timer and cleans up listener/timer in finally', () => {
    const source = fs.readFileSync(
      path.resolve('src/components/admin/AuditCenterPanel.tsx'),
      'utf8',
    );
    expect(source).toContain('setTimeout(() => { timedOut = true; controller.abort(); }, timeoutMs)');
    expect(source).toContain('signal?.addEventListener(\'abort\', onParentAbort, { once: true })');
    expect(source).toContain('clearTimeout(timer)');
    expect(source).toContain('signal?.removeEventListener(\'abort\', onParentAbort)');
    expect(source).toContain('if (timedOut) throw Object.assign(new Error(\'AUDIT_REQUEST_TIMEOUT\'), { code: \'AUDIT_REQUEST_TIMEOUT\', status: 504 });');
  });
});
