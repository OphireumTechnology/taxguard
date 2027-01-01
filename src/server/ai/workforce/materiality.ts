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
  const breakdown = input.open_exceptions_by_severity;
  let high = 0;
  let critical = 0;
  if (breakdown !== undefined) {
    if (!breakdown || typeof breakdown !== 'object' || Array.isArray(breakdown))
      throw new TypeError('INVALID_EXCEPTION_BREAKDOWN');
    let total = 0;
    for (const [severity, value] of Object.entries(breakdown)) {
      if (!['LOW', 'INFO', 'WARNING', 'MEDIUM', 'MATERIAL', 'HIGH', 'CRITICAL'].includes(severity) ||
          typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0 || !Number.isSafeInteger(total + value))
        throw new TypeError('INVALID_EXCEPTION_BREAKDOWN');
      total += value;
      if (severity === 'HIGH') high = value;
      if (severity === 'CRITICAL') critical = value;
    }
    if (input.open_exceptions !== undefined && total !== count)
      throw new TypeError('EXCEPTION_COUNT_MISMATCH');
  }
  const { has_foreign_reporting: flag, foreign_reporting: legacy } = input;
  if ((flag !== undefined && typeof flag !== 'boolean') || (legacy !== undefined && typeof legacy !== 'boolean') ||
      (flag !== undefined && legacy !== undefined && flag !== legacy)) throw new TypeError('INVALID_RISK_FLAG');
  const foreign = flag ?? legacy;
  if (foreign === undefined) missing.push('has_foreign_reporting');
  if (missing.length) return { complete: false as const, missing };

  const points = { income: gross >= 50_000_000 ? 25 : 0, dispute: disputed >= 500_000 ? 35 : 0,
    exceptions: Math.min(3, count) * 10, foreign: foreign ? 25 : 0 };
  const absolute = Math.min(100, points.income + points.dispute + points.exceptions + points.foreign);
  const absoluteTier: 'CRITICAL' | 'HIGH' | 'MATERIAL' = critical || absolute >= 60 ? 'CRITICAL' : high || absolute >= 30 ? 'HIGH' : 'MATERIAL';
  // Round positive ratios to the nearest basis point without losing precision at the cutoffs.
  const denominator = BigInt(gross);
  const rounded = gross ? (BigInt(disputed) * BigInt(10000) + denominator / BigInt(2)) / denominator : null;
  const bps = rounded !== null && rounded <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(rounded) : null;
  const relativePoints = { ratio: rounded === null ? null : rounded >= 500 ? 45 : rounded >= 100 ? 25 : 5,
    exceptions: Math.min(7, count) * 15, foreign: foreign ? 30 : 0 };
  const relative = relativePoints.ratio === null ? null :
    Math.min(100, relativePoints.ratio + relativePoints.exceptions + relativePoints.foreign);
  const relativeTier: 'CRITICAL' | 'HIGH' | 'MATERIAL' | 'LOW' | null = relative === null ? null : critical || relative >= 70 ? 'CRITICAL' : high || relative >= 40 ? 'HIGH' : relative >= 20 ? 'MATERIAL' : 'LOW';
  return { complete: true as const, absolute, absoluteTier, relative, relativeTier, bps, count,
    rationale: { exception_breakdown_supplied: breakdown !== undefined,
      exception_tier_floor: critical ? 'CRITICAL' : high ? 'HIGH' : null,
      absolute_points: points, relative_points: relativePoints, absolute_score: absolute,
      relative_score: relative, absolute_tier: absoluteTier, relative_tier: relativeTier,
      ratio_status: !gross ? 'ZERO_DENOMINATOR' : bps === null ? 'OUT_OF_RANGE' : 'AVAILABLE',
      requires_reconciliation: bps === null || absoluteTier !== relativeTier } };
}

/** Neither historical screen is an owner/CPA-approved policy. Use the more cautious tier for routing. */
export function conservativeMaterialityTier(absolute: 'CRITICAL' | 'HIGH' | 'MATERIAL', relative: 'CRITICAL' | 'HIGH' | 'MATERIAL' | 'LOW' | null) {
  if (absolute === 'CRITICAL' || relative === 'CRITICAL') return 'CRITICAL' as const;
  if (absolute === 'HIGH' || relative === 'HIGH' || relative === null) return 'HIGH' as const;
  return 'MATERIAL' as const;
}

/** Bounded metadata only, not an assertion that a document proves the entered amount. */
export const MATERIALITY_SIGNALS = ['gross_income_cents', 'disputed_position_cents', 'has_foreign_reporting', 'open_exceptions_by_severity'] as const;
type MaterialitySignal = typeof MATERIALITY_SIGNALS[number];
interface RiskPin { source_id: string; document_version: number; source_hash: string }
export function parseMaterialityPins(input: unknown): Partial<Record<MaterialitySignal, RiskPin>> {
  if (input === undefined) return {};
  if (!input || typeof input !== 'object' || Array.isArray(input) || Object.getPrototypeOf(input) !== Object.prototype)
    throw new TypeError('INVALID_RISK_SIGNAL_EVIDENCE');
  const pins: Partial<Record<MaterialitySignal, RiskPin>> = {};
  for (const [key, raw] of Object.entries(input)) {
    if (!(MATERIALITY_SIGNALS as readonly string[]).includes(key) || !raw || typeof raw !== 'object' ||
        Array.isArray(raw) || Object.getPrototypeOf(raw) !== Object.prototype)
      throw new TypeError('INVALID_RISK_SIGNAL_EVIDENCE');
    const pin = raw as Record<string, unknown>;
    if (Object.keys(pin).length !== 3 || typeof pin.source_id !== 'string' || !/^[a-zA-Z0-9_.:-]{1,128}$/.test(pin.source_id) ||
        typeof pin.document_version !== 'number' || !Number.isSafeInteger(pin.document_version) || pin.document_version < 1 ||
        typeof pin.source_hash !== 'string' || !/^[a-f0-9]{64}$/.test(pin.source_hash))
      throw new TypeError('INVALID_RISK_SIGNAL_EVIDENCE');
    pins[key as MaterialitySignal] = { source_id: pin.source_id, document_version: pin.document_version, source_hash: pin.source_hash };
  }
  return pins;
}
