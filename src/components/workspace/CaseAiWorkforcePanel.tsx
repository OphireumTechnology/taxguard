import { prepareWorkforceRationale } from '../../shared/a10ReviewHistory';
import { A09_STAGES, confirmsWorkforceDecision, readA09Review } from '../../shared/a09Review';
import { depreciationComparison, depreciationProposalApproval } from '../../ai/depreciationReview';
import { estimateTax, validEstimate, type EstimatePin } from '../../ai/estimatedTax';
import { calculationIsConsistent } from '../../ai/calculationEvidence';
import { planningIsConsistent, planningProposalApproval } from '../../ai/planningComparison';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { buildWorkforceMatrix } from '../../ai/workforceMatrix';
import type { AgentId } from '../../ai/types';
import { AGENT_INPUT_FIELDS } from '../../ai/agentInputFields';
import { repeatedRequestKey } from '../../hooks/repeatedRequestKey';
import {
  aiWorkforceService, reviewA11Link,
  workforceErrorMessage,
  type ClientWorkforceAdvisory,
  type ClientWorkforceScope,
} from '../../services/aiWorkforceService';

import { CaseDocumentChoices, CaseDocumentSelect } from './CaseDocumentChoices';
import { DiagnosticsReview, ExceptionsReview, MappingReview, ReleaseReview, RiskReview, canApproveMapping, diagnosticsDetails, exceptionDetails, mappingDetails, riskDetails } from './ReturnEvidenceReviews';
import { AccountingWorkforceAdvisoryView } from './AccountingWorkforceAdvisoryView';
import { A17ResearchCitationsView, type A17ResearchData } from './A17ResearchCitationsView';
import { A24DepreciationEvidenceView, type A24EvidencePin } from './A24DepreciationEvidenceView';
import { A48PaymentEvidenceView, canAcknowledgePaymentEvidence } from './A48PaymentEvidenceView';
import { A49ArchiveEvidenceView, canAcknowledgeArchiveEvidence } from './A49ArchiveEvidenceView';

interface CaseAiWorkforcePanelProps {
  tenantId: string;
  clientId: string;
  caseId: string;
  taxYear: number;
  activeStage: number;
}

/**
 * Case-level bounded AI Workforce panel covering Batches 1–5 (A00–A50, excluding reserved A39).
 * All outputs remain strictly advisory with human review required; zero authoritative mutations.
 */
export const CaseAiWorkforcePanel: React.FC<CaseAiWorkforcePanelProps> = props => (
  <ScopedWorkforcePanel key={JSON.stringify([props.tenantId, props.clientId, props.caseId, props.taxYear, props.activeStage])} {...props} />
);

const ScopedWorkforcePanel: React.FC<CaseAiWorkforcePanelProps> = ({
  tenantId,
  clientId,
  caseId,
  taxYear,
  activeStage,
}) => {
  const caseAgents = useMemo(
    () =>
      buildWorkforceMatrix().filter(
        r => r.batchId !== 'BATCH_6_ADMIN_GOVERNANCE' && r.agentId !== 'A10' && (r.agentId !== 'A09' || A09_STAGES.includes(activeStage)),
      ),
    [activeStage],
  );

  const [selectedAgent, setSelectedAgent] = useState<AgentId>('A00');
  const [sources, setSources] = useState('');
  const [payloadJson, setPayloadJson] = useState('{}');
  const [advisories, setAdvisories] = useState<ClientWorkforceAdvisory[]>([]);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ error: boolean; text: string } | null>(null);
  const [decisionNote, setDecisionNote] = useState<Record<string, string>>({});
  // The same request keeps its key until the server confirms it, so that a repeated click after a lost answer is one advice.
  const requestKey = useRef(repeatedRequestKey()).current;

  const scope: ClientWorkforceScope = {
    tenant_id: tenantId,
    client_id: clientId,
    tax_case_id: caseId,
    tax_year: taxYear,
  };

  const load = useCallback(async () => {
    if (!tenantId || !clientId || !caseId) return;
    setLoading(true);
    try {
      const res = await aiWorkforceService.listCaseAdvisories(scope);
      setAdvisories(res.items);
    } catch (error) {
      setNotice({ error: true, text: workforceErrorMessage(error) });
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tenantId, clientId, caseId, taxYear]);

  useEffect(() => {
    void load();
  }, [load]);

  const currentRow = caseAgents.find(a => a.agentId === selectedAgent);

  const handleRun = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    const ids = sources.toLowerCase().split(/[\s,]+/).filter(Boolean);
    if (ids.length > 50 || new Set(ids).size !== ids.length ||
        ids.some(id => !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(id))) {
      setNotice({ error: true, text: 'Enter up to 50 distinct evidence source UUIDs.' });
      return;
    }
    let parsedPayload: Record<string, unknown> = {};
    try {
      const parsed = JSON.parse(payloadJson || '{}');
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        throw new Error('Object required');
      }
      parsedPayload = parsed as Record<string, unknown>;
    } catch {
      setNotice({ error: true, text: 'Parameters must be a valid JSON object (metadata only; no raw documents or secrets).' });
      return;
    }

    setBusy(true);
    setNotice(null);
    try {
      const res = await aiWorkforceService.executeAgent(selectedAgent, {
        idempotency_key: requestKey.keyFor([selectedAgent, scope, activeStage, ids, parsedPayload]),
        request_id: `wf-${selectedAgent}-${Date.now()}`,
        scope,
        workflow_stage: activeStage,
        evidence_source_ids: ids,
        payload: parsedPayload,
      });
      requestKey.confirmed();
      setNotice({
        error: false,
        text: `${res.advisory.agent_id} (${res.advisory.agent_name}) advisory recorded. Human review required.`,
      });
      await load();
    } catch (error) {
      requestKey.failed(error);
      setNotice({ error: true, text: workforceErrorMessage(error) });
    } finally {
      setBusy(false);
    }
  };

  const handleDecide = async (advisory: ClientWorkforceAdvisory, decision: string) => {
    if (busy) return;
    const rationale = prepareWorkforceRationale(advisory.agent_id, decisionNote[advisory.advisory_id]);
    if (!rationale) {
      setNotice({ error: true, text: 'Enter a human review rationale of at least 10 characters.' });
      return;
    }
    setBusy(true);
    setNotice(null);
    try {
      const response = await aiWorkforceService.recordDecision(advisory.advisory_id, {
        request_id: `wf-dec-${Date.now()}`,
        agent_id: advisory.agent_id,
        scope,
        expected_evidence_fingerprint: advisory.evidence_fingerprint,
        decision,
        rationale,
      });
      if ((advisory.agent_id === 'A09' || advisory.agent_id === 'A34') &&
          !confirmsWorkforceDecision(advisory.agent_id, response?.decision, advisory, decision, rationale)) {
        setNotice({ error: true, text: `Could not confirm the ${advisory.agent_id} decision. Check the review history before retrying.` });
        return;
      }
      setNotice({ error: false, text: `Recorded human decision (${decision}) for ${advisory.agent_id}.` });
      setDecisionNote(prev => ({ ...prev, [advisory.advisory_id]: '' }));
      await load();
    } catch (error) {
      setNotice({ error: true, text: workforceErrorMessage(error) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <section
      aria-labelledby="case-ai-workforce-heading"
      data-testid="case-ai-workforce-panel"
      className="mt-4 rounded-xl border border-slate-700/80 bg-[#071A2E]/90 p-4 text-xs text-slate-200 space-y-3"
    >
      <header className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h4 id="case-ai-workforce-heading" className="text-sm font-bold text-[#D4A843]">
            Case AI Workforce Advisories (Batches 1–5 · A00–A50)
          </h4>
          <p className="text-slate-300">
            Bounded deterministic domain advisories scoped to this tenant, client, case, and tax year ({taxYear}). Every output requires independent human review.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void load()}
          disabled={loading}
          className="rounded-lg border border-slate-600 px-2.5 py-1 text-slate-200 hover:border-[#D4A843]"
        >
          {loading ? 'Loading…' : 'Refresh'}
        </button>
      </header>

      {activeStage >= 2 && activeStage <= 6 && <EvidenceLinkForm scope={scope} />}

      {notice && (
        <p
          role={notice.error ? 'alert' : 'status'}
          className={`rounded-lg border p-2 ${
            notice.error
              ? 'border-red-500/40 bg-red-950/30 text-red-200'
              : 'border-emerald-500/40 bg-emerald-950/30 text-emerald-200'
          }`}
        >
          {notice.text}
        </p>
      )}

      <form onSubmit={handleRun} className="space-y-2">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
          <label className="block space-y-1">
            <span className="text-slate-300 font-medium">Select application agent</span>
            <select
              value={selectedAgent}
              disabled={busy}
              onChange={e => { setSelectedAgent(e.target.value as AgentId); setSources(''); setPayloadJson('{}'); setNotice(null); }}
              className="w-full rounded-lg border border-slate-600 bg-[#06182B] px-2.5 py-1.5 text-white"
            >
              {caseAgents.map(row => (
                <option key={row.agentId} value={row.agentId} disabled={!row.locallyImplemented}>
                  {row.agentId} — {row.overviewName} ({row.workflowStages}){!row.locallyImplemented ? ' [RESERVED]' : ''}
                </option>
              ))}
            </select>
          </label>
          <div className="rounded-lg border border-slate-700/80 bg-[#06182B]/70 p-2 text-slate-300">
            <p className="font-semibold text-white">{currentRow?.overviewName}</p>
            <p className="mt-0.5">{currentRow?.humanReviewerAndPermittedDecisions}</p>
            <p className="mt-0.5 text-slate-400">{currentRow?.openDependencyOrOwnerDecision}</p>
          </div>
        </div>

        <CaseDocumentChoices scope={scope} value={sources} onChange={setSources} max={50} disabled={busy} />
        <label className="block space-y-1">
          <span>Authorized evidence source IDs (up to 50 UUIDs, separated by commas or spaces)</span>
          <input value={sources} disabled={busy} maxLength={2048} onChange={e => setSources(e.target.value)}
            className="w-full rounded-lg border border-slate-600 bg-[#06182B] px-2.5 py-1.5 text-white" />
        </label>
        <label className="block space-y-1">
          <span className="text-slate-300 font-medium">Bounded metadata parameters (JSON, no raw documents/secrets)</span>
          <span className="block text-slate-300">{selectedAgent} {AGENT_INPUT_FIELDS[selectedAgent]?.length ? `accepts: ${AGENT_INPUT_FIELDS[selectedAgent]!.join(', ')}.` : 'needs no parameters.'} Amounts are whole cents.</span>
          {selectedAgent === 'A26' && <span className="block text-slate-300">For 2025, select supporting records. Enter filing_status, prior_year_tax_cents, prior_year_agi_cents, projected_current_tax_cents net of credits, expected_withholding_cents and estimated_payments_cents already paid. Confirm regular_individual_rules and full_prior_return only for ordinary calendar-year estimates with a 12-month prior return. Payments apply oldest first. In estimate_fact_evidence, name the documents for each entry, for example {'{'}"prior_year_tax_cents": ["document id"]{'}'}. In payment_receipts, give tax_year, source_id, amount_cents and payment_date (YYYY-MM-DD) for each payment, each with its own document. Enter an empty list if nothing was paid.</span>}
          {selectedAgent === 'A27' && <span className="block text-slate-300">Enter baseline_tax_cents, scenario_tax_cents, strategy_name, rule_set, assumptions and implementation_cost_cents (0 only if it really costs nothing). Up to nine more scenarios go into alternatives. Approval of the comparison needs planning_evidence: for the baseline and for each scenario the source_id, tax_year, calculation_ref, rule_set and total_tax_cents of its calculation, a cost_evidence for each scenario, and the documents in assumptions_source_id and rule_set_source_id.</span>}
          {selectedAgent === 'A28' && <span className="block text-slate-300">Enter computed_total_tax_cents, total_payments_and_credits_cents, reported_balance_due_cents and reported_refund_cents, the single amounts in tax_components_cents and payment_components_cents, and snapshot_source_id, engine_version and rule_set_id. In calculation_evidence, add tax_year, snapshot_ref, the first calculation in primary_output, and a document for each single amount in tax_component_evidence and payment_component_evidence (component_index from 0, component_id, amount_cents, source_id). Put a second calculation into comparison_output.</span>}
          {selectedAgent === 'A29' && <span className="block text-slate-300">Enter selected_forms (form_id, depends_on, mapping_source_id), required_forms, open_blocking_exceptions and true or false for verified_facts_complete, approved_calculation_run and form_mapping_complete. In assembly_evidence, add tax_year and the documents and references behind them: facts, calculation, case_approval and one entry per form in mappings. The approvals themselves are decided on the pages of the case, not here.</span>}
          {selectedAgent === 'A30' && <span className="block text-slate-300">Enter form_id, the amounts in fact_values and, for each one, its document in fact_source_ids and the version in fact_source_versions. Put the amounts of an earlier draft into previous_values. In mapping_evidence, add form_id, tax_year, snapshot_ref, the list of lines in schema, its approval in rule_approval, one entry per line in lines and the earlier draft in previous_snapshot.</span>}
          {selectedAgent === 'A31' && <span className="block text-slate-300">Enter the figures of the draft return and its document in snapshot_source_id. List each W-2 in w2_workpapers. In diagnostic_evidence, add snapshot_ref, tax_year, return_form, the draft in snapshot, the list of checks in rule_profile, and w2_workpapers and schedule_c_workpapers, each with document, version and checksum.</span>}
          {selectedAgent === 'A32' && <span className="block text-slate-300">List each problem in exceptions with code and severity (LOW, INFO, WARNING, MEDIUM, MATERIAL, HIGH or CRITICAL), task_id, rule_version, failure_ref, and its document in source_id, document_version and source_hash. The server compares the length of the list with the open points of the case.</span>}
          {selectedAgent === 'A33' && <span className="block text-slate-300">Enter gross_income_cents, disputed_position_cents, has_foreign_reporting, open_exceptions, and their number per severity in open_exceptions_by_severity, for example {'{'}"HIGH": 1{'}'}. In risk_signal_evidence, name for gross_income_cents, disputed_position_cents, has_foreign_reporting and open_exceptions_by_severity the document with source_id, document_version and source_hash.</span>}
          {['A34', 'A35', 'A36', 'A37', 'A38'].includes(selectedAgent) && <span className="block text-slate-300">The server compares your entries with the records of the case: open points, diagnostics, approval, quality control, final authorization and signatures.</span>}
          {selectedAgent === 'A25' && <span className="block text-slate-300">Enter annual form_941_total_wages_cents, form_w3_total_wages_cents, form_941_withheld_cents and form_w3_withheld_cents for federal income tax. In quarters, supply tax_year, quarter (1–4), selected source_id, wages_cents, withheld_cents, register_wages_cents and register_withheld_cents. Add register_source_id, the separate document of the payroll register. Omit unavailable periods. In annual_payroll_evidence, name the documents for each annual entry, for example {'{'}"form_w3_total_wages_cents": ["document id"]{'}'}.</span>}
          {selectedAgent === 'A24' && <span className="block text-slate-300">Enter cost_basis_cents and recovery_period_years. For a 2025 five-year asset comparison, select asset evidence and enter placed_in_service (YYYY-MM-DD), depreciable_basis_cents after business use and elections, and confirmed true/false values for full_calendar_year, half_year_convention, gds_200_eligible and held_at_year_end. Leave unknown facts out. Approval of the comparison needs a document for every entry: in asset_evidence, name them, for example {'{'}"cost_basis_cents": ["document id"]{'}'}. business_use_bps is optional, in hundredths of a percent. To compare with another calculation, name it in engine_source_id and enter engine_first_year_straight_line_cents and engine_first_year_declining_balance_200_cents.</span>}
          {selectedAgent === 'A23' && <span className="block text-slate-300">Enter filing_status (SINGLE, MFJ, MFS, HOH or QSS), credit_magi_cents (Schedule 8812 line 3), qualifying_children_under_17 and other_qualifying_dependents. Use zero for confirmed empty counts. Do not enter SSNs. In credit_evidence, name the documents for each entry, for example {'{'}"credit_magi_cents": ["document id"]{'}'}. Optionally add reported_carryover_cents. To compare with another calculation, name it in engine_source_id and enter engine_pre_limit_combined_cents, or engine_pre_limit_ctc_cents for children only.</span>}
          {selectedAgent === 'A22' && <span className="block text-slate-300">Enter filing_status (SINGLE, MFJ, MFS, HOH or QSS), state_local_tax_paid_cents, salt_magi_cents, mortgage_interest_cents and charitable_contributions_cents. Omit unknown amounts. In deduction_evidence, name the documents for each entry, for example {'{'}"mortgage_interest_cents": ["document id"]{'}'}.</span>}
          {selectedAgent === 'A21' && <span className="block text-slate-300">Enter w2_wages_cents, schedule_c_net_cents and investment_income_cents. Supply net_se_earnings_cents (2025) or schedule_se_line_4c_cents (later years) and church_employee_income_cents separately for screening. To compare with the return, add reported_income_subtotal_cents. Omit unknown amounts; enter 0 if the amount really is zero. In income_fact_evidence, name the documents for each entry, for example {'{'}"w2_wages_cents": ["document id"]{'}'}.</span>}
          {selectedAgent === 'A20' && (
            <span className="block text-slate-300">
              Enter entity_type and owner_count. For LLCs include llc_tax_classification
              (PARTNERSHIP, DISREGARDED, S_CORP or C_CORP). Link election_source_id to a selected document
              and add election_effective_date (YYYY-MM-DD). In entity_fact_evidence, name the documents for each
              entry, for example {'{'}"owner_count": ["document id"]{'}'}.
            </span>
          )}
          {selectedAgent === 'A19' && <span className="block text-slate-300">Use two-letter codes for resident_state and income_source_states. Each optional state_adjustments entry needs state, additions_cents and subtractions_cents, and can name its documents in evidence_source_ids. In jurisdiction_evidence, name the documents for each state, for example {'{'}"state": "NY", "income_source_ids": ["document id"]{'}'}, and residency_source_ids for the home state.</span>}
          {selectedAgent === 'A18' && <span className="block text-slate-300">Enter filing_status (SINGLE, MFJ, MFS or HOH) and gross_income_cents. Optional amounts above_the_line_adjustments_cents and itemized_deductions_cents count as zero when left out; enter 0 if the amount really is zero. In fact_evidence, name the documents for each entry, for example {'{'}"gross_income_cents": ["document id"]{'}'}.</span>}
          {selectedAgent === 'A17' && <span className="block text-slate-300">Enter a redacted tax_issue and authority_citations. Match each authority_versions entry in order using citation, jurisdiction, version, effective_from, optional effective_through (YYYY-MM-DD) and evidence_source_ids of the documents that support it. Optionally add applicability_date, a day in the tax year.</span>}
          {selectedAgent === 'A16' && <span className="block text-slate-300">Enter signed book_net_income_cents. Optional nonnegative amounts include business_meals_cents, penalties_cents, book_depreciation_cents and tax_depreciation_cents. Omitted amounts count as zero. To allow an approval, name the document of every amount in adjustment_evidence, for example {'{'}"book_net_income_cents": ["document id"]{'}'}, and enter both depreciation amounts. Optionally compare with reported_taxable_income_cents.</span>}
          {selectedAgent === 'A15' && <span className="block text-slate-300">Enter total_assets_cents, total_liabilities_cents, total_equity_cents, total_revenue_cents and total_expenses_cents. Optionally include reported_net_income_cents. For cash checks include opening_cash_cents, net_cash_flow_cents and closing_cash_cents together. For the equity check include beginning_equity_cents, owner_contributions_cents, owner_distributions_cents and other_equity_adjustments_cents together.</span>}
          {selectedAgent === 'A14' && (
            <span className="block text-slate-300">
              Supply at least two lines with account_code, debit_cents and credit_cents.
              Set the unused side to zero. Link each line to a selected source_id and document_version.
            </span>
          )}
          {selectedAgent === 'A13' && (
            <span className="block text-slate-300">
              Enter bank_ending_balance_cents and ledger_ending_balance_cents.
              To compare transactions, include bank_rows and ledger_rows with transaction_id,
              match_key and signed amount_cents. Equal balances can still have unmatched rows.
              To check that no transaction is missing, also enter bank_opening_balance_cents and ledger_opening_balance_cents.
            </span>
          )}
          {selectedAgent === 'A12' && (
            <span className="block text-slate-300">
              Supply a transactions array with transaction_id, description and signed amount_cents.
              Use negative amounts for outflows. Rows with an account_code are skipped.
            </span>
          )}
          {selectedAgent === 'A11' && (
            <span className="block text-slate-300">
              Supply a case_facts array with fact_id and source_id for each reference.
              Include document_version or source_hash to check for changes.
            </span>
          )}
          <textarea
            rows={/^A(1[1-9]|2[01])$/.test(selectedAgent) ? 5 : 2}
            value={payloadJson}
            onChange={e => setPayloadJson(e.target.value)}
            className="w-full rounded-lg border border-slate-600 bg-[#06182B] p-2 font-mono text-xs text-white"
          />
        </label>

        <button
          type="submit"
          disabled={busy || !currentRow?.locallyImplemented}
          className="rounded-lg bg-[#D4A843] px-3 py-1.5 font-bold text-[#06182B] disabled:opacity-50"
        >
          {busy ? 'Executing Bounded Advisory…' : `Run ${selectedAgent} Advisory`}
        </button>
      </form>

      <div className="space-y-2">
        {advisories.length === 0 && !loading && (
          <p className="text-slate-400">No case workforce advisories recorded yet.</p>
        )}
        {advisories.filter(adv => adv?.scope?.tenant_id === tenantId &&
          adv.scope.client_id === clientId && adv.scope.tax_case_id === caseId &&
          adv.scope.tax_year === taxYear).map(adv => {
          const fromRequests = adv.agent_id === 'A09' && adv.structured_data?.collection_snapshot !== undefined;
          const review = fromRequests ? readA09Review(adv, { tenant_id: tenantId, client_id: clientId, tax_case_id: caseId, tax_year: taxYear }) : null;
          if (fromRequests && !review) return (
            <p role="alert" key={adv.advisory_id}>The details of this A09 result could not be verified. Run the check again.</p>
          );
          return (
          <article key={adv.advisory_id} data-advisory-id={adv.advisory_id} className="rounded-lg border border-slate-700 bg-[#0A223D]/70 p-3 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-mono font-bold text-[#D4A843]">
                {adv.agent_id} · {adv.agent_name}
              </span>
              <span className="text-slate-400">
                {adv.status} · Reviewer: {adv.required_reviewer_role}
              </span>
            </div>
            <p className="text-white">{adv.summary}</p>
            {adv.agent_id === 'A14' && <JournalDraft advisory={adv} />}
            {adv.agent_id === 'A15' && <StatementChecks advisory={adv} />}
            {adv.agent_id === 'A16' && <TaxBridge advisory={adv} />}
            {adv.agent_id === 'A17' && <ResearchMemo advisory={adv} />}
            {adv.agent_id === 'A18' && <FederalComparison advisory={adv} />}
            {adv.agent_id === 'A19' && <StateChecklist advisory={adv} />}
            {adv.agent_id === 'A20' && <EntityReview advisory={adv} />}
            {adv.agent_id === 'A24' && <DepreciationReview advisory={adv} />}
            {adv.agent_id === 'A25' && <PayrollReview advisory={adv} />}
            {adv.agent_id === 'A26' && <EstimateReview advisory={adv} />}
            {adv.agent_id === 'A27' && <PlanningReview advisory={adv} />}
            {adv.agent_id === 'A28' && <CalculationReview advisory={adv} />}
            {adv.agent_id === 'A29' && <AssemblyReview advisory={adv} />}
            {adv.agent_id === 'A30' && <MappingReview advisory={adv} />}
            {adv.agent_id === 'A31' && <DiagnosticsReview advisory={adv} />}
            {adv.agent_id === 'A32' && <ExceptionsReview advisory={adv} />}
            {adv.agent_id === 'A33' && <RiskReview advisory={adv} />}
            {['A33', 'A34', 'A35', 'A36', 'A37', 'A38'].includes(adv.agent_id) && <ReleaseReview advisory={adv} />}
            {adv.agent_id === 'A23' && <CreditReview advisory={adv} />}
            {adv.agent_id === 'A22' && <DeductionReview advisory={adv} />}
            {adv.agent_id === 'A21' && <IndividualReview advisory={adv} />}
            {adv.agent_id === 'A13' && <ReconciliationDetails advisory={adv} />}
            {adv.agent_id === 'A12' && <BookkeepingDetails advisory={adv} />}
            {adv.agent_id === 'A11' && <EvidenceChainDetails advisory={adv} />}
            {adv.agent_id === 'A47' && <BillingRecordedReview advisory={adv} />}
            {adv.agent_id === 'A48' && <A48PaymentEvidenceView advisory={adv} />}
            {adv.agent_id === 'A49' && <A49ArchiveEvidenceView advisory={adv} />}
            {adv.authority_citations.length > 0 && (
              <p className="text-slate-300">
                <strong>Citations:</strong> {adv.authority_citations.join(' · ')}
              </p>
            )}
            {review && (
              <details open={review.open > 0}>
                <summary>Document requests of revision {review.version}: {review.open} required still open</summary>
                {review.open > 0 && <p>{review.counts.missing} missing · {review.counts.correction} need correction · {review.counts.pending} waiting for review</p>}
                {review.rows.length === 0 ? <p>No document requests are recorded. Create them before this result is judged.</p> : (
                  <div className="max-h-72 overflow-auto" tabIndex={0} role="region" aria-label="Document requests at the time of this result">
                    <table className="w-full text-left text-sm">
                      <caption className="text-left">Document requests at the time of this result</caption>
                      <thead><tr><th scope="col">Request</th><th scope="col">Needed</th><th scope="col">State</th></tr></thead>
                      <tbody>{review.rows.map(row => (
                        <tr key={row.key} className="border-t border-slate-700">
                          <th scope="row" className="break-all py-2">{row.key.replace(':', ' · ').replaceAll('_', ' ')}</th>
                          <td>{row.level === 'REQUIRED' ? 'Required' : 'Optional'}</td>
                          <td>{A09_STATE[row.category] ?? row.category}</td>
                        </tr>
                      ))}</tbody>
                    </table>
                  </div>
                )}
              </details>
            )}
            {adv.permitted_decisions.length > 0 && canReviewDetails(adv) &&
              (!review || (A09_STAGES.includes(activeStage) && review.rows.length > 0)) && (
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <input
                  type="text"
                  value={decisionNote[adv.advisory_id] ?? ''}
                  onChange={e => setDecisionNote(prev => ({ ...prev, [adv.advisory_id]: e.target.value }))}
                  maxLength={2000} disabled={busy}
                  aria-label={`Review reason for ${adv.agent_id}`} placeholder="Review reason (10–2,000 characters)"
                  className="flex-1 min-w-[200px] rounded border border-slate-600 bg-[#06182B] px-2 py-1 text-white"
                />
                {!!decisionNote[adv.advisory_id] && !prepareWorkforceRationale(adv.agent_id, decisionNote[adv.advisory_id]) && (
                  <span role="status">Enter a readable reason of at least 10 characters.</span>
                )}
                {adv.permitted_decisions.filter(dec => (dec !== 'APPROVE_PROPOSAL' || canApproveDetails(adv)) &&
                  (adv.agent_id !== 'A48' || dec !== 'ACKNOWLEDGE' || canAcknowledgePaymentEvidence(adv)) &&
                  (adv.agent_id !== 'A49' || dec !== 'ACKNOWLEDGE' || canAcknowledgeArchiveEvidence(adv))).map(dec => (
                  <button
                    key={dec}
                    type="button"
                    disabled={busy || !prepareWorkforceRationale(adv.agent_id, decisionNote[adv.advisory_id])}
                    onClick={() => void handleDecide(adv, dec)}
                    className="rounded border border-slate-500 px-2 py-1 text-slate-200 hover:border-[#D4A843] disabled:opacity-40"
                  >
                    {dec}
                  </button>
                ))}
              </div>
            )}
          </article>
          );
        })}
      </div>
    </section>
  );
};

function EvidenceLinkForm({ scope }: { scope: ClientWorkforceScope }) {
  const [result, setResult] = useState<{ message: string; pin: string | null } | null>(null);
  const [busy, setBusy] = useState(false);
  const pending = React.useRef(false);
  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending.current) return;
    const fields = Object.fromEntries(new FormData(event.currentTarget)) as Record<string, string>;
    pending.current = true;
    setBusy(true);
    try {
      setResult(await reviewA11Link(scope, fields, result?.pin ?? undefined));
    } catch {
      setResult({ message: result?.pin ? 'Save unconfirmed. Check case advisories before retrying.'
        : 'Preview unavailable. Check case access and evidence details.', pin: null });
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }
  return <details className="rounded-lg border p-3">
    <summary>A11 · Link a fact to a workpaper</summary>
    <form autoComplete="off" onSubmit={submit} onChange={() => setResult(null)}>
      <fieldset disabled={busy} className="grid gap-2 py-3 sm:grid-cols-2">
        <CaseDocumentSelect scope={scope} onSelect={(form, item) => {
          (form.elements.namedItem('sourceId') as HTMLInputElement).value = item?.source_id ?? '';
          (form.elements.namedItem('sourceVersion') as HTMLInputElement).value = item ? String(item.document_version) : '';
        }} />
        {Object.entries({ sourceId: 'Evidence source ID', sourceVersion: 'Document version',
          requirementId: 'Requirement ID', workpaperId: 'Workpaper ID',
          factKey: 'Fact key', value: 'Fact value (text)' }).map(([name, label]) =>
          <label key={name}>{label}
            <input className="block w-full rounded bg-white p-2 text-slate-900" required name={name}
              type={name === 'sourceVersion' ? 'number' : 'text'} min={1} maxLength={256} pattern={String.raw`.*\S.*`} />
          </label>)}
      </fieldset>
      <p role="status">{result?.message}</p>
      <button type="submit" className="rounded bg-blue-700 px-3 py-2 text-white" disabled={busy}>
        {busy ? 'Working…' : result?.pin ? 'Save review snapshot' : 'Preview evidence link'}
      </button>
    </form>
  </details>;
}

function EvidenceChainDetails({ advisory }: { advisory: ClientWorkforceAdvisory }) {
  const data = advisory.structured_data;
  const missing = data?.unlinked_fact_ids;
  const stale = data?.stale_fact_ids ?? [];
  const chain = data?.chain;
  const validId = (id: unknown) => typeof id === 'string' && !!id.trim();
  if (!Array.isArray(chain) || !Array.isArray(missing) || !Array.isArray(stale) ||
      !missing.every(validId) || !stale.every(validId) || !Array.isArray(advisory.evidence_pins) ||
      !chain.every(link => validId(link?.fact_id) && validId(link.source_id) &&
        Number.isSafeInteger(link.document_version) && link.document_version > 0 &&
        advisory.evidence_pins.some(pin => pin?.source_id === link.source_id &&
          pin.document_version === link.document_version))) {
    return <p role="alert">Evidence references could not be verified. Run A11 again before review.</p>;
  }

  return (
    <section aria-label="Evidence chain draft" className="space-y-2 break-words text-slate-200">
      {missing.length > 0 && <p>Missing source for {missing.join(', ')}. Select the supporting documents.</p>}
      {stale.length > 0 && <p>Stale reference for {stale.join(', ')}. Check the latest document version.</p>}
      {chain.length > 0 && (
        <ul className="list-disc pl-5">
          {chain.map((link, index) => (
            <li key={index}>{link.fact_id} · Source <code>{link.source_id}</code> · Version {link.document_version}</li>
          ))}
        </ul>
      )}
    </section>
  );
}

function BookkeepingDetails({ advisory }: { advisory: ClientWorkforceAdvisory }) {
  const data = advisory.structured_data;
  const rows = data?.proposals;
  const ids = new Set<string>();
  const hasText = (value: unknown) => typeof value === 'string' && !!value.trim();
  if (advisory.human_review_required !== true || advisory.authoritative_mutation !== false ||
      advisory.external_submission_allowed !== false || data?.ledger_posted !== false ||
      !Array.isArray(rows) || !rows.every(row => {
        if (!hasText(row?.transaction_id) || ids.has(row.transaction_id.trim())) return false;
        ids.add(row.transaction_id.trim());
        return Number.isSafeInteger(row.amount_cents) && hasText(row.account_code) &&
          hasText(row.account_name) && hasText(row.rationale) && row.ledger_posted === false &&
          ['INCOME', 'EXPENSE', 'SUSPENSE'].includes(row.category);
      })) {
    return <p role="alert">Proposal details are incomplete. Run A12 again before review.</p>;
  }
  if (!rows.length) return <p>No uncategorized transactions to review.</p>;

  return (
    <section aria-label="Bookkeeping proposals" className="space-y-2">
      <p>Check each proposed code against the client’s chart of accounts. No ledger entries were posted.</p>
      <ul className="space-y-2">
        {rows.map(row => (
          <li key={row.transaction_id} className="rounded border border-slate-600 p-2 break-words">
            <p className="font-mono">{row.transaction_id} · {row.amount_cents} cents</p>
            <p>{row.account_code} · {row.account_name}</p>
            {row.category === 'SUSPENSE' && <strong className="text-amber-300">Needs accountant classification</strong>}
            <p>{row.rationale}</p>
          </li>
        ))}
      </ul>
    </section>
  );
}

function ReconciliationDetails({ advisory }: { advisory: ClientWorkforceAdvisory }) {
  const data = advisory.structured_data;
  const pairs = data?.candidate_matches;
  const bank = data?.unmatched_bank_ids;
  const ledger = data?.unmatched_ledger_ids;
  const validIds = (ids: unknown[]) => ids.every(id => typeof id === 'string' && id.trim() === id && !!id) &&
    new Set(ids).size === ids.length;
  const adjusted = data?.adjusted_bank_cents;
  const ending = data?.ledger_ending_balance_cents;
  const variance = data?.variance_cents;
  if (advisory.human_review_required !== true || advisory.authoritative_mutation !== false ||
      advisory.external_submission_allowed !== false || data?.period_closed !== false ||
      typeof adjusted !== 'number' || typeof ending !== 'number' ||
      ![adjusted, ending, variance].every(Number.isSafeInteger) || adjusted - ending !== variance ||
      !Array.isArray(pairs) || !Array.isArray(bank) || !Array.isArray(ledger) ||
      !pairs.every(pair => Number.isSafeInteger(pair?.amount_cents)) ||
      !validIds([...bank, ...pairs.map(pair => pair.bank_transaction_id)]) ||
      !validIds([...ledger, ...pairs.map(pair => pair.ledger_transaction_id)])) {
    return <p role="alert">Reconciliation details could not be verified. Run A13 again before review.</p>;
  }
  return (
    <section aria-label="Reconciliation details" className="space-y-2 break-words text-slate-200">
      <p>Adjusted bank {adjusted} cents · Ledger {ending} cents · Variance {variance} cents</p>
      {bank.length + ledger.length > 0 && (
        <div className="text-amber-300">
          <strong>Investigate unmatched transactions before closing the period.</strong>
          {bank.length > 0 && <p>Unmatched bank IDs · {bank.join(', ')}</p>}
          {ledger.length > 0 && <p>Unmatched ledger IDs · {ledger.join(', ')}</p>}
        </div>
      )}
      {pairs.length > 0 ? (
        <ul aria-label="Candidate matches">
          {pairs.map(pair => (
            <li key={pair.bank_transaction_id}>
              Bank {pair.bank_transaction_id} · Ledger {pair.ledger_transaction_id} · {pair.amount_cents} cents
            </li>
          ))}
        </ul>
      ) : <p>{bank.length + ledger.length ? 'No unique matches.' : 'Only balances were compared.'}</p>}
      {/* Only when opening balances were given; without them the advisory says nothing about the period. */}
      {data?.period_rollforward !== undefined && <AccountingWorkforceAdvisoryView agentId="A13" structuredData={data} />}
      <p>Accountant review required. This advisory leaves the period open.</p>
    </section>
  );
}

function validJournalDraft(advisory: ClientWorkforceAdvisory): boolean {
  const data = advisory.structured_data;
  if (advisory.human_review_required !== true || advisory.authoritative_mutation !== false ||
      advisory.external_submission_allowed !== false || data?.balanced !== true ||
      data.posting_allowed !== false || data.posted_to_ledger !== false ||
      !Array.isArray(data.lines) || data.lines.length < 2 || !Array.isArray(data.unsupported_line_numbers) ||
      !Array.isArray(advisory.evidence_pins)) return false;

  let debits = 0;
  let credits = 0;
  const missing: number[] = [];
  for (const [index, line] of data.lines.entries()) {
    if (typeof line?.account_code !== 'string' || !line.account_code.trim() ||
        !Number.isSafeInteger(line.debit_cents) || !Number.isSafeInteger(line.credit_cents) ||
        line.debit_cents < 0 || line.credit_cents < 0 ||
        (line.debit_cents === 0) === (line.credit_cents === 0)) return false;
    debits += line.debit_cents;
    credits += line.credit_cents;
    if (line.source_id === undefined) {
      if (line.document_version !== undefined || line.document_record_id !== undefined || line.source_hash !== undefined) return false;
      missing.push(index + 1);
    } else if (typeof line.source_id !== 'string' || !line.source_id.trim() ||
        !Number.isSafeInteger(line.document_version) || line.document_version < 1 ||
        !advisory.evidence_pins.some(pin => pin?.source_id === line.source_id &&
          pin.document_record_id === line.document_record_id && pin.document_version === line.document_version &&
          pin.source_hash === line.source_hash)) return false;
  }
  return Number.isSafeInteger(debits) && debits === credits &&
    data.total_debits_cents === debits && data.total_credits_cents === credits &&
    JSON.stringify(missing) === JSON.stringify(data.unsupported_line_numbers);
}

function JournalDraft({ advisory }: { advisory: ClientWorkforceAdvisory }) {
  if (!validJournalDraft(advisory)) {
    return <p role="alert">Journal details could not be verified. Run A14 again before review.</p>;
  }
  return (
    <AccountingWorkforceAdvisoryView
      agentId="A14"
      structuredData={advisory.structured_data}
      evidencePins={advisory.evidence_pins}
      reviewStatus={advisory.status}
    />
  );
}

function statementRows(advisory: ClientWorkforceAdvisory) {
  const d = advisory.structured_data;
  if (!advisory.human_review_required || advisory.authoritative_mutation !== false ||
      advisory.external_submission_allowed !== false || !Array.isArray(d?.statement_checks)) return null;
  const specs = [
    { label: 'Balance sheet', code: 'BALANCE_SHEET_OUT_OF_BALANCE',
      keys: ['total_assets_cents', 'total_liabilities_cents', 'total_equity_cents'] },
    { label: 'Net income', code: 'NET_INCOME_MISMATCH',
      keys: ['reported_net_income_cents', 'total_revenue_cents', 'total_expenses_cents'] },
    { label: 'Cash flow', code: 'CASH_FLOW_MISMATCH',
      keys: ['closing_cash_cents', 'opening_cash_cents', 'net_cash_flow_cents'] },
  ];
  const equity = d.equity_rollforward as Record<string, unknown> | null | undefined;
  const integer = (value: unknown): value is number => Number.isSafeInteger(value);
  const revenue = d.total_revenue_cents;
  const expenses = d.total_expenses_cents;
  const income = d.net_income_cents;
  if (!integer(revenue) || !integer(expenses) || !integer(income) || revenue - expenses !== income) return null;
  const rows = [];
  for (const { label, code, keys } of specs) {
    if (label === 'Net income' && d.reported_net_income_cents === undefined) continue;
    if (label === 'Cash flow' && keys.every(key => d[key] === undefined)) continue;
    const [a, b, c] = keys.map(key => d[key]);
    if (!integer(a) || !integer(b) || !integer(c)) return null;
    const check = d.statement_checks[rows.length];
    const difference = check?.difference_cents;
    const expected = label === 'Net income' ? BigInt(a) - BigInt(income) : BigInt(a) - BigInt(b) - BigInt(c);
    if (!integer(difference) || BigInt(difference) !== expected || check.code !== code ||
        JSON.stringify(check.line_ids) !== JSON.stringify(keys) ||
        (rows.length === 0 && d.balance_sheet_diff_cents !== difference)) return null;
    rows.push({ label, difference });
  }
  if (equity) {
    const check = d.statement_checks[rows.length];
    const amounts = [equity.beginning_equity_cents, equity.net_income_cents, equity.owner_contributions_cents,
      equity.owner_distributions_cents, equity.other_equity_adjustments_cents, equity.reported_ending_equity_cents];
    if (!amounts.every(integer) || equity.net_income_cents !== income || equity.reported_ending_equity_cents !== d.total_equity_cents) return null;
    const [start, net, paidIn, paidOut, other, end] = amounts.map(BigInt);
    const difference = check?.difference_cents;
    if (check?.code !== 'ENDING_EQUITY_MISMATCH' || !integer(difference) || difference !== equity.difference_cents ||
        BigInt(difference) !== end - (start + net + paidIn - paidOut + other)) return null;
    rows.push({ label: 'Equity', difference });
  }
  return rows.length === d.statement_checks.length ? rows : null;
}

function StatementChecks({ advisory }: { advisory: ClientWorkforceAdvisory }) {
  const rows = statementRows(advisory);
  if (!rows) return <p role="alert">Statement checks could not be verified. Run A15 again before review.</p>;
  return (
    <section aria-label="Statement checks">
      <p>Verify each difference against the reviewed trial balance.</p>
      <ul>{rows.map(({ label, difference }) => (
        <li key={label}>{label} · {difference === 0 ? 'Balanced' : (difference > 0 ? '+' : '') + difference + ' cents'}</li>
      ))}</ul>
      {advisory.structured_data.equity_rollforward && <AccountingWorkforceAdvisoryView agentId="A15" structuredData={advisory.structured_data} />}
    </section>
  );
}

function verifiedBridge(advisory: ClientWorkforceAdvisory) {
  const d = advisory.structured_data;
  if (advisory.human_review_required !== true || advisory.authoritative_mutation !== false ||
      advisory.external_submission_allowed !== false || d?.authoritative_return_updated !== false ||
      !Array.isArray(d.adjustment_lines)) return null;
  const amounts = [d.book_net_income_cents, d.permanent_meals_addback_cents,
    d.permanent_penalties_addback_cents, d.temporary_depreciation_diff_cents,
    d.total_permanent_adjustments_cents, d.net_adjustment_cents, d.advisory_taxable_income_cents];
  if (!amounts.every((n): n is number => typeof n === 'number' && Number.isSafeInteger(n))) return null;
  const [book, meals, penalties, timing, permanent, net, estimate] = amounts;
  if (meals < 0 || penalties < 0 || meals + penalties !== permanent ||
      permanent + timing !== net || book + net !== estimate) return null;
  const specs = [
    { label: 'Meals', kind: 'PERMANENT', fields: ['business_meals_cents'], amount: meals },
    { label: 'Penalties', kind: 'PERMANENT', fields: ['penalties_cents'], amount: penalties },
    { label: 'Depreciation', kind: 'TEMPORARY', fields: ['book_depreciation_cents', 'tax_depreciation_cents'], amount: timing },
  ];
  const rows = [];
  for (const spec of specs) {
    const line = d.adjustment_lines[rows.length];
    if (JSON.stringify(line?.input_fields) !== JSON.stringify(spec.fields)) {
      if (spec.amount !== 0) return null;
      continue;
    }
    if (line.kind !== spec.kind || line.adjustment_cents !== spec.amount) return null;
    rows.push(spec);
  }
  return rows.length === d.adjustment_lines.length ? { rows, book, net, estimate } : null;
}

function TaxBridge({ advisory }: { advisory: ClientWorkforceAdvisory }) {
  const bridge = verifiedBridge(advisory);
  if (!bridge) return <p role="alert">Adjustment details could not be verified. Run A16 again before review.</p>;
  return (
    <section aria-label="Book-to-tax adjustments">
      <p>Book income {bridge.book} cents</p>
      {bridge.rows.length === 0 && <p>No adjustments supplied.</p>}
      <ul>{bridge.rows.map(row => (
        <li key={row.label}>{row.label} · {row.kind} · {row.amount > 0 ? '+' : ''}{row.amount} cents
          <small className="block">{row.fields.join(' − ')}</small>
        </li>
      ))}</ul>
      <p>Net adjustment {bridge.net} cents · Estimated taxable income {bridge.estimate} cents</p>
      <p>Tax professional review required. No return has been updated.</p>
      {advisory.structured_data.adjustment_bridge && (
        <details>
          <summary>Documents and approval checks of this bridge</summary>
          <AccountingWorkforceAdvisoryView agentId="A16" structuredData={advisory.structured_data} evidencePins={advisory.evidence_pins} />
        </details>
      )}
    </section>
  );
}

function researchRows(advisory: ClientWorkforceAdvisory) {
  const d = advisory.structured_data;
  const year = advisory.scope.tax_year;
  if (advisory.human_review_required !== true || advisory.authoritative_mutation !== false ||
      advisory.external_submission_allowed !== false || d?.position_approved !== false ||
      d.sources_verified !== false || d.tax_year !== year || typeof d.tax_issue !== 'string' ||
      !Array.isArray(d.source_checks) || !Array.isArray(d.authorities) ||
      d.authority_count !== d.source_checks.length || d.authorities.length !== d.authority_count) return null;
  const validDate = (s: unknown): s is string => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) &&
    Number.isFinite(Date.parse(s)) && new Date(s).toISOString().slice(0, 10) === s;
  const rows = [];
  for (const [index, check] of d.source_checks.entries()) {
    const citation = d.authorities[index];
    if (typeof citation !== 'string' || !citation.trim() || check?.citation !== citation) return null;
    if (check.applicability === 'VERSION_REQUIRED') {
      rows.push({ citation, detail: 'Version required' });
      continue;
    }
    const { effective_from: start, effective_through: end, jurisdiction, version } = check;
    if (!validDate(start) || (end !== null && (!validDate(end) || end < start)) ||
        typeof jurisdiction !== 'string' || !/^[A-Z]{2}(-[A-Z]{2})?$/.test(jurisdiction) ||
        typeof version !== 'string' || !version.trim()) return null;
    const coverage = start > year + '-12-31' || (end && end < year + '-01-01')
      ? 'OUTSIDE_YEAR' : start > year + '-01-01' || (end && end < year + '-12-31')
        ? 'PARTIAL_YEAR' : 'FULL_YEAR';
    if (check.applicability !== coverage) return null;
    const label = { OUTSIDE_YEAR: 'Outside year', PARTIAL_YEAR: 'Partial year', FULL_YEAR: 'Full year' }[coverage];
    rows.push({ citation, detail: [jurisdiction, version, start + ' to ' + (end ?? 'open'), label].join(' · ') });
  }
  return rows;
}

function ResearchMemo({ advisory }: { advisory: ClientWorkforceAdvisory }) {
  const rows = researchRows(advisory);
  if (!rows) return <p role="alert">Citation details are inconsistent or missing. Run A17 again before review.</p>;
  return (
    <A17ResearchCitationsView
      data={advisory.structured_data as unknown as A17ResearchData}
      expectedTaxYear={advisory.scope.tax_year}
      evidencePins={advisory.evidence_pins}
    />
  );
}

function federalFigures(advisory: ClientWorkforceAdvisory) {
  const d = advisory.structured_data;
  if (advisory.human_review_required !== true || advisory.authoritative_mutation !== false ||
      advisory.external_submission_allowed !== false || d?.tax_year !== advisory.scope.tax_year ||
      d.authority_missing === true || d.deduction_eligibility_verified !== false ||
      typeof d.filing_status !== 'string' || !['SINGLE', 'MFJ', 'MFS', 'HOH'].includes(d.filing_status)) return null;
  const inputs = [d.gross_income_cents, d.above_the_line_adjustments_cents,
    d.standard_deduction_cents, d.itemized_deductions_cents];
  if (!inputs.every((v): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0)) return null;
  const [gross, adjustments, standard, itemized] = inputs;
  const agi = gross - adjustments;
  const taxable = (deduction: number) => agi > deduction ? agi - deduction : 0;
  // Equal results recommend no method.
  const method = taxable(standard) === taxable(itemized) ? null : itemized > standard ? 'ITEMIZED' : 'STANDARD';
  if (!standard || d.agi_cents !== agi || d.recommended_method !== method ||
      d.standard_taxable_income_cents !== taxable(standard) ||
      d.itemized_taxable_income_cents !== taxable(itemized) ||
      d.taxable_income_cents !== taxable(Math.max(standard, itemized))) return null;
  return { status: d.filing_status, agi, standard, itemized, method,
    standardBase: taxable(standard), itemizedBase: taxable(itemized) };
}

const FACT_NAMES: Record<string, string> = {
  filing_status: 'filing status', gross_income_cents: 'gross income',
  above_the_line_adjustments_cents: 'adjustments to income', itemized_deductions_cents: 'itemized deductions',
  entity_type: 'entity type', owner_count: 'number of owners', llc_tax_classification: 'tax classification',
  officer_compensation_cents: 'officer compensation', distributions_cents: 'distributions',
  w2_wages_cents: 'W-2 wages', schedule_c_net_cents: 'Schedule C net', investment_income_cents: 'investment income',
  net_se_earnings_cents: 'net self-employment earnings', schedule_se_line_4c_cents: 'Schedule SE line 4c',
  church_employee_income_cents: 'church employee income', reported_income_subtotal_cents: 'reported subtotal',
  salt_magi_cents: 'modified AGI', credit_magi_cents: 'modified AGI', state_local_tax_paid_cents: 'state and local taxes',
  mortgage_interest_cents: 'mortgage interest', charitable_contributions_cents: 'gifts',
  qualifying_children_under_17: 'qualifying children', other_qualifying_dependents: 'other dependents',
  reported_carryover_cents: 'reported carryover', cost_basis_cents: 'cost basis', recovery_period_years: 'recovery period',
  placed_in_service: 'date placed in service', depreciable_basis_cents: 'adjusted basis', business_use_bps: 'business use',
  full_calendar_year: 'full calendar year', half_year_convention: 'half-year convention',
  gds_200_eligible: '200% method eligibility', held_at_year_end: 'held at year end',
  form_941_total_wages_cents: '941 wages', form_w3_total_wages_cents: 'W-3 wages',
  form_941_withheld_cents: '941 withholding', form_w3_withheld_cents: 'W-3 withholding',
  projected_current_tax_cents: 'expected tax of this year', prior_year_tax_cents: 'tax of the prior year',
  prior_year_agi_cents: 'AGI of the prior year', expected_withholding_cents: 'expected withholding',
  estimated_payments_cents: 'payments already made', regular_individual_rules: 'ordinary individual rules',
  full_prior_return: 'full prior return',
};

function OpenFacts({ missing, unsupported }: { missing: unknown; unsupported: unknown }) {
  const names = (list: unknown) => (Array.isArray(list) ? list : []).map(f => FACT_NAMES[String(f)] ?? String(f)).join(', ');
  const absent = names(missing), open = names(unsupported);
  return <>
    {absent && <p className="text-amber-300">Not entered: {absent}.</p>}
    {open && <p className="text-amber-300">No document named for: {open}.</p>}
  </>;
}

function FederalComparison({ advisory }: { advisory: ClientWorkforceAdvisory }) {
  const figures = federalFigures(advisory);
  if (!figures) return <p role="alert">Federal comparison unavailable. Check the filing status, year and figures with a CPA before rerunning A18.</p>;
  const usd = (cents: number) => {
    const magnitude = Math.abs(cents);
    const dollars = Math.trunc(magnitude / 100).toLocaleString('en-US');
    return (cents < 0 ? '-$' : '$') + dollars + '.' + String(magnitude % 100).padStart(2, '0');
  };
  return (
    <section aria-label="Federal deduction comparison">
      <p>{advisory.scope.tax_year} · {figures.status} · Adjusted gross income {usd(figures.agi)}</p>
      <ul>
        <li>Standard {usd(figures.standard)} · Taxable income {usd(figures.standardBase)}</li>
        <li>Itemized {usd(figures.itemized)} · Taxable income {usd(figures.itemizedBase)}</li>
      </ul>
      <p>{figures.standardBase === figures.itemizedBase ? 'Both methods give the same taxable income.' :
        'Lower taxable income with ' + String(figures.method).toLowerCase() + ' deductions.'}</p>
      <p>Eligibility unverified. A preparer or CPA must check eligibility and special limits.</p>
      <p>For comparison only, with unapproved tax rules. Do not use these amounts in a return.</p>
      <OpenFacts missing={advisory.structured_data.missing_facts} unsupported={advisory.structured_data.facts_without_evidence} />
    </section>
  );
}

function stateRows(advisory: ClientWorkforceAdvisory) {
  const d = advisory.structured_data;
  const validCode = (s: unknown): s is string => typeof s === 'string' && /^[A-Z]{2}$/.test(s);
  if (advisory.human_review_required !== true || advisory.authoritative_mutation !== false ||
      advisory.external_submission_allowed !== false || d?.tax_year !== advisory.scope.tax_year ||
      d.state_rules_verified !== false || d.filing_obligation_determined !== false ||
      !(d.resident_state === null || validCode(d.resident_state)) ||
      !Array.isArray(d.income_source_states) || !d.income_source_states.every(validCode) ||
      !Array.isArray(d.jurisdiction_checks)) return null;
  const sources = new Set<string>(d.income_source_states);
  const remaining = new Set(sources);
  if (validCode(d.resident_state)) remaining.add(d.resident_state);
  const other = d.resident_state ? [...sources].filter(s => s !== d.resident_state) : [];
  if (sources.size !== d.income_source_states.length ||
      JSON.stringify(other) !== JSON.stringify(d.non_resident_states)) return null;
  const rows = [];
  for (const check of d.jurisdiction_checks) {
    if (!remaining.delete(check?.state) || check.income_source !== sources.has(check.state)) return null;
    const home = check.state === d.resident_state;
    const role = !d.resident_state ? 'UNRESOLVED' : home ? 'RESIDENT' : 'NONRESIDENT_CANDIDATE';
    const items = [!d.resident_state ? 'CONFIRM_DOMICILE' : home ? 'VERIFY_RESIDENCY' : 'CHECK_SOURCE_THRESHOLD',
      'VERIFY_CONFORMITY', ...(home && other.length ? ['CHECK_OTHER_STATE_CREDIT'] : [])];
    if (check.residency !== role || JSON.stringify(items) !== JSON.stringify(check.review_items)) return null;
    const { additions_cents: plus, subtractions_cents: minus, net_adjustment_cents: net } = check;
    if (net === null) {
      if (plus !== null || minus !== null) return null;
    } else if (!Number.isSafeInteger(plus) || !Number.isSafeInteger(minus) ||
               plus < 0 || minus < 0 || plus - minus !== net) return null;
    rows.push({ state: check.state, role, items, plus, minus, net });
  }
  return remaining.size ? null : rows;
}

const STATE_GAPS: Record<string, string> = {
  RESIDENCY_EVIDENCE_REQUIRED: 'residency', INCOME_SOURCE_EVIDENCE_REQUIRED: 'income source', ADJUSTMENT_EVIDENCE_REQUIRED: 'adjustments',
};

/** What each state still lacks a document for. */
function stateGaps(advisory: ClientWorkforceAdvisory, state: string): string {
  const list = advisory.structured_data?.jurisdiction_evidence;
  const row = (Array.isArray(list) ? list : []).find(r => r?.state === state);
  return (Array.isArray(row?.missing_evidence) ? row.missing_evidence : []).map((g: unknown) => STATE_GAPS[String(g)] ?? String(g)).join(', ');
}

function StateChecklist({ advisory }: { advisory: ClientWorkforceAdvisory }) {
  const rows = stateRows(advisory);
  if (!rows) return <p role="alert">State details are inconsistent. Run A19 again before review.</p>;
  const labels: Record<string, string> = {
    CONFIRM_DOMICILE: 'Confirm domicile', VERIFY_RESIDENCY: 'Verify residency',
    CHECK_SOURCE_THRESHOLD: 'Check income threshold', VERIFY_CONFORMITY: 'Verify federal conformity',
    CHECK_OTHER_STATE_CREDIT: 'Check credit for other states',
  };
  return (
    <section aria-label="State review checklist">
      <p>State rules unverified. A CPA must determine filing obligations. Do not use these amounts in a return.</p>
      {!rows.length && <p>Confirm domicile and income sources.</p>}
      <ul>{rows.map(row => (
        <li key={row.state}>
          <strong>{row.state} · {row.role === 'RESIDENT' ? 'Resident' :
            row.role === 'UNRESOLVED' ? 'Residency unresolved' : 'Potential nonresident'}</strong>
          <p>{row.items.map(item => labels[item]).join(' · ')}</p>
          <p>{row.net === null ? 'Adjustments not supplied' :
            'Additions ' + row.plus + ' − subtractions ' + row.minus + ' = ' + row.net + ' cents'}</p>
          {stateGaps(advisory, row.state) && <p className="text-amber-300">No document named for: {stateGaps(advisory, row.state)}.</p>}
        </li>
      ))}</ul>
    </section>
  );
}

const A09_STATE: Record<string, string> = {
  missing: 'Not received', pending: 'Received, waiting for review', correction: 'Has to be corrected', resolved: 'Done or not needed',
};

/** The server asks the same rule again, so the page offers no approval that it would refuse. */
function canApproveDetails(adv: ClientWorkforceAdvisory): boolean {
  if (adv.agent_id === 'A47') return false;
  if (adv.agent_id === 'A24') return depreciationProposalApproval(adv.structured_data, adv.scope.tax_year, adv.evidence_pins);
  if (adv.agent_id === 'A26') return validEstimate(adv.structured_data, adv.scope.tax_year, adv.evidence_pins);
  if (adv.agent_id === 'A30') return canApproveMapping(adv);
  if (adv.agent_id === 'A27') return planningProposalApproval(adv.structured_data, adv.scope.tax_year, adv.evidence_pins);
  return true;
}

function canReviewDetails(adv: ClientWorkforceAdvisory): boolean {
  switch (adv.agent_id) {
    case 'A10': return false;
    case 'A14': return validJournalDraft(adv);
    case 'A15': return Boolean(statementRows(adv));
    case 'A16': return Boolean(verifiedBridge(adv));
    case 'A17': return Boolean(researchRows(adv));
    case 'A18': return Boolean(federalFigures(adv));
    case 'A19': return Boolean(stateRows(adv));
    case 'A20': return Boolean(entityDetails(adv));
    case 'A25': return Boolean(payrollDetails(adv));
    case 'A26': return Boolean(estimateDetails(adv));
    case 'A27': return Boolean(planningDetails(adv));
    case 'A28': return Boolean(calculationDetails(adv));
    case 'A29': return Boolean(assemblyDetails(adv));
    case 'A30': return Boolean(mappingDetails(adv));
    case 'A31': return Boolean(diagnosticsDetails(adv));
    case 'A32': return Boolean(exceptionDetails(adv));
    case 'A33': return Boolean(riskDetails(adv));
    case 'A23': return Boolean(creditDetails(adv));
    case 'A22': return Boolean(deductionDetails(adv));
    case 'A21': return Boolean(individualDetails(adv));
    default: return true;
  }
}

function entityDetails(adv: ClientWorkforceAdvisory) {
  const d = adv.structured_data;
  if (adv.human_review_required !== true || adv.authoritative_mutation !== false ||
      adv.external_submission_allowed !== false || d?.tax_year !== adv.scope.tax_year ||
      d.election_verified !== false || d.filing_authorized !== false ||
      typeof d.entity_type !== 'string' || typeof d.reported_classification !== 'string' ||
      !Array.isArray(d.issues) || !d.issues.every((v): v is string => typeof v === 'string' && /^[A-Z0-9_]+$/.test(v))) return null;
  const owners = d.owner_count;
  if (owners !== null && (typeof owners !== 'number' || !Number.isSafeInteger(owners) || owners < 1)) return null;
  const kind = d.reported_classification;
  const families = new Map([['S_CORP', '1120-S'], ['C_CORP', '1120'], ['PARTNERSHIP', '1065'],
    ['DISREGARDED', 'OWNER_RETURN'], ['UNKNOWN', null]]);
  const family = families.get(kind);
  const form = kind === 'S_CORP' ? '2553' : kind === 'C_CORP' && d.entity_type === 'LLC' ? '8832' : null;
  const effective = typeof d.election_effective_date === 'string' ? d.election_effective_date : null;
  // An election that starts after the tax year proposes no return for this year.
  const later = effective !== null && Number(effective.slice(0, 4)) > Number(d.tax_year);
  if (later !== (d.election_calendar_timing === 'AFTER_YEAR') || (effective !== null && !form)) return null;
  if (family === undefined || (later ? null : family) !== d.proposed_return_family || form !== d.election_form_for_review ||
      (d.entity_type !== 'LLC' && kind !== 'UNKNOWN' && kind !== d.entity_type)) return null;
  const source = d.election_source_id;
  const version = d.election_document_version;
  if (source === null) {
    if (version !== null || (form && !d.issues.includes('ELECTION_EVIDENCE_MISSING'))) return null;
  } else if (!form || typeof source !== 'string' || !source.trim() || typeof version !== 'number' ||
      !Number.isSafeInteger(version) || version < 1 || !Array.isArray(adv.evidence_pins) ||
      !adv.evidence_pins.some(pin => pin?.source_id === source && pin.document_version === version) ||
      !d.issues.includes('VERIFY_ELECTION_EFFECTIVE_DATE')) return null;
  return { entity: d.entity_type, kind, owners, family: later ? null : family, form, source, version, effective, later, issues: d.issues };
}

function EntityReview({ advisory }: { advisory: ClientWorkforceAdvisory }) {
  const data = entityDetails(advisory);
  if (!data) return <p role="alert">Entity or election details are inconsistent. Run A20 again before review.</p>;
  return (
    <section aria-label="Entity review">
      <p>{data.entity} · Reported classification {data.kind} · Owners {typeof data.owners === 'number' ? data.owners : 'unknown'}</p>
      <p>Proposed return · {data.family ?? 'Unresolved'}</p>
      {data.form && <p>Form {data.form} · {data.source ? data.source + ' · Version ' + data.version : 'Evidence missing'}</p>}
      {data.effective && <p>Election starts {data.effective}{data.later && '. This is after the tax year, so no return type is proposed'}.</p>}
      <ul>{data.issues.map(issue => (
        <li key={issue}>{issue[0] + issue.slice(1).toLowerCase().replaceAll('_', ' ')}</li>
      ))}</ul>
      <OpenFacts missing={advisory.structured_data.missing_entity_facts} unsupported={advisory.structured_data.facts_without_evidence} />
      <p>CPA/EA verification required. Filing is not authorized. Do not use this result in a return.</p>
    </section>
  );
}

function individualDetails(adv: ClientWorkforceAdvisory) {
  const d = adv.structured_data;
  const year = adv.scope.tax_year;
  if (adv.human_review_required !== true || adv.authoritative_mutation !== false ||
      adv.external_submission_allowed !== false || d?.tax_year !== year ||
      d.filing_authorized !== false || d.schedule_se_required !== null) return null;
  const fields = [
    ['w2_wages_cents', 'W-2 wages', false],
    ['schedule_c_net_cents', 'Schedule C net', true],
    ['investment_income_cents', 'Investment income', true],
    ['net_se_earnings_cents', 'Net self-employment earnings', true],
    ['schedule_se_line_4c_cents', 'Schedule SE line 4c', true],
    ['church_employee_income_cents', 'Church employee income', false],
  ] as const;
  const missing: string[] = [];
  const triggers: string[] = [];
  const rows = [];
  let subtotal = 0n;
  for (const [key, label, signed] of fields) {
    const amount = d[key];
    const screening = key === 'net_se_earnings_cents' || key === 'schedule_se_line_4c_cents' || key === 'church_employee_income_cents';
    if (amount === null) {
      // The input of the other year is not asked for.
      if (key === (year === 2025 ? 'schedule_se_line_4c_cents' : 'net_se_earnings_cents')) continue;
      if (!screening || year === 2025) missing.push(key);
      rows.push({ label, screening, value: 'Not supplied' });
      continue;
    }
    if (typeof amount !== 'number' || !Number.isSafeInteger(amount) || (!signed && amount < 0)) return null;
    if (!screening) subtotal += BigInt(amount);
    if (year === 2025 && key === 'net_se_earnings_cents' && amount >= 40000) triggers.push('NET_SE_EARNINGS_THRESHOLD');
    if (year === 2025 && key === 'church_employee_income_cents' && amount >= 10828) triggers.push('CHURCH_EMPLOYEE_THRESHOLD');
    rows.push({ label, screening, value: amount + ' cents' });
  }
  if (year !== 2025) missing.push('SCHEDULE_SE_YEAR_RULES');
  if (!Number.isSafeInteger(Number(subtotal)) || Number(subtotal) !== d.total_income_cents ||
      JSON.stringify(missing) !== JSON.stringify(d.unresolved_inputs) ||
      JSON.stringify(triggers) !== JSON.stringify(d.schedule_se_triggers)) return null;
  const reported = d.reported_income_subtotal_cents;
  let difference: string | null = null;
  if (reported !== null) {
    if (typeof reported !== 'number' || !Number.isSafeInteger(reported)) return null;
    const complete = ['w2_wages_cents', 'schedule_c_net_cents', 'investment_income_cents'].every(k => d[k] !== null);
    if (complete) difference = String(subtotal - BigInt(reported));
  }
  if ((difference === null ? null : Number(difference)) !== d.subtotal_difference_cents) return null;
  return { rows, subtotal: String(subtotal), triggers, year, reported, difference };
}

function IndividualReview({ advisory }: { advisory: ClientWorkforceAdvisory }) {
  const data = individualDetails(advisory);
  if (!data) return <p role="alert">Income or screening details are inconsistent. Run A21 again before review.</p>;
  return (
    <section aria-label="Individual income review">
      <ul>{data.rows.filter(r => !r.screening).map(r => <li key={r.label}>{r.label} · {r.value}</li>)}</ul>
      <strong>Reported subtotal · {data.subtotal} cents</strong>
      {data.reported !== null && <p>{data.difference === null ? 'The subtotal of the return cannot be compared until all three amounts are entered.'
        : data.difference === '0' ? 'Agrees with the subtotal of the return.'
          : 'Differs from the subtotal of the return by ' + data.difference + ' cents.'}</p>}
      <p>Schedule SE screening only. These amounts are excluded from the subtotal.</p>
      <ul>{data.rows.filter(r => r.screening).map(r => <li key={r.label}>{r.label} · {r.value}</li>)}</ul>
      {data.year !== 2025 && <p>Verify the Schedule SE rules for {data.year}.</p>}
      {data.triggers.map(code => <p key={code}>{code === 'NET_SE_EARNINGS_THRESHOLD'
        ? 'Review self-employment earnings threshold.' : 'Review church employee income threshold.'}</p>)}
      <OpenFacts missing={null} unsupported={advisory.structured_data.facts_without_evidence} />
      <p>A preparer must confirm missing amounts and filing requirements. Do not use these amounts in a return.</p>
    </section>
  );
}

function deductionDetails(adv: ClientWorkforceAdvisory) {
  const d = adv.structured_data;
  if (adv.human_review_required !== true || adv.authoritative_mutation !== false ||
      adv.external_submission_allowed !== false || d?.tax_year !== adv.scope.tax_year ||
      d.eligibility_verified !== false || d.filing_authorized !== false ||
      typeof d.filing_status !== 'string' || !Array.isArray(d.issues) ||
      !d.issues.every(x => typeof x === 'string')) return null;
  const fields = [
    ['salt_paid_cents', 'State and local taxes paid'], ['salt_magi_cents', 'Modified AGI'],
    ['salt_cap_cents', 'Tax limit'], ['salt_excluded_cents', 'Excluded by limit'],
    ['allowable_salt_cents', 'Tax candidate'], ['mortgage_interest_cents', 'Mortgage interest'],
    ['charitable_contributions_cents', 'Gifts'], ['total_itemized_cents', 'Candidate subtotal'],
  ] as const;
  const rows = [];
  for (const [key, label] of fields) {
    const value = d[key];
    if (value !== null && (typeof value !== 'number' || !Number.isSafeInteger(value) ||
        (value < 0 && key !== 'salt_magi_cents'))) return null;
    rows.push({ label, value: value === null ? 'Unresolved' : value + ' cents' });
  }
  const paid = d.salt_paid_cents as number | null;
  const cap = d.salt_cap_cents as number | null;
  const tax = d.allowable_salt_cents as number | null;
  const interest = d.mortgage_interest_cents as number | null;
  const gifts = d.charitable_contributions_cents as number | null;
  if (paid === null ? tax !== null : cap !== null ? tax !== Math.min(paid, cap) :
      tax !== null && tax !== paid) return null;
  if (d.salt_excluded_cents !== (paid === null || tax === null ? null : paid - tax) ||
      d.total_itemized_cents !== (tax === null || interest === null || gifts === null ? null : tax + interest + gifts)) return null;
  // Older worksheets carry no links. Newer ones must split the candidates exactly.
  const linked = d.linked_candidate_subtotal_cents, unlinked = d.unlinked_candidate_subtotal_cents;
  if (linked !== undefined || unlinked !== undefined) {
    if (typeof linked !== 'number' || typeof unlinked !== 'number' || !Number.isSafeInteger(linked) ||
        !Number.isSafeInteger(unlinked) || linked < 0 || unlinked < 0 ||
        linked + unlinked !== (tax ?? 0) + (interest ?? 0) + (gifts ?? 0)) return null;
    rows.push({ label: 'With a named document', value: linked + ' cents' }, { label: 'Without one', value: unlinked + ' cents' });
  }
  return { rows, issues: d.issues, status: d.filing_status };
}

export function DeductionReview({ advisory }: { advisory: ClientWorkforceAdvisory }) {
  const data = deductionDetails(advisory);
  if (!data) return <p role="alert">Inconsistent deduction worksheet. Run A22 again before review.</p>;
  return <section aria-label="Deduction worksheet">
    <p>Filing status · {data.status || 'Unresolved'}</p>
    <ul>{data.rows.map(row => <li key={row.label}>{row.label} · {row.value}</li>)}</ul>
    {data.issues.map((issue, i) => <p key={i}>{issue.replaceAll('_', ' ')}</p>)}
    <OpenFacts missing={advisory.structured_data.missing_facts} unsupported={advisory.structured_data.facts_without_evidence} />
    <p>Preparer must verify eligibility and supporting records. Filing is not authorized.</p>
  </section>;
}

type CreditAdvisory = Pick<ClientWorkforceAdvisory, 'agent_id' | 'scope' | 'structured_data' |
  'human_review_required' | 'authoritative_mutation' | 'external_submission_allowed'> & { evidence_pins: readonly unknown[] };

function creditDetails(adv: CreditAdvisory) {
  const d = adv.structured_data;
  const year = adv.scope.tax_year;
  if (adv.agent_id !== 'A23' || adv.human_review_required !== true || adv.authoritative_mutation !== false ||
      adv.external_submission_allowed !== false || d?.tax_year !== year || d.eligibility_verified !== false ||
      d.filing_authorized !== false || typeof d.filing_status !== 'string' || !Array.isArray(d.issues) ||
      !Array.isArray(adv.evidence_pins)) return null;
  const count = (v: unknown): v is number | null =>
    v === null || (typeof v === 'number' && Number.isSafeInteger(v) && v >= 0);
  const children = d.qualifying_children;
  const others = d.other_qualifying_dependents;
  const income = d.credit_magi_cents as number | null;
  if (!count(children) || !count(others) ||
      (income !== null && (typeof income !== 'number' || !Number.isSafeInteger(income)))) return null;
  const rate = year === 2025 ? 220000 : year === 2024 ? 200000 : null;
  const threshold = d.filing_status === 'MFJ' ? 40000000 :
    ['SINGLE', 'MFS', 'HOH', 'QSS'].includes(d.filing_status) ? 20000000 : null;
  const gross = rate === null || children === null || others === null ? null : children * rate + others * 50000;
  const reduction = gross === null || income === null || threshold === null ? null :
    Math.min(gross, Math.ceil(Math.max(0, income - threshold) / 100000) * 5000);
  const total = gross === null || reduction === null ? null : gross - reduction;
  if (!count(gross) || d.gross_credit_cents !== gross || d.phaseout_start_cents !== (rate && threshold) ||
      d.phaseout_reduction_cents !== reduction || d.combined_candidate_cents !== total ||
      d.advisory_ctc_cents !== (others === 0 ? total : null) ||
      d.form_8867_due_diligence_required !== (children !== 0 || others !== 0)) return null;
  const issues = [
    children === null && 'QUALIFYING_CHILDREN_UNDER_17_REQUIRED',
    others === null && 'OTHER_QUALIFYING_DEPENDENTS_REQUIRED',
    income === null && 'CREDIT_MAGI_CENTS_REQUIRED',
    threshold === null && 'FILING_STATUS_REQUIRED',
    rate === null && 'CREDIT_YEAR_RULES_REQUIRED',
    reduction && 'PHASEOUT_APPLIED',
    !adv.evidence_pins.length && 'SUBSTANTIATION_MISSING',
  ].filter((v): v is string => typeof v === 'string');
  if (issues.length !== d.issues.length || !d.issues.every(x => issues.includes(x)) ||
      new Set(d.issues).size !== issues.length) return null;
  const reported = reportedFigure(d, adv.evidence_pins, total, others);
  return reported && { year, children, others, income, gross, reduction, total, issues, status: d.filing_status, reported: reported.text };
}

/** A figure from another calculation, compared only on the same basis. Null when the stored comparison does not add up. */
function reportedFigure(d: Readonly<Record<string, unknown>>, pins: readonly unknown[], total: number | null, others: unknown) {
  const reference = d.engine_reference as Record<string, unknown> | null | undefined;
  if (!reference) return d.screening_minus_engine_cents == null ? { text: null } : null;
  const figure = reference.reported_cents, combined = reference.basis === 'COMBINED_PRE_LIABILITY';
  if (typeof figure !== 'number' || !Number.isSafeInteger(figure) || figure < 0 ||
      (!combined && reference.basis !== 'CHILD_ONLY_PRE_LIABILITY') ||
      !pins.some(pin => (pin as { source_id?: unknown } | null)?.source_id === reference.source_id)) return null;
  const delta = total !== null && (combined || others === 0) ? total - figure : null;
  if (d.screening_minus_engine_cents !== delta ||
      d.reconciliation !== (delta === null ? 'UNRESOLVED' : delta === 0 ? 'MATCH' : 'MISMATCH')) return null;
  return { text: 'Other calculation ' + reference.source_id + ' · ' + figure + ' cents · ' +
    (delta === null ? 'Not comparable.' : delta === 0 ? 'Same amount.' : 'Differs by ' + delta + ' cents.') };
}

export function CreditReview({ advisory }: { advisory: CreditAdvisory }) {
  const data = creditDetails(advisory);
  if (!data) return <p role="alert">Inconsistent credit worksheet. Run A23 again before review.</p>;
  const money = (value: number | null) => value === null ? 'Unresolved' : value + ' cents';
  return <section aria-label="Dependent credit worksheet">
    <p>Tax year {data.year} · {data.status || 'Status missing'}</p>
    <p>Qualifying children · {data.children ?? 'Unknown'} · Other dependents · {data.others ?? 'Unknown'}</p>
    <p>Modified income · {money(data.income)}</p>
    <p>Gross credit · {money(data.gross)} · Phaseout reduction · {money(data.reduction)}</p>
    <strong>Combined candidate before liability limits · {money(data.total)}</strong>
    {data.issues.map(issue => <p key={issue}>{issue.replaceAll('_', ' ')}</p>)}
    <OpenFacts missing={advisory.structured_data.missing_facts} unsupported={advisory.structured_data.facts_without_evidence} />
    {data.reported && <p>{data.reported}</p>}
    {!!advisory.structured_data.reported_carryover_cents && <p>Reported carryover · {String(advisory.structured_data.reported_carryover_cents)} cents · Not applied</p>}
    <p>Preparer must verify eligibility, documentation and liability limits. Filing is not authorized.</p>
  </section>;
}

export function DepreciationReview({ advisory }: { advisory: CreditAdvisory }) {
  const data = depreciationComparison(advisory.structured_data, advisory.scope.tax_year, advisory.evidence_pins.length);
  const open = <OpenFacts missing={advisory.structured_data?.missing_facts} unsupported={advisory.structured_data?.facts_without_evidence} />;
  if (!data) return <><p role="alert">Approval unavailable. Verify evidence, asset dates, basis and method assumptions, then rerun A24.</p>{open}</>;
  return <section aria-label="First-year depreciation comparison">
    <p>Placed in service {data.date} · Five-year asset · Half-year convention</p>
    <p>Cost basis {data.basis} cents · Adjusted basis {data.adjusted} cents</p>
    <p>Straight line · {data.straight} cents</p>
    <p>200% declining balance · {data.declining} cents</p>
    <p>{data.reference}</p>
    {open}
    {advisory.structured_data.reconciliation === 'MISMATCH' && <p className="text-amber-300">The other calculation shows different amounts.</p>}
    {!depreciationProposalApproval(advisory.structured_data, advisory.scope.tax_year, advisory.evidence_pins) &&
      <p role="status" className="text-amber-300">This comparison cannot be approved yet. Name a document for every entry and rerun A24.</p>}
    <p>Verify eligibility and elections separately. Approval does not elect a method or authorize filing.</p>
    <A24DepreciationEvidenceView
      structuredData={advisory.structured_data}
      evidencePins={advisory.evidence_pins as readonly A24EvidencePin[]}
    />
  </section>;
}

type PayrollAdvisory = Omit<CreditAdvisory, 'evidence_pins'> & {
  evidence_pins: readonly { source_id: string; document_version: number }[];
};

function payrollDetails(adv: PayrollAdvisory) {
  const d = adv.structured_data;
  const money = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0;
  if (adv.agent_id !== 'A25' || adv.human_review_required !== true || adv.authoritative_mutation !== false ||
      adv.external_submission_allowed !== false || d?.tax_year !== adv.scope.tax_year ||
      d.filing_authorized !== false || d.payment_authorized !== false || !Array.isArray(adv.evidence_pins) ||
      !Array.isArray(d.quarters) || d.quarters.length > 4) return null;
  const wages = d.form_941_wages_cents;
  const annual = d.form_w3_wages_cents;
  const tax = d.form_941_withheld_cents;
  const w3 = d.form_w3_withheld_cents;
  if (!money(wages) || !money(annual) || (tax !== null && !money(tax)) || (w3 !== null && !money(w3))) return null;
  const difference = money(tax) && money(w3) ? tax - w3 : null;
  if (d.variance_cents !== wages - annual || d.withholding_variance_cents !== difference) return null;
  const rows = [];
  const affected: number[] = [];
  let wageSum = 0, taxSum = 0, previous = 0;
  for (const q of d.quarters) {
    if (!q || !money(q.quarter) || q.quarter <= previous || q.quarter > 4 ||
        !money(q.wages_cents) || !money(q.withheld_cents) || !money(q.register_wages_cents) ||
        !money(q.register_withheld_cents) || q.wages_cents - q.register_wages_cents !== q.wage_variance_cents ||
        q.withheld_cents - q.register_withheld_cents !== q.withholding_variance_cents) return null;
    const pin = adv.evidence_pins.find(p => p?.source_id === q.source_id);
    if (!pin || typeof pin.source_id !== 'string' || !pin.source_id || !money(pin.document_version) || !pin.document_version) return null;
    // Older results name no register. A named one must be a selected document.
    if (q.register_source_id && !adv.evidence_pins.some(p => p?.source_id === q.register_source_id)) return null;
    previous = q.quarter;
    wageSum += q.wages_cents;
    taxSum += q.withheld_cents;
    if (q.wage_variance_cents || q.withholding_variance_cents) affected.push(previous);
    rows.push({ ...q, version: pin.document_version });
  }
  if (!money(wageSum) || !money(taxSum)) return null;
  const missing = [1, 2, 3, 4].filter(n => !rows.some(q => q.quarter === n));
  const issues: string[] = [];
  if (wages !== annual) issues.push('ANNUAL_WAGE_VARIANCE');
  if (difference === null) issues.push('WITHHOLDING_INCOMPLETE');
  else if (difference) issues.push('ANNUAL_WITHHOLDING_VARIANCE');
  if (!adv.evidence_pins.length) issues.push('SUPPORT_MISSING');
  if (missing.length) issues.push('QUARTER_COVERAGE_INCOMPLETE');
  else {
    if (wageSum !== wages) issues.push('QUARTER_WAGES_DISAGREE_WITH_TOTAL');
    if (tax !== null && taxSum !== tax) issues.push('QUARTER_WITHHOLDING_DISAGREES_WITH_TOTAL');
  }
  if (JSON.stringify(d.issues) !== JSON.stringify(issues) ||
      JSON.stringify(d.missing_quarters) !== JSON.stringify(missing) ||
      JSON.stringify(d.affected_quarters) !== JSON.stringify(affected)) return null;
  const unsupported = rows.filter(q => q.register_source_id !== undefined && (!q.register_source_id || q.register_source_id === q.source_id)).map(q => q.quarter);
  return { rows, unsupported, wages, annual, difference, tax: money(tax) ? tax : 'Unknown', w3: money(w3) ? w3 : 'Unknown', missing, issues };
}

export function PayrollReview({ advisory }: { advisory: PayrollAdvisory }) {
  const data = payrollDetails(advisory), more = advisory.structured_data;
  if (!data) return <p role="alert">Payroll evidence or calculations are inconsistent. Rerun A25 before review.</p>;
  return <section aria-label="Payroll reconciliation">
    <p>Annual wages in cents · 941 {data.wages} · W-3 {data.annual} · Difference {data.wages - data.annual}</p>
    <p>Federal withholding in cents · 941 {data.tax} · W-3 {data.w3} · Difference {data.difference ?? 'Unknown'}</p>
    {data.rows.map(q => <div key={q.quarter}>
      <strong>Q{q.quarter} · {q.source_id} · Version {q.version}</strong>
      {q.register_source_id && <p>Payroll register · {q.register_source_id}</p>}
      <p>Wages · {q.wages_cents} less register {q.register_wages_cents} = {q.wage_variance_cents} cents</p>
      <p>Withholding · {q.withheld_cents} less register {q.register_withheld_cents} = {q.withholding_variance_cents} cents</p>
    </div>)}
    {data.missing.map(n => <p key={n}>Q{n} missing</p>)}
    {data.issues.map(code => <p key={code}>{code.replaceAll('_', ' ')}</p>)}
    <OpenFacts missing={more.missing_annual_facts} unsupported={more.annual_facts_without_evidence} />
    {more.annual_sources_overlap === true && <p className="text-amber-300">The same document is named for the 941 and the W-3. Name a separate one for each.</p>}
    {data.unsupported.length > 0 && <p className="text-amber-300">No separate payroll register named for: {data.unsupported.map(n => `Q${n}`).join(', ')}.</p>}
    {more.offsetting_quarter_variances === true && <p className="text-amber-300">Differences in the quarters cancel each other out. Check each quarter.</p>}
    <p>Review does not authorize payment or filing.</p>
  </section>;
}

type EstimateReceipt = { source_id: string; amount_cents: number; payment_date: string | null };

/** The schedule is calculated again from the stored entries. A result that does not add up is not shown. */
function estimateDetails(adv: CreditAdvisory) {
  const d = adv.structured_data, year = adv.scope.tax_year;
  if (adv.agent_id !== 'A26' || adv.human_review_required !== true || adv.authoritative_mutation !== false ||
      adv.external_submission_allowed !== false || d?.tax_year !== year || d.payment_authorized !== false ||
      d.filing_authorized !== false || !Array.isArray(d.gaps) || !Array.isArray(d.installments)) return null;
  try {
    const { proposal } = estimateTax(d, year), rows = proposal?.installments ?? [], stored: unknown[] = d.installments;
    const same = (row: object, other: unknown) => Object.entries(row).every(([key, value]) => (other as Record<string, unknown> | null)?.[key] === value);
    if (stored.length !== rows.length || !rows.every((row, n) => same(row, stored[n])) ||
        (proposal ? !(['safe_harbor_target_cents', 'remaining_due_cents', 'unapplied_cents'] as const).every(key => d[key] === proposal[key]) : d.safe_harbor_target_cents !== null)) return null;
    const list = d.payment_receipts;
    if (list === undefined || list === null) return { proposal, receipts: null, total: null, difference: null };
    const pins: readonly unknown[] = adv.evidence_pins;
    if (!Array.isArray(list) || !list.every((r): r is EstimateReceipt => typeof r?.source_id === 'string' && Number.isSafeInteger(r.amount_cents) && r.amount_cents > 0 &&
        (r.payment_date === null || typeof r.payment_date === 'string') && pins.some(p => (p as { source_id?: unknown } | null)?.source_id === r.source_id))) return null;
    const total = list.reduce((sum, r) => sum + r.amount_cents, 0), paid = d.estimated_payments_cents;
    const difference = typeof paid === 'number' ? total - paid : null;
    if (!Number.isSafeInteger(total) || d.receipt_total_cents !== total || d.receipt_minus_reported_cents !== difference) return null;
    return { proposal, receipts: list, total, difference };
  } catch { return null; }
}

type PlanningRow = { strategy_name: string; scenario_tax_cents: number; estimated_savings_cents: number; implementation_cost_cents: number | null };
function planningDetails(adv: CreditAdvisory) {
  const d = adv.structured_data;
  if (adv.agent_id !== 'A27' || adv.human_review_required !== true || adv.authoritative_mutation !== false || adv.external_submission_allowed !== false ||
      !d || !planningIsConsistent(d, adv.scope.tax_year, adv.evidence_pins as readonly EstimatePin[])) return null;
  return { rows: d.comparisons as PlanningRow[], open: d.evidence_review_blockers as string[], missing: d.missing_inputs as string[], costs: d.missing_costs_for as string[],
    lowest: d.lowest_total_cost_cents as number | null, leaders: d.lowest_cost_strategies as string[], baselineLowest: d.baseline_among_lowest === true };
}
const PLANNING_OPEN: Record<string, string> = { tax_mismatch: 'the tax differs from its calculation', rule_set_mismatch: 'the calculation used other rules', cost_mismatch: 'the cost differs from its document',
  missing_calculation_link: 'no calculation is named', missing_cost_link: 'no document for the cost', missing_assumptions_link: 'No document for the assumptions', missing_rule_set_link: 'No document for the rules',
  rule_set: 'the rules', assumptions: 'the assumptions', baseline_evidence: 'documents' };
/** "First:cost_mismatch" in plain words. A name may contain a colon, so only the last part is the reason. */
const planningOpen = (entry: string) => { const cut = entry.lastIndexOf(':'), why = entry.slice(cut + 1); return (cut < 0 ? '' : entry.slice(0, cut) + ': ') + (PLANNING_OPEN[why] ?? why); };

export function PlanningReview({ advisory }: { advisory: CreditAdvisory }) {
  const data = planningDetails(advisory), d = advisory.structured_data;
  if (!data) return <p role="alert">This comparison is inconsistent. Rerun A27 before review.</p>;
  return <section aria-label="Planning comparison">
    <p>Tax without a change · {String(d.baseline_tax_cents)} cents</p>
    {data.rows.map(r => <p key={r.strategy_name}>{r.strategy_name} · tax {r.scenario_tax_cents} · {r.estimated_savings_cents === 0 ? 'no change' : `${Math.abs(r.estimated_savings_cents)} ${r.estimated_savings_cents > 0 ? 'less' : 'more'}`} · cost {r.implementation_cost_cents ?? 'not entered'} cents</p>)}
    {data.lowest !== null ? <p>Lowest tax and cost together · {data.lowest} cents · {[...(data.baselineLowest ? ['no change'] : []), ...data.leaders].join(', ')}</p> : <p>No order is given while something is open.</p>}
    {data.missing.length > 0 && <p className="text-amber-300">Not entered: {data.missing.map(m => PLANNING_OPEN[m] ?? m).join(', ')}.</p>}
    {data.open.length > 0 && <ul className="text-amber-300">{data.open.map(o => <li key={o}>{planningOpen(o)}</li>)}</ul>}
    {!planningProposalApproval(d, advisory.scope.tax_year, advisory.evidence_pins as readonly EstimatePin[]) && <p role="status" className="text-amber-300">This comparison cannot be approved yet. Add what is missing and rerun A27.</p>}
    <p>Entered figures are compared, not calculated. Approval accepts the comparison only. It approves no tax plan and shows nothing to the client.</p>
  </section>;
}

const CALC_WORDS: Record<string, string> = { computed_total_tax_cents: 'total tax', total_payments_and_credits_cents: 'payments and credits', balance_due_cents: 'balance due', reported_balance_due_cents: 'balance due',
  refund_cents: 'refund', reported_refund_cents: 'refund', balance_due: 'balance due', refund: 'refund', tax_components_cents: 'single tax amounts', payment_components_cents: 'single payments', snapshot_source_id: 'document of the input data',
  snapshot_ref: 'reference of the input data', engine_version: 'engine version', rule_set_id: 'rules', tax_year: 'tax year', calculation_ref: 'calculation reference', primary_output: 'first calculation', comparison_output: 'second calculation',
  tax_component_evidence: 'documents of the tax amounts', payment_component_evidence: 'documents of the payments' };
/** "primary_output.refund_cents" and "tax_component_evidence[0].amount_cents" in plain words. Lines count from 1 for people. */
const calcWords = (key: string) => {
  const line = /^(\w+)\[(\d+)\]\.amount_cents$/.exec(key);
  if (line) return `${CALC_WORDS[line[1]] ?? line[1]}, line ${Number(line[2]) + 1}`;
  return key.split('.').map(part => CALC_WORDS[part] ?? part).join(': ');
};
type CalculationData = { computed_total_tax_cents: number; total_payments_and_credits_cents: number; expected_balance_due_cents: number; expected_refund_cents: number; reported_balance_due_cents: number | null; reported_refund_cents: number | null;
  discrepancies: string[]; missing_inputs: string[]; missing_evidence: string[]; verification_status: string };
function calculationDetails(adv: CreditAdvisory): CalculationData | null {
  const d = adv.structured_data;
  return adv.agent_id === 'A28' && adv.human_review_required === true && adv.authoritative_mutation === false && adv.external_submission_allowed === false &&
    d && calculationIsConsistent(d, adv.scope.tax_year, adv.evidence_pins as readonly EstimatePin[]) ? d as unknown as CalculationData : null;
}

export function CalculationReview({ advisory }: { advisory: CreditAdvisory }) {
  const d = calculationDetails(advisory);
  if (!d) return <p role="alert">This check of a calculation is inconsistent. Rerun A28 before review.</p>;
  const missing = [...new Set([...d.missing_inputs, ...d.missing_evidence].map(calcWords))];
  return <section aria-label="Calculation check">
    <p>Total tax · {d.computed_total_tax_cents} cents</p>
    <p>Payments and credits · {d.total_payments_and_credits_cents} cents</p>
    <p>Balance due · expected {d.expected_balance_due_cents}, entered {d.reported_balance_due_cents ?? 'nothing'} cents</p>
    <p>Refund · expected {d.expected_refund_cents}, entered {d.reported_refund_cents ?? 'nothing'} cents</p>
    {d.discrepancies.length > 0 && <><p className="text-amber-300">Does not agree:</p><ul className="text-amber-300">{d.discrepancies.map(x => <li key={x}>{calcWords(x)}</li>)}</ul></>}
    {missing.length > 0 && <p className="text-amber-300">Missing: {missing.join(', ')}.</p>}
    {d.verification_status === 'REPORTED_EVIDENCE_MATCH' && <p>All entered amounts and both calculations agree.</p>}
    <p>Entered figures are compared. The tax engine did not run here, and this check approves no return.</p>
  </section>;
}

const ASSEMBLY_CHECKS: Record<string, string> = { required_forms_selected: 'All required forms are selected', verified_facts_complete: 'Facts are entered as verified', approved_calculation_run: 'The calculation is approved',
  form_mapping_complete: 'The forms are entered as filled from the facts', open_blocking_exceptions: 'The case has no open points', case_available: 'The case is open for work', selected_forms: 'At least one form is selected',
  mapping_dependencies: 'Every form and the forms it needs name a document', reported_evidence_links_complete: 'Documents and references belong together' };
const ASSEMBLY_ISSUES: Record<string, string> = { FACT_SNAPSHOT_EVIDENCE_REQUIRED: 'No document for the facts', FACT_SNAPSHOT_INCOMPLETE: 'The facts are not complete', CALCULATION_APPROVAL_EVIDENCE_REQUIRED: 'No document for the approved calculation',
  CALCULATION_APPROVAL_NOT_REPORTED: 'The calculation is not entered as approved', CASE_APPROVAL_EVIDENCE_REQUIRED: 'No document for the approval of the case', CASE_APPROVAL_NOT_REPORTED: 'The case is not entered as approved',
  BLOCKING_EXCEPTION_EVIDENCE_MISMATCH: 'Open points exist, or their number differs', REQUIRED_FORM_MANIFEST_MISMATCH: 'The required forms differ from the approval', APPROVED_MANIFEST_FORMS_MISSING: 'An approved form is not selected',
  CALCULATION_SNAPSHOT_MISMATCH: 'The calculation used other facts', CASE_APPROVAL_CONTEXT_MISMATCH: 'The approval of the case belongs to another calculation', PREREQUISITE_EVIDENCE_NOT_DISTINCT: 'The same document is named for different things',
  FORM_MAPPING_NOT_REPORTED_COMPLETE: 'The forms are not entered as filled', FORM_MAPPING_EVIDENCE_INCOMPLETE: 'A form has no complete record of how it was filled' };
type AssemblyRow = { form_id: string; root_blockers: string[]; mapping_evidence_chain_complete: boolean };
/** Shown only when the stored answer does not contradict itself and claims no approval. */
function assemblyDetails(adv: CreditAdvisory) {
  const d = adv.structured_data, list = (v: unknown): v is string[] => Array.isArray(v) && v.every(x => typeof x === 'string');
  if (adv.agent_id !== 'A29' || adv.human_review_required !== true || adv.authoritative_mutation !== false || adv.external_submission_allowed !== false || !d ||
      d.authoritative_approvals_verified !== false || d.return_use !== 'BLOCKED' || d.return_written !== false || d.filing_authorized !== false) return null;
  const checks = d.checks as Record<string, unknown> | null, evidence = d.assembly_evidence as { issues?: unknown; links_complete?: unknown } | null, unmet = d.unmet_prerequisites, missing = d.missing_forms, rows = d.checklist, issues = evidence?.issues;
  if (!checks || typeof checks !== 'object' || !list(unmet) || !list(missing) || !list(issues) || !Array.isArray(rows)) return null;
  if (!rows.every((r): r is AssemblyRow => typeof r?.form_id === 'string' && list(r.root_blockers) && typeof r.mapping_evidence_chain_complete === 'boolean')) return null;
  const open = Object.keys(ASSEMBLY_CHECKS).filter(key => checks[key] !== true);
  if (Object.keys(checks).length !== Object.keys(ASSEMBLY_CHECKS).length || open.length !== unmet.length || !open.every(key => unmet.includes(key)) ||
      d.assembly_readiness !== (open.length ? 'BLOCKED' : 'REPORTED_LINKS_MATCH') || evidence!.links_complete !== (issues.length === 0) ||
      (checks.reported_evidence_links_complete === true) !== (issues.length === 0 && rows.every(r => r.mapping_evidence_chain_complete)) ||
      (!open.length && missing.length > 0)) return null;
  // Older answers and other databases have no count. A count that contradicts a finished check is refused.
  const facts = (d.recorded_case_facts ?? null) as { open_points?: unknown; approved_calculations?: unknown } | null, number = (v: unknown) => v === null || (Number.isSafeInteger(v) && (v as number) >= 0);
  if (facts && (!number(facts.open_points) || !number(facts.approved_calculations) || (facts.open_points && checks.open_blocking_exceptions === true) || (facts.approved_calculations === 0 && checks.approved_calculation_run === true))) return null;
  const recorded = facts ? [typeof facts.open_points === 'number' ? `open points ${facts.open_points}` : '', typeof facts.approved_calculations === 'number' ? `approved calculations ${facts.approved_calculations}` : ''].filter(Boolean) : [];
  return { open, missing, issues, rows, recorded };
}

export function AssemblyReview({ advisory }: { advisory: CreditAdvisory }) {
  const data = assemblyDetails(advisory);
  if (!data) return <p role="alert">This checklist is inconsistent. Rerun A29 before review.</p>;
  return <section aria-label="Return checklist">
    <ul>{Object.entries(ASSEMBLY_CHECKS).map(([key, label]) => <li key={key} className={data.open.includes(key) ? 'text-amber-300' : undefined}>{data.open.includes(key) ? 'Open' : 'Done'} · {label}</li>)}</ul>
    {data.recorded.length > 0 && <p>On record for this case · {data.recorded.join(', ')}</p>}
    {data.issues.length > 0 && <><p className="text-amber-300">Why it is open:</p><ul className="text-amber-300">{data.issues.map(x => <li key={x}>{ASSEMBLY_ISSUES[x] ?? x}</li>)}</ul></>}
    {data.missing.length > 0 && <p className="text-amber-300">Forms not selected: {data.missing.join(', ')}.</p>}
    {data.rows.length > 0 && <p>Order of work · {data.rows.map(r => r.form_id + (r.root_blockers.includes(r.form_id) ? ' (no document)' : r.root_blockers.length ? ` (waits for ${r.root_blockers.join(', ')})` : '')).join(' → ')}</p>}
    <p>{data.recorded.length ? 'Everything else is' : 'These are'} entered statements. Approvals are decided and checked on the pages of the case. No return was written.</p>
  </section>;
}

export function EstimateReview({ advisory }: { advisory: CreditAdvisory }) {
  const data = estimateDetails(advisory), d = advisory.structured_data;
  if (!data) return <p role="alert">This payment estimate is inconsistent. Rerun A26 before review.</p>;
  return <section aria-label="Estimated payments">
    {data.proposal ? <>
      <p>Amount to reach by payments and withholding · {data.proposal.safe_harbor_target_cents} cents · Still open {data.proposal.remaining_due_cents} cents</p>
      {data.proposal.installments.map(row => <p key={row.period}>Payment {row.period} · planned {row.scheduled_cents} · already covered {row.applied_cents} · open {row.remaining_cents} cents</p>)}
    </> : <p>No schedule was calculated.</p>}
    {advisory.scope.tax_year !== 2025 && <p className="text-amber-300">Only 2025 has a schedule. No CPA has confirmed the amounts of another year.</p>}
    {data.receipts?.map(r => <p key={r.source_id}>Receipt {r.source_id} · {r.amount_cents} cents · {r.payment_date ?? 'no date'}</p>)}
    {data.receipts === null && <p className="text-amber-300">No receipts were given for the payments already made.</p>}
    {!!data.difference && <p className="text-amber-300">The receipts differ from the payments entered by {data.difference} cents.</p>}
    {data.receipts?.some(r => r.payment_date === null) && <p className="text-amber-300">A receipt has no payment date.</p>}
    <OpenFacts missing={d.missing_estimate_facts} unsupported={d.estimate_facts_without_evidence} />
    {!validEstimate(d, advisory.scope.tax_year, advisory.evidence_pins as readonly EstimatePin[]) &&
      <p role="status" className="text-amber-300">This estimate cannot be approved yet. Add what is missing and rerun A26.</p>}
    <p>Approval accepts the schedule only. It pays nothing, files nothing and decides no penalty.</p>
  </section>;
}

/** Display the saved advisory snapshot, not live billing records or caller-reported approval. */
function BillingRecordedReview({ advisory }: { advisory: ClientWorkforceAdvisory }) {
  const data = advisory.structured_data;
  const snapshot = data.recorded_billing_snapshot;
  const parsed = snapshot && typeof snapshot === 'object' && !Array.isArray(snapshot) ? snapshot as Record<string, unknown> : null;
  const invoices = parsed && Array.isArray(parsed.invoices) ? parsed.invoices : [];
  const lines = parsed && Array.isArray(parsed.selected_lines) ? parsed.selected_lines : [];
  const blockers = Array.isArray(data.recorded_billing_blockers) ? data.recorded_billing_blockers.filter(v => typeof v === 'string') : [];
  return <section aria-label="Recorded billing review" className="space-y-2 rounded border border-slate-700 p-3 text-sm">
    <p className="font-semibold">Recorded billing review</p>
    <p>Approval is unavailable: verified fee terms and approved charges are not recorded by this workflow.</p>
    {!parsed ? <p>No scoped billing snapshot is available.</p> : parsed.year_count !== 1 || parsed.matching_year !== true ?
      <p>Invoices cannot be attributed to this tax year.</p> : <>
        <p>{invoices.length} recorded invoices · {lines.length} selected invoice lines</p>
        {typeof parsed.selected_invoice_id === 'string' && <p>Selected invoice: {parsed.selected_invoice_id}</p>}
        {typeof data.recorded_posted_invoice_total_cents === 'number' && <p>Recorded posted invoice total: {data.recorded_posted_invoice_total_cents} cents (includes invoice adjustments and tax; not a fee cap).</p>}
      </>}
    {blockers.length > 0 && <ul className="list-disc pl-5">{blockers.map((b, i) => <li key={i}>{b.replaceAll('_', ' ')}</li>)}</ul>}
  </section>;
}
