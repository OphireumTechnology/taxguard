export const practiceRoles = ['admin', 'super_admin', 'compliance', 'practice_manager', 'senior_reviewer'] as const;

export function practiceReport(p: Readonly<Record<string, unknown>>) {
  const counts = p.cases_by_stage;
  const valid = (n: unknown): n is number => typeof n === 'number' && Number.isSafeInteger(n) && n >= 0;
  const label = (s: unknown): s is string => typeof s === 'string' && /^[a-z0-9][a-z0-9 _-]{0,47}$/i.test(s);
  if (!counts || typeof counts !== 'object' || Array.isArray(counts)) return null;
  const stages = Object.entries(counts).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0);
  if (!stages.length || stages.length > 64) return null;
  let totalCases = 0, maxCount = 0;
  let bottleneckStage: string | null = null;
  const seen = new Set<string>();
  for (const [stage, n] of stages) {
    const key = stage.trim().toLowerCase();
    if (!label(stage) || seen.has(key) || !valid(n) || !valid(totalCases + n)) return null;
    seen.add(key);
    totalCases += n;
    if (n > maxCount) { maxCount = n; bottleneckStage = stage; }
  }
  // Group rows describe one monthly snapshot, partitioning the same cases by team.
  const rows = p.group_metrics;
  const groups: { group: string; cases: number; overdue: number; pending_reviews: number }[] = [];
  const period = p.period;
  if (rows !== undefined || period !== undefined) {
    if (typeof period !== 'string' || !/^\d{4}-(0[1-9]|1[0-2])$/.test(period) ||
        !Array.isArray(rows) || !rows.length || rows.length > 100) return null;
    seen.clear();
    let remaining = totalCases;
    for (const row of rows) {
      const { group, cases, overdue, pending_reviews } = row ?? {};
      if (!label(group) || seen.has(group.trim().toLowerCase()) || !valid(cases) || cases > remaining ||
          !valid(overdue) || overdue > cases || !valid(pending_reviews) || pending_reviews > cases) return null;
      remaining -= cases;
      seen.add(group.trim().toLowerCase());
      groups.push({ group, cases, overdue, pending_reviews });
    }
    if (remaining) return null;
    groups.sort((a,b) => b.overdue - a.overdue || b.pending_reviews - a.pending_reviews || b.cases - a.cases);
  }
  const priority = groups[0];
  const high = maxCount >= 20 || !!priority?.overdue;
  const action = priority && (priority.overdue || priority.pending_reviews)
    ? `Review staffing for ${priority.group} in ${period}: ${priority.overdue} overdue, ${priority.pending_reviews} pending review.`
    : high ? 'Review staffing at the busiest stage.' : 'Continue monitoring workload.';
  return { totalCases, maxCount, bottleneckStage, high, action, groups, period: typeof period === 'string' ? period : null,
    summary: `${totalCases} reported cases. Busiest stage: ${bottleneckStage ?? 'none'} (${maxCount}). ${action}` };
}
