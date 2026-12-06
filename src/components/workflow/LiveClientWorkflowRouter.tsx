import React from 'react';
import { AuthenticatedClientDashboard } from '../portal/AuthenticatedClientDashboard';

export interface LiveClientWorkflowRouterProps {
  clientId: string;
  taxYear: number;
  onTaxYearChange: (year: number) => void;
}

export const LiveClientWorkflowRouter: React.FC<LiveClientWorkflowRouterProps> = ({
  clientId,
  taxYear,
  onTaxYearChange,
}) => {
  return (
    <AuthenticatedClientDashboard
      clientId={clientId}
      selectedTaxYear={taxYear}
      onTaxYearChange={onTaxYearChange}
    />
  );
};
