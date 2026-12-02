export function reportClientError(
  error: Error,
  incidentId?: string,
  metadata?: Record<string, unknown>
): void {
  if (import.meta.env.DEV) {
    console.warn('[TaxGuard Telemetry]', incidentId || 'NO_ID', error.message, metadata);
  }
}
