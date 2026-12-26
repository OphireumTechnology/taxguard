/** Whole cents of an amount that has at most two decimals. */
export const toWholeCents = (dollars: number): number => Math.round(dollars * 100);

/**
 * `cents` times `numerator / denominator`, in whole cents. Exactly half a cent goes up. Multiplying dollars by a
 * decimal rate first loses exactly these halves: 80,026.41 instead of 80,026.42 for half of 160,052.83.
 */
export function shareOfCents(cents: number | bigint, numerator: number, denominator: number): number {
  const product = 2n * BigInt(cents) * BigInt(numerator) + BigInt(denominator), divisor = 2n * BigInt(denominator);
  const quotient = product / divisor;
  return Number(product < 0n && product % divisor !== 0n ? quotient - 1n : quotient);
}

/** The same for a dollar amount: a share such as 5.5 % is `shareOfDollars(amount, 55, 1000)`. */
export const shareOfDollars = (dollars: number, numerator: number, denominator: number): number =>
  shareOfCents(toWholeCents(dollars), numerator, denominator) / 100;
