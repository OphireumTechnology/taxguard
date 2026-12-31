import React from 'react';
import { Alert } from '../ui';
import { A13PeriodRollforwardView, type A13PeriodRollforwardData } from './A13PeriodRollforwardView';
import {
  A14JournalProposalView,
  type A14AuditEntry,
  type A14EvidencePin,
  type A14JournalProposalData,
  type A14ReviewStatus,
} from './A14JournalProposalView';
import { A15EquityRollforwardView, type A15EquityRollforwardData } from './A15EquityRollforwardView';
import { A16BookToTaxBridgeView, type A16BookToTaxBridgeData } from './A16BookToTaxBridgeView';

export interface AccountingWorkforceAdvisoryViewProps {
  agentId: string;
  structuredData: Record<string, unknown> | null | undefined;
  evidencePins?: readonly A14EvidencePin[];
  reviewStatus?: string;
  auditTrail?: readonly A14AuditEntry[];
  clientScopeLabel?: string;
}

/**
 * Single zero-conflict integration adapter mounting all verified accounting workforce
 * advisory views (A13–A16). Explicitly refuses reserved A39 and unsupported agents
 * with a fail-closed alert so `CaseAiWorkforcePanel.tsx` can integrate in one line
 * after cross-agent reconciliation.
 */
export function AccountingWorkforceAdvisoryView({
  agentId,
  structuredData,
  evidencePins,
  reviewStatus,
  auditTrail,
  clientScopeLabel,
}: AccountingWorkforceAdvisoryViewProps) {
  if (agentId === 'A39') {
    return (
      <section aria-label="Reserved agent A39">
        <Alert tone="warning" title="Agent A39 is reserved">
          Agent A39 remains reserved pending owner definition and fails closed. No advisory output is rendered.
        </Alert>
      </section>
    );
  }

  switch (agentId) {
    case 'A13': {
      const rollforward = structuredData?.period_rollforward as A13PeriodRollforwardData | null | undefined;
      return (
        <A13PeriodRollforwardView
          data={rollforward}
          periodClosed={structuredData?.period_closed === true}
        />
      );
    }
    case 'A14':
      return (
        <A14JournalProposalView
          data={structuredData as unknown as A14JournalProposalData | null | undefined}
          evidencePins={evidencePins}
          reviewStatus={reviewStatus as A14ReviewStatus | undefined}
          auditTrail={auditTrail}
          clientScopeLabel={clientScopeLabel}
        />
      );
    case 'A15': {
      const equity = structuredData?.equity_rollforward as A15EquityRollforwardData | null | undefined;
      return <A15EquityRollforwardView data={equity} />;
    }
    case 'A16':
      return (
        <A16BookToTaxBridgeView
          data={structuredData as unknown as A16BookToTaxBridgeData | null | undefined}
          evidencePins={evidencePins}
          reviewStatus={reviewStatus}
          clientScopeLabel={clientScopeLabel}
        />
      );
    default:
      return (
        <section aria-label="Unsupported accounting advisory">
          <Alert tone="warning" title={`No accounting advisory view for ${agentId || 'unknown agent'}`}>
            This adapter supports A13, A14, A15, and A16 advisory outputs only.
          </Alert>
        </section>
      );
  }
}
