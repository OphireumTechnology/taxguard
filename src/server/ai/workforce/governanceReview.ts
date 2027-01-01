export function governanceReview(p: Readonly<Record<string, unknown>>, tenant: string) {
  function invalid(): never { throw new Error('GOVERNANCE_INVALID_INPUT'); }
  function token(value: unknown) {
    if (typeof value !== 'string' || !/^[\w.:-]{1,128}$/.test(value)) return invalid();
    return value;
  }
  function count(value: unknown) {
    if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) return invalid();
    return value;
  }
  function agent(row: Record<string, unknown>) {
    if (row?.tenant_id !== tenant) throw new Error('GOVERNANCE_SCOPE_DENIED');
    const name = token(row.agent_id);
    if (!/^A(?:[0-5]\d|60)$/.test(name)) return invalid();
    return name;
  }
  token(tenant);
  const metrics = ['active_kill_switches', 'unapproved_model_attempts', 'budget_breaches'];
  const missing = metrics.filter(k => p[k] === undefined);
  const metric = (k: string) => p[k] === undefined ? 0 : count(p[k]);
  const stops = metric('active_kill_switches');
  const registry = p.registry_snapshot;
  const events = p.usage_events;
  const rules = new Map<string, { model: string; prompt: string; limit: number; runLimit: number | null; enabled: boolean }>();
  const seen = new Map<string, string>();
  const usage = new Map<string, { tokens: number; runs: number }>();
  const overages: { agent_id: string; excess_tokens: number; excess_runs: number }[] = [];
  const proposals = new Map<string, Set<string>>();
  function flag(name: string, action: string) {
    const actions = proposals.get(name) ?? new Set<string>();
    actions.add(action);
    proposals.set(name, actions);
  }
  let models = 0, prompts = 0, breaches = 0, retries = 0, blocked = 0;
  if (registry === undefined && events === undefined) {
    if (missing.length === metrics.length) return invalid();
  } else {
    if (!Array.isArray(registry) || !registry.length || registry.length > 61 ||
        !Array.isArray(events) || !events.length || events.length > 1000) return invalid();
    const window = token(p.window_id);
    for (const row of registry) {
      const name = agent(row);
      if (rules.has(name) || typeof row.enabled !== 'boolean' || row.window_id !== window) return invalid();
      rules.set(name, { model: token(row.model_version), prompt: token(row.prompt_version),
        limit: count(row.token_limit), runLimit: row.run_limit === undefined ? null : count(row.run_limit), enabled: row.enabled });
      if (name === 'A39' && row.enabled) flag(name, 'ESCALATE_RESERVED_CONFIGURATION');
    }
    for (const row of events) {
      const name = agent(row);
      const run = token(row.run_id);
      const model = token(row.model_version), prompt = token(row.prompt_version);
      const tokens = count(row.tokens);
      if (row.window_id !== window) return invalid();
      const signature = JSON.stringify([name, model, prompt, tokens]);
      if (seen.has(run)) {
        if (seen.get(run) !== signature) return invalid();
        retries++;
        continue;
      }
      seen.set(run, signature);
      const rule = rules.get(name);
      if (!rule || !rule.enabled || name === 'A39') {
        blocked++;
        flag(name, 'INVESTIGATE_UNAUTHORIZED_RUN');
      }
      if (!rule) continue;
      if (model !== rule.model) { models++; flag(name, 'REVIEW_MODEL_VERSION'); }
      if (prompt !== rule.prompt) { prompts++; flag(name, 'REVIEW_PROMPT_VERSION'); }
      const total = usage.get(name) ?? { tokens: 0, runs: 0 };
      total.tokens = count(total.tokens + tokens);
      total.runs++;
      usage.set(name, total);
    }
    for (const [name, total] of usage) {
      const rule = rules.get(name)!;
      const excess_tokens = Math.max(0, total.tokens - rule.limit);
      const excess_runs = rule.runLimit === null ? 0 : Math.max(0, total.runs - rule.runLimit);
      if (excess_tokens) flag(name, 'REVIEW_TOKEN_BUDGET');
      if (excess_runs) flag(name, 'REVIEW_RUN_LIMIT');
      if (excess_tokens || excess_runs) {
        breaches++;
        overages.push({ agent_id: name, excess_tokens, excess_runs });
      }
    }
  }
  const modelAlerts = Math.max(models, metric('unapproved_model_attempts'));
  const budgetAlerts = Math.max(breaches, metric('budget_breaches'));
  const severity: 'CRITICAL' | 'HIGH' | 'MATERIAL' = blocked || modelAlerts || proposals.has('A39') ?
    'CRITICAL' : prompts || stops || budgetAlerts ? 'HIGH' : 'MATERIAL';
  const summary = 'Runs inspected: ' + seen.size + '. Agents flagged: ' + proposals.size +
    '. Active stops: ' + stops + '. Model alerts: ' + modelAlerts + '. Budget alerts: ' + budgetAlerts +
    (missing.length ? '. Some counters were unavailable.' : '.');
  return { severity, summary, data: { active_kill_switches: stops, unapproved_model_attempts: modelAlerts,
    budget_breaches: budgetAlerts, overages, prompt_mismatches: prompts, unauthorized_runs: blocked, missing_counters: missing,
    inspected_runs: seen.size, duplicate_deliveries: retries, registry_verified: false, commissioning_changed: false,
    proposals: Array.from(proposals, ([agent_id, actions]) => ({ agent_id, actions: [...actions] })) } };
}
