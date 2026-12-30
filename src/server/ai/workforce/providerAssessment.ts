// Only display known service labels. Unknown integrations retain a row reference.
const labels = new Set(['supabase', 'railway', 'resend', 'stripe', 'openai', 'gemini', 'google', 'document_ai', 'email', 'sms', 'storage', 'ocr', 'payment', 'ai']);

export function providerAssessment(payload: Readonly<Record<string, unknown>>, tenant?: string) {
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
  const remediation: { provider: string; action: string }[] = [];
  const required = new Set<string>();
  const inventory = payload.required_providers;
  if (inventory !== undefined) {
    if (!Array.isArray(inventory) || !inventory.length || inventory.length > 100)
      throw new Error('INVALID_PROVIDER_INVENTORY');
    for (const entry of inventory) {
      const key = typeof entry === 'string' ? entry.trim().toLowerCase() : '';
      if (!/^[a-z][a-z0-9_. -]{0,63}$/.test(key) || required.has(key))
        throw new Error('INVALID_PROVIDER_INVENTORY');
      required.add(key);
    }
  }
  const seen = new Set<string>();
  let invalid = 0;
  const oversized = rows.length > 100;
  if (!oversized) for (const [index, row] of rows.entries()) {
    const item = row as Record<string, unknown>;
    if (item?.tenant_id !== undefined && (!tenant || item.tenant_id !== tenant))
      throw new Error('PROVIDER_SCOPE_DENIED');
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
    else {
      unavailable.push(label);
      remediation.push({ provider: label, action: item.approved === false ? 'VERIFY_APPROVAL'
        : item.configured === false ? 'CHECK_CONFIGURATION' : 'CHECK_CONNECTIVITY' });
    }
  }
  if (!oversized) Array.from(required).forEach((name, index) => {
    if (!seen.has(name)) remediation.push({ provider: labels.has(name) ? name : 'Required integration #' + (index + 1),
      action: 'OBTAIN_VALID_PROBE' });
  });
  const missing = remediation.filter(item => item.action === 'OBTAIN_VALID_PROBE').length;
  const review = missing > 0 || oversized || invalid > 0 || !rows.length || unavailable.length > 0;
  const summary = oversized ? 'Provider limit exceeded. Submit up to 100 integrations.'
    : !rows.length ? 'Missing or ambiguous provider telemetry. Verify the approved inventory.'
    : `${operational.length} operational, ${missing} missing required probes, ${unavailable.length} require verification, ${invalid} invalid or duplicate. Check approval, configuration and connectivity before retrying.`;
  return { remediation, missing, operational, unavailable, invalid, review, summary };
}
