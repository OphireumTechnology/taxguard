/** Retain both historical screens. Neither screen grants approval. */
export function assessMateriality(input: Readonly<Record<string, unknown>>) {
  const missing: string[] = [];
  function numberField(key: string) {
    const value = input[key];
    if (value === undefined) {
      missing.push(key);
      return 0;
    }
    if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0)
      throw new TypeError('INVALID_RISK_AMOUNT');
    return value;
  }
  const gross = numberField('gross_income_cents');
  const disputed = numberField('disputed_position_cents');
  const count = numberField('open_exceptions');
  const { has_foreign_reporting: flag, foreign_reporting: legacy } = input;
  if ((flag !== undefined && typeof flag !== 'boolean') || (legacy !== undefined && typeof legacy !== 'boolean') ||
      (flag !== undefined && legacy !== undefined && flag !== legacy)) throw new TypeError('INVALID_RISK_FLAG');
  const foreign = flag ?? legacy;
  if (foreign === undefined) missing.push('has_foreign_reporting');
  if (missing.length) return { complete: false as const, missing };

  const points = { income: gross >= 50_000_000 ? 25 : 0, dispute: disputed >= 500_000 ? 35 : 0,
    exceptions: Math.min(3, count) * 10, foreign: foreign ? 25 : 0 };
  const absolute = Math.min(100, points.income + points.dispute + points.exceptions + points.foreign);
  const absoluteTier = absolute >= 60 ? 'CRITICAL' : absolute >= 30 ? 'HIGH' : 'MATERIAL';
  // Round positive ratios to the nearest basis point without losing precision at the cutoffs.
  const denominator = BigInt(gross);
  const rounded = gross ? (BigInt(disputed) * BigInt(10000) + denominator / BigInt(2)) / denominator : null;
  const bps = rounded !== null && rounded <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(rounded) : null;
  const relativePoints = { ratio: rounded === null ? null : rounded >= 500 ? 45 : rounded >= 100 ? 25 : 5,
    exceptions: Math.min(7, count) * 15, foreign: foreign ? 30 : 0 };
  const relative = relativePoints.ratio === null ? null :
    Math.min(100, relativePoints.ratio + relativePoints.exceptions + relativePoints.foreign);
  const relativeTier: 'CRITICAL' | 'HIGH' | 'MATERIAL' | 'LOW' | null = relative === null ? null : relative >= 70 ? 'CRITICAL' : relative >= 40 ? 'HIGH' : relative >= 20 ? 'MATERIAL' : 'LOW';
  return { complete: true as const, absolute, absoluteTier, relative, relativeTier, bps, count,
    rationale: { absolute_points: points, relative_points: relativePoints, absolute_score: absolute,
      relative_score: relative, absolute_tier: absoluteTier, relative_tier: relativeTier,
      ratio_status: !gross ? 'ZERO_DENOMINATOR' : bps === null ? 'OUT_OF_RANGE' : 'AVAILABLE',
      requires_reconciliation: bps === null || absoluteTier !== relativeTier } };
}
