export function clearLegacyWorkflowHints(): void {
  if (typeof window === 'undefined') return;
  try {
    const keys = ['taxguard_legacy_stage', 'ar_tax_stage_hint'];
    for (const k of keys) {
      localStorage.removeItem(k);
      sessionStorage.removeItem(k);
    }
  } catch {
    // ignore
  }
}
