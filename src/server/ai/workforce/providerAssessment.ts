// Only display known service labels. Unknown integrations retain a row reference.
const labels = new Set(['supabase', 'railway', 'resend', 'stripe', 'openai', 'gemini', 'google', 'document_ai', 'email', 'sms', 'storage', 'ocr', 'payment', 'ai']);

export function providerAssessment(payload: Readonly<Record<string, unknown>>) {
  const map = payload.provider_statuses;
  const rows: unknown[] = Array.isArray(payload.providers) && map === undefined
    ? payload.providers
    : payload.providers === undefined && map && typeof map === 'object' && !Array.isArray(map)
      ? Object.entries(map).map(([name, status]) => ({
          name, operational: status === 'active', configured: status === 'active' || status === 'configured',
        }))
      : [];
  const operational: string[] = [];
  const unavailable: string[] = [];
  const seen = new Set<string>();
  let invalid = 0;
  const oversized = rows.length > 100;
  if (!oversized) for (const [index, row] of rows.entries()) {
    const item = row as Record<string, unknown>;
    const name = typeof item?.name === 'string' ? item.name.trim().toLowerCase() : '';
    if (!/^[a-z][a-z0-9_. -]{0,63}$/.test(name) || seen.has(name) ||
        typeof item.operational !== 'boolean' ||
        (item.configured !== undefined && typeof item.configured !== 'boolean') ||
        (item.approved !== undefined && typeof item.approved !== 'boolean')) {
      invalid++;
      continue;
    }
    seen.add(name);
    const label = labels.has(name) ? (item.name as string).trim() : 'Integration #' + (index + 1);
    if (item.operational && item.configured !== false && item.approved !== false) operational.push(label);
    else unavailable.push(label);
  }
  const review = oversized || invalid > 0 || !rows.length || unavailable.length > 0;
  const summary = oversized ? 'Provider limit exceeded. Submit up to 100 integrations.'
    : !rows.length ? 'Missing or ambiguous provider telemetry. Verify the approved inventory.'
    : `${operational.length} operational, ${unavailable.length} require verification, ${invalid} invalid or duplicate. Check approval, configuration and connectivity before retrying.`;
  return { operational, unavailable, invalid, review, summary };
}
