/**
 * TaxGuard AI — Service Contracts, No-Proxy Guard & Canonical Registry Tests
 */

import fs from 'fs';
import path from 'path';
import { describe, expect, it } from 'vitest';
import { CANONICAL_AGENTS } from '../ai/registry';
import { buildWorkforceMatrix, workforceMatrixTotals } from '../ai/workforceMatrix';
import { aiWorkforceService } from '../services/aiWorkforceService';
import { api } from '../services/api';

describe('Canonical AI Registry & Explicit Typed Service Contracts', () => {
  it('preserves all 61 canonical agents (A00–A60) with A39 reserved and zero production commissioning', () => {
    expect(CANONICAL_AGENTS).toHaveLength(61);
    const ids = CANONICAL_AGENTS.map((a) => a.agent_id);
    expect(ids[0]).toBe('A00');
    expect(ids[60]).toBe('A60');
    expect(new Set(ids).size).toBe(61);

    const matrix = buildWorkforceMatrix();
    const totals = workforceMatrixTotals(matrix);
    expect(totals.totalRows).toBe(61);
    expect(totals.designed).toBe(61);
    expect(totals.locallyImplemented).toBe(60);
    expect(totals.reservedFailClosed).toBe(1);
    expect(totals.stagingAccepted).toBe(0);
    expect(totals.productionCommissioned).toBe(0);

    const a39 = matrix.find((r) => r.agentId === 'A39');
    expect(a39).toBeDefined();
    expect(a39?.locallyImplemented).toBe(false);
    expect(a39?.productionCommissioned).toBe(false);
  });

  it('contains zero generic Proxy service stubs anywhere under src/services', () => {
    const servicesDir = path.resolve(process.cwd(), 'src/services');
    const files = fs.readdirSync(servicesDir).filter((f) => f.endsWith('.ts'));
    const offenders: string[] = [];

    for (const file of files) {
      const content = fs.readFileSync(path.join(servicesDir, file), 'utf8');
      if (/\bnew\s+Proxy\b/.test(content)) {
        offenders.push(file);
      }
    }

    expect(offenders).toEqual([]);
  });

  it('exposes explicit typed methods on aiWorkforceService and api.caseAuthority', () => {
    expect(typeof aiWorkforceService.listCaseAdvisories).toBe('function');
    expect(typeof aiWorkforceService.executeAgent).toBe('function');
    expect(typeof aiWorkforceService.recordDecision).toBe('function');
    expect(typeof api.caseAuthority.getAiControlCenter).toBe('function');
    expect(typeof api.caseAuthority.listAiKillSwitches).toBe('function');
    expect(typeof api.caseAuthority.activateAiKillSwitch).toBe('function');
    expect(typeof api.caseAuthority.getAiCommandCenterMasterPlanImage).toBe('function');
  });
});
