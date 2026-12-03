export function reportClientError(
  error: Error | string,
  incidentId?: string,
  context?: Record<string, unknown>
): void {
  if (import.meta.env.DEV) {
    console.warn('[ClientErrorTelemetry]', {
      incidentId,
      message: typeof error === 'string' ? error : error?.message,
      context,
    });
  }
}
