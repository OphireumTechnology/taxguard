import { it } from 'vitest';
import { rejects, strictEqual } from 'node:assert';
import { submitA11Snapshot, previewA11Evidence, dispatchA11EvidenceDraft, saveA11ReviewSnapshot } from '../server/ai/workforce/a11EvidenceDraft';

const scope = { tenant_id: 'firm', client_id: 'client', tax_case_id: 'case', tax_year: 2026 };
const id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const row = { ...scope, source_id: id, document_record_id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
  document_status: 'VERIFIED', quarantine_status: 'CLEAN', document_version: 2, source_hash: 'a'.repeat(64) } as const;
const request = { scope, evidence_source_ids: [id], evidence_versions: [row],
  case_facts: [{ factKey: 'income', value: 0, sourceId: id, sourceVersion: 2 }] };
const reader: Parameters<typeof dispatchA11EvidenceDraft>[0] = {
  verifyActor: async () => ({ uid: 'staff', role: 'accountant', tenant_id: 'firm', status: 'active' }),
  loadCase: async () => ({ ...scope, active_stage: 3, status: 'ACTIVE', case_record_id: 'record',
    engagement_id: 'engagement', client_uid: 'customer', preparer_uid: 'staff', reviewer_uid: 'other' }),
  isStaffAssigned: async () => true,
  getKillSwitches: async () => ({ global_stop: false, stopped_agents: [], stopped_stages: [], stopped_tools: [] }),
  loadEvidence: async () => [row],
};

it('returns an advisory draft pinned to the server version', async () => {
  const result = await dispatchA11EvidenceDraft(reader, 'test', request);
  strictEqual(result.draft.structuredResult?.linkedCount, 1);
  strictEqual(result.snapshot.pins[0]?.document_version, 2);
});

it('ignores claimed clearance and rejects foreign evidence', async () => {
  for (const patch of [{ quarantine_status: 'QUARANTINED' }, { tenant_id: 'foreign' }] as const) {
    await rejects(dispatchA11EvidenceDraft({ ...reader, loadEvidence: async () => [{ ...row, ...patch }] },
      'test', request), { code: 'tenant_id' in patch ? 'WORKFORCE_EVIDENCE_SCOPE_MISMATCH' : 'WORKFORCE_EVIDENCE_QUARANTINED' });
  }
});

it('denies unassigned staff before reading documents', async () => {
  let reads = 0;
  await rejects(dispatchA11EvidenceDraft({ ...reader, isStaffAssigned: async () => false,
    loadEvidence: async () => { reads++; return [row]; } }, 'test', request),
  { code: 'WORKFORCE_CASE_NOT_ASSIGNED' });
  strictEqual(reads, 0);
});

const timeout = () => Object.assign(new Error('read timed out'), { code: 'ETIMEDOUT' });

it('rechecks assignment and recovers one transient evidence read', async () => {
  let reads = 0;
  let checks = 0;
  const result = await dispatchA11EvidenceDraft({ ...reader,
    isStaffAssigned: async () => { checks++; return true; },
    loadEvidence: async () => { if (++reads === 1) throw timeout(); return [row]; },
  }, 'test', request);
  strictEqual(reads, 2);
  strictEqual(checks, 3);
  strictEqual(result.draft.structuredResult?.linkedCount, 1);
});

it('stops before retry when assignment is withdrawn', async () => {
  let reads = 0;
  await rejects(dispatchA11EvidenceDraft({ ...reader,
    isStaffAssigned: async () => reads === 0,
    loadEvidence: async () => { reads++; throw timeout(); },
  }, 'test', request), { code: 'WORKFORCE_CASE_NOT_ASSIGNED' });
  strictEqual(reads, 1);
});

it('bounds transient retries and propagates permanent errors immediately', async () => {
  for (const [error, expected] of [[timeout(), 2], [new Error('denied'), 1]] as const) {
    let reads = 0;
    await rejects(dispatchA11EvidenceDraft({ ...reader,
      loadEvidence: async () => { reads++; throw error; },
    }, 'test', request), (caught: unknown) => caught === error);
    strictEqual(reads, expected);
  }
});

it('refreshes a pinned draft only against the same evidence', async () => {
  const { snapshot } = await dispatchA11EvidenceDraft(reader, 'test', request);
  const pinned = { ...request, expectedEvidenceFingerprint: snapshot.fingerprint };
  const refreshed = await dispatchA11EvidenceDraft(reader, 'test', pinned);
  strictEqual(refreshed.snapshot.fingerprint, snapshot.fingerprint);
  for (const patch of [{ document_version: 3 }, { source_hash: 'b'.repeat(64) },
    { document_record_id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc' }]) {
    await rejects(dispatchA11EvidenceDraft({ ...reader,
      loadEvidence: async () => [{ ...row, ...patch }],
    }, 'test', pinned), { code: 'WORKFORCE_EVIDENCE_CHANGED' });
  }
});

it('checks the original fingerprint after a transient read failure', async () => {
  const { snapshot } = await dispatchA11EvidenceDraft(reader, 'test', request);
  let reads = 0;
  await rejects(dispatchA11EvidenceDraft({ ...reader,
    loadEvidence: async () => {
      if (++reads === 1) throw timeout();
      return [{ ...row, source_hash: 'b'.repeat(64) }];
    },
  }, 'test', { ...request, expectedEvidenceFingerprint: snapshot.fingerprint }),
  { code: 'WORKFORCE_EVIDENCE_CHANGED' });
  strictEqual(reads, 2);
});

it('withholds drafts when assignment is revoked during either successful read', async () => {
  for (const retry of [false, true]) {
    let assigned = true;
    let reads = 0;
    await rejects(dispatchA11EvidenceDraft({ ...reader,
      isStaffAssigned: async () => assigned,
      loadEvidence: async () => {
        reads++;
        if (retry && reads === 1) throw timeout();
        assigned = false;
        return [row];
      },
    }, 'test', request), { code: 'WORKFORCE_CASE_NOT_ASSIGNED' });
    strictEqual(reads, retry ? 2 : 1);
  }
});

it('rejects a different authorized identity after evidence retrieval', async () => {
  let changed = false;
  await rejects(dispatchA11EvidenceDraft({ ...reader,
    verifyActor: async token => ({ ...(await reader.verifyActor(token))!, uid: changed ? 'other' : 'staff' }),
    loadEvidence: async () => { changed = true; return [row]; },
  }, 'test', request), { code: 'WORKFORCE_DRAFT_CONTEXT_CHANGED' });
});

it('binds review to fact values and the assigned preparer even with unchanged documents', async () => {
  const first = await dispatchA11EvidenceDraft(reader, 'test', request);
  if (!first.reviewFingerprint) throw new Error('Missing review fingerprint');
  const pinned = { ...request, expectedReviewFingerprint: first.reviewFingerprint };
  strictEqual((await dispatchA11EvidenceDraft(reader, 'test', pinned)).reviewFingerprint,
    first.reviewFingerprint);
  await rejects(dispatchA11EvidenceDraft(reader, 'test', {
    ...pinned, case_facts: request.case_facts.map(fact => ({ ...fact, value: 1 })),
  }), { code: 'WORKFORCE_REVIEW_CHANGED' });
  await rejects(dispatchA11EvidenceDraft({ ...reader,
    loadCase: async (...args) => ({ ...(await reader.loadCase(...args))!, preparer_uid: 'new' }),
  }, 'test', pinned), { code: 'WORKFORCE_REVIEW_CHANGED' });
});

it('limits confirmation eligibility to the preparer with complete, current workpaper links', async () => {
  const linked = { ...request, case_facts: request.case_facts.map(fact => ({
    ...fact, workpaperId: 'wp1', requirementId: 'req1',
  })) };
  strictEqual((await dispatchA11EvidenceDraft(reader, 'test', linked)).reviewBlocker, null);
  strictEqual((await dispatchA11EvidenceDraft(reader, 'test', request)).reviewBlocker,
    'WORKPAPER_LINKS_REQUIRED');
  strictEqual((await dispatchA11EvidenceDraft({ ...reader,
    loadCase: async (...args) => ({ ...(await reader.loadCase(...args))!, preparer_uid: 'alternate' }),
  }, 'test', linked)).reviewBlocker, 'PREPARER_REQUIRED');
  strictEqual((await dispatchA11EvidenceDraft({ ...reader,
    loadEvidence: async () => [{ ...row, document_version: 3 }],
  }, 'test', linked)).reviewBlocker, 'EVIDENCE_REQUIRES_CORRECTION');
});

it('saves only a current preparer snapshot without raw facts or approval', async () => {
  const linked = { ...request, case_facts: request.case_facts.map(fact => ({
    ...fact, value: 'private-value', requirementId: 'req', workpaperId: 'wp',
  })) };
  const { reviewFingerprint } = await dispatchA11EvidenceDraft(reader, 'test', linked);
  if (!reviewFingerprint) throw new Error('Missing fingerprint');
  const pinned = { ...linked, expectedReviewFingerprint: reviewFingerprint };
  let writes = 0;
  type Store = Parameters<typeof saveA11ReviewSnapshot>[1];
  let persisted: Awaited<ReturnType<Store['getAdvisory']>> = null;
  const store: Store = {
    getAdvisory: async (tenant, key) => {
      strictEqual(tenant, scope.tenant_id);
      strictEqual(key, persisted?.advisory_id);
      return persisted;
    },
    saveAdvisory: async advisory => {
      writes++;
      strictEqual(JSON.stringify(advisory).includes('private-value'), false);
      strictEqual(advisory.permitted_decisions.length, 0);
      strictEqual(advisory.evidence_pins[0]?.document_version, 2);
      persisted = structuredClone(advisory);
      return advisory;
    },
  };
  await saveA11ReviewSnapshot(reader, store, 'test', pinned);
  await rejects(saveA11ReviewSnapshot(reader, store, 'test', { ...pinned,
    expectedReviewFingerprint: '0'.repeat(64) }), { code: 'WORKFORCE_REVIEW_CHANGED' });
  strictEqual(writes, 1);
});

it('rejects missing, cross-case and altered snapshots despite a successful write response', async () => {
  const linked = { ...request, case_facts: request.case_facts.map(fact => ({
    ...fact, requirementId: 'req', workpaperId: 'wp',
  })) };
  const { reviewFingerprint } = await dispatchA11EvidenceDraft(reader, 'test', linked);
  if (!reviewFingerprint) throw new Error('Missing fingerprint');
  type Store = Parameters<typeof saveA11ReviewSnapshot>[1];
  for (const mode of ['missing', 'case', 'pins', 'policy', 'response']) {
    let saved: Parameters<Store['saveAdvisory']>[0];
    await rejects(saveA11ReviewSnapshot(reader, {
      saveAdvisory: async row => {
        saved = row;
        return mode === 'response' ? { ...row, requested_by: 'different' } : row;
      },
      getAdvisory: async () => {
        if (mode === 'missing') return null;
        if (mode === 'case') return { ...saved, scope: { ...saved.scope, tax_case_id: 'other' } };
        if (mode === 'pins') return { ...saved, evidence_pins: [] };
        return { ...saved, permitted_decisions: ['ACKNOWLEDGE'] as const };
      },
    }, 'test', { ...linked, expectedReviewFingerprint: reviewFingerprint }),
    { code: mode === 'response' ? 'WORKFORCE_SNAPSHOT_MISMATCH' : 'WORKFORCE_SNAPSHOT_READBACK_FAILED' });
  }
});

it('reconciles a lost acknowledgement once without replaying the insert', async () => {
  const linked = { ...request, case_facts: request.case_facts.map(fact => ({
    ...fact, requirementId: 'req', workpaperId: 'wp',
  })) };
  const { reviewFingerprint } = await dispatchA11EvidenceDraft(reader, 'test', linked);
  if (!reviewFingerprint) throw new Error('Missing fingerprint');
  type Store = Parameters<typeof saveA11ReviewSnapshot>[1];
  for (const mode of ['committed', 'missing', 'revoked', 'denied', 'retry', 'lateRevocation', 'outage']) {
    let writes = 0;
    let reads = 0;
    let saved: Parameters<Store['saveAdvisory']>[0];
    const result = saveA11ReviewSnapshot({ ...reader,
      isStaffAssigned: async () => mode === 'lateRevocation' ? reads === 0 : mode !== 'revoked' || writes === 0,
    }, {
      saveAdvisory: async row => {
        writes++;
        saved = row;
        if (mode === 'denied') throw new Error('denied');
        throw timeout();
      },
      getAdvisory: async (tenant, key) => {
        reads++;
        strictEqual(tenant, scope.tenant_id);
        strictEqual(key, saved.advisory_id);
        if (mode === 'outage' || (mode === 'retry' && reads === 1)) throw timeout();
        return mode === 'missing' ? null : saved;
      },
    }, 'test', { ...linked, expectedReviewFingerprint: reviewFingerprint });
    if (mode === 'outage') await rejects(result, { code: 'ETIMEDOUT' });
    else if (mode === 'committed' || mode === 'retry') strictEqual((await result).reviewFingerprint, reviewFingerprint);
    else if (mode === 'denied') await rejects(result, /denied/);
    else await rejects(result, { code: mode === 'revoked' || mode === 'lateRevocation'
      ? 'WORKFORCE_CASE_NOT_ASSIGNED' : 'WORKFORCE_SNAPSHOT_READBACK_FAILED' });
    strictEqual(writes, 1);
    strictEqual(reads, mode === 'retry' || mode === 'outage' ? 2 : ['committed', 'missing', 'lateRevocation'].includes(mode) ? 1 : 0);
  }
});

it('limits A11 previews to session scope and omits raw evidence and facts', async () => {
  const body = { scope, evidence_source_ids: [id], case_facts: request.case_facts };
  const preview = await previewA11Evidence(reader, 'test', 'firm', body);
  strictEqual(preview.linkedCount, 1);
  strictEqual(preview.human_review_required, true);
  strictEqual(JSON.stringify(preview).includes(id), false);
  strictEqual(JSON.stringify(preview).includes('income'), false);
  await rejects(previewA11Evidence(reader, 'test', 'foreign', body), { code: 'WORKFORCE_TENANT_MISMATCH' });
  await rejects(previewA11Evidence(reader, 'test', 'firm', request), { code: 'WORKFORCE_INVALID_PREVIEW' });
  await rejects(previewA11Evidence(reader, 'test', 'firm', { ...body, case_facts: [] }),
    { code: 'WORKFORCE_INVALID_CASE_FACTS' });
});

it('accepts a pinned preparer preview and rejects unauthorized or changed submissions before writing', async () => {
  const body = { scope, evidence_source_ids: [id], case_facts: request.case_facts.map(fact => ({
    ...fact, requirementId: 'req', workpaperId: 'wp',
  })) };
  const preview = await previewA11Evidence(reader, 'test', 'firm', body);
  const pinned = { ...body, expectedReviewFingerprint: preview.reviewFingerprint };
  type Store = Parameters<typeof submitA11Snapshot>[1];
  let writes = 0;
  let saved: Awaited<ReturnType<Store['getAdvisory']>> = null;
  const store: Store = {
    saveAdvisory: async row => { writes++; saved = row; return row; },
    getAdvisory: async () => saved,
  };
  await rejects(submitA11Snapshot(reader, store, 'test', 'firm', body), { code: 'WORKFORCE_REVIEW_PIN_REQUIRED' });
  await rejects(submitA11Snapshot(reader, store, 'test', 'other', pinned), { code: 'WORKFORCE_TENANT_MISMATCH' });
  await rejects(submitA11Snapshot(reader, store, 'test', 'firm', { ...pinned, decision: 'APPROVE_PROPOSAL' }),
    { code: 'WORKFORCE_INVALID_PREVIEW' });
  await rejects(submitA11Snapshot(reader, store, 'test', 'firm', {
    ...pinned, case_facts: body.case_facts.map(fact => ({ ...fact, value: 123 })),
  }), { code: 'WORKFORCE_REVIEW_CHANGED' });
  strictEqual(writes, 0);
  const receipt = await submitA11Snapshot(reader, store, 'test', 'firm', pinned);
  strictEqual(receipt.human_review_required, true);
  strictEqual(receipt.reviewFingerprint, preview.reviewFingerprint);
  strictEqual(writes, 1);
});

for (const patch of [{ client_uid: 'replacement' }, { reviewer_uid: 'replacement' }]) {
  it('withholds A11 drafts after case reassignment ' + JSON.stringify(patch), async () => {
    let reads = 0;
    const env: typeof reader = {
      ...reader,
      loadCase: async (...args) => ({ ...(await reader.loadCase(...args))!, ...(reads ? patch : {}) }),
      loadEvidence: async () => { reads++; return [row]; },
    };
    await rejects(dispatchA11EvidenceDraft(env, 'test', request), { code: 'WORKFORCE_DRAFT_CONTEXT_CHANGED' });
    strictEqual(reads, 1);
    reads = 0;
    await rejects(dispatchA11EvidenceDraft({ ...env, loadEvidence: async () => {
      reads++;
      throw Object.assign(new Error('timeout'), { code: 'ETIMEDOUT' });
    } }, 'test', request), { code: 'WORKFORCE_RETRY_CONTEXT_CHANGED' });
    strictEqual(reads, 1);
  });
}

for (const change of [{ client_uid: 'another-client' }, { reviewer_uid: 'another-reviewer' },
  { status: 'IN_REVIEW' }] as const) {
  it('requires a fresh A11 preview after ' + JSON.stringify(change), async () => {
    const first = await dispatchA11EvidenceDraft(reader, 'test', request);
    if (!first.reviewFingerprint) throw new Error('Missing review fingerprint');
    const changed: typeof reader = {
      ...reader,
      loadCase: async (...args) => ({ ...(await reader.loadCase(...args))!, ...change }),
    };
    const pinned = { ...request, expectedReviewFingerprint: first.reviewFingerprint };
    await rejects(dispatchA11EvidenceDraft(changed, 'test', pinned), { code: 'WORKFORCE_REVIEW_CHANGED' });
    strictEqual((await dispatchA11EvidenceDraft(reader, 'test', pinned)).reviewFingerprint, first.reviewFingerprint);
  });
}


it('revalidates reviewed actor and case context at the snapshot write boundary', async () => {
  const body = { scope, evidence_source_ids: [id], case_facts: request.case_facts.map(fact => ({
    ...fact, requirementId: 'req', workpaperId: 'wp',
  })) };
  const preview = await previewA11Evidence(reader, 'test', 'firm', body);
  const pinned = { ...body, expectedReviewFingerprint: preview.reviewFingerprint };
  for (const mode of ['identity', 'reassignment', 'revoked', 'stop-write', 'stop-read'] as const) {
    let gates = 0;
    let assigned = true;
    let writes = 0;
    const env: typeof reader = {
      ...reader,
      verifyActor: async token => ({ ...(await reader.verifyActor(token))!,
        uid: gates >= 2 && mode === 'identity' ? 'replacement' : 'staff' }),
      loadCase: async (...args) => ({ ...(await reader.loadCase(...args))!,
        reviewer_uid: gates >= 2 && mode === 'reassignment' ? 'replacement-reviewer' : 'other' }),
      isStaffAssigned: async () => assigned,
      getKillSwitches: async (...args) => {
        const stops = await reader.getKillSwitches(...args);
        if (++gates === 3) {
          if (mode === 'revoked') assigned = false;
          if (mode === 'stop-write') return { ...stops, stopped_tools: ['saveAdvisory'] };
          if (mode === 'stop-read') return { ...stops, stopped_tools: ['getAdvisory'] };
        }
        return stops;
      },
    };
    await rejects(submitA11Snapshot(env, {
      saveAdvisory: async row => { writes++; return row; },
      getAdvisory: async () => { throw new Error('must not read'); },
    }, 'test', 'firm', pinned), {
      code: mode === 'revoked' ? 'WORKFORCE_CASE_NOT_ASSIGNED'
        : mode.startsWith('stop-') ? 'WORKFORCE_KILL_SWITCH_ACTIVE' : 'WORKFORCE_DRAFT_CONTEXT_CHANGED',
    });
    strictEqual(writes, 0, mode);
  }
});

it('withholds A11 readback and receipt when assignment is withdrawn at a readback gate', async () => {
  const body = { scope, evidence_source_ids: [id], case_facts: request.case_facts.map(fact => ({
    ...fact, requirementId: 'req', workpaperId: 'wp',
  })) };
  const preview = await previewA11Evidence(reader, 'test', 'firm', body);
  const pinned = { ...body, expectedReviewFingerprint: preview.reviewFingerprint };
  type Store = Parameters<typeof submitA11Snapshot>[1];
  for (const gate of [4, 5]) {
    let gates = 0;
    let assigned = true;
    let writes = 0;
    let reads = 0;
    let saved: Awaited<ReturnType<Store['getAdvisory']>> = null;
    await rejects(submitA11Snapshot({
      ...reader,
      isStaffAssigned: async () => assigned,
      getKillSwitches: async (...args) => {
        if (++gates === gate) assigned = false;
        return reader.getKillSwitches(...args);
      },
    }, {
      saveAdvisory: async row => { writes++; saved = row; return row; },
      getAdvisory: async () => { reads++; return saved; },
    }, 'test', 'firm', pinned), { code: 'WORKFORCE_CASE_NOT_ASSIGNED' });
    strictEqual(writes, 1); // Never replay an already committed snapshot.
    strictEqual(reads, gate === 4 ? 0 : 1);
  }
});
