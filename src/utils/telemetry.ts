export function reportClientError(
  error: Error,
  incidentId?: string,
  meta?: Record<string, unknown>
): void {
  if (typeof import.meta !== 'undefined' && import.meta.env?.DEV) {
    console.warn('[Destria Telemetry]', {
      incidentId,
      name: error?.name,
      message: error?.message,
      meta,
    });
  }
}
