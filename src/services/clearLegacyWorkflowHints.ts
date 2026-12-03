export function clearLegacyWorkflowHints(): void {
  if (typeof window === 'undefined') return;
  try {
    const legacyKeys = [
      'taxguard_legacy_stage',
      'taxguard_demo_stage',
      'taxguard_mock_workflow',
      'destria_stage_override',
    ];
    for (const k of legacyKeys) {
      window.localStorage.removeItem(k);
    }
  } catch {
    // storage may be unavailable
  }
}
