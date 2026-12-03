export function clearLegacyWorkflowHints(): void {
  if (typeof window === 'undefined') return;
  const legacyKeys = [
    'taxguard_legacy_stage',
    'ar_tax_portal_active_tab',
    'ar_tax_workspace_tab',
    'taxguard_workflow_hint',
  ];
  for (const key of legacyKeys) {
    try {
      localStorage.removeItem(key);
      sessionStorage.removeItem(key);
    } catch {
      // ignore storage errors
    }
  }
}
