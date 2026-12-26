import { describe, expect, it } from 'vitest';
import { createAlertTracker, evaluateAlerts } from '../server/observability/operationalAlerts';

type D = Parameters<typeof evaluateAlerts>[0];
const healthy = (extra: Record<string, unknown> = {}) => ({
  environment: { nodeEnv: 'development' }, database: { state: 'OK', migrationReadiness: 'DATABASE_READY' }, identity: { state: 'OK' }, storage: { state: 'OK' },
  scanner: { state: 'OK', backlog: { open: 0, overdue: 0, failed24h: 0, pendingDocuments: 0 } }, securityEvents: { mode: 'DURABLE' }, ...extra,
}) as unknown as D;
const conditions = (d: D) => evaluateAlerts(d).map(a => a.condition);

describe('operational alert conditions', () => {
  it('raises nothing for healthy diagnostics, and nothing for filing when the contracts are not mounted', () => {
    expect(conditions(healthy())).toEqual([]);
  });

  it('reports an unavailable database before migration readiness', () => {
    expect(conditions(healthy({ database: { state: 'UNAVAILABLE' } }))).toEqual(['DATABASE_UNAVAILABLE']);
    expect(conditions(healthy({ database: { state: 'OK', migrationReadiness: 'MIGRATIONS_PENDING' } }))).toEqual(['MIGRATIONS_NOT_READY']);
  });

  it('raises unconfirmed transmissions and stuck signature requests with counts only', () => {
    const alerts = evaluateAlerts(healthy({ filing: { unconfirmedTransmissions: 2, stuckSignatureRequests: 1 } }));
    expect(alerts).toEqual([
      { condition: 'FILING_TRANSMISSION_UNCONFIRMED', blocksReadiness: false, counts: { unconfirmed: 2 } },
      { condition: 'SIGNATURE_REQUEST_STUCK', blocksReadiness: false, counts: { stuck: 1 } },
    ]);
    expect(conditions(healthy({ filing: { unconfirmedTransmissions: 0, stuckSignatureRequests: 0 } }))).toEqual([]);
    expect(conditions(healthy({ filing: { state: 'UNAVAILABLE' } }))).toEqual(['FILING_BACKLOG_UNAVAILABLE']);
    // Garbage counts are not trusted as numbers.
    expect(conditions(healthy({ filing: { unconfirmedTransmissions: '3', stuckSignatureRequests: -1 } }))).toEqual([]);
  });

  it('writes one RAISED and one CLEARED line per change, with counts and no identifiers', () => {
    const lines: string[] = [];
    const tracker = createAlertTracker({ write: l => lines.push(l), now: () => new Date('2026-12-22T00:00:00Z') });
    const raised = evaluateAlerts(healthy({ filing: { unconfirmedTransmissions: 1, stuckSignatureRequests: 0 } }));
    tracker.update(raised); tracker.update(raised);
    tracker.update(evaluateAlerts(healthy()));
    expect(lines.map(l => JSON.parse(l))).toEqual([
      { type: 'taxguard.operational_alert', state: 'RAISED', condition: 'FILING_TRANSMISSION_UNCONFIRMED', blocksReadiness: false, counts: { unconfirmed: 1 }, at: '2026-12-22T00:00:00.000Z' },
      { type: 'taxguard.operational_alert', state: 'CLEARED', condition: 'FILING_TRANSMISSION_UNCONFIRMED', blocksReadiness: false, counts: { unconfirmed: 1 }, at: '2026-12-22T00:00:00.000Z' },
    ]);
  });
});
