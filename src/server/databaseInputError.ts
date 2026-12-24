/**
 * True when the database refused a call because of the values in it, not because it is unavailable: a value of the
 * wrong form (SQLSTATE class 22), or a required value that is missing. A missing value is not sent at all, so the
 * database then finds no function with the remaining arguments. Without a missing value the same answer means that
 * the function is not installed, and stays an outage.
 */
export function isDatabaseInputError(error: { code?: unknown } | null | undefined, args: Record<string, unknown>): boolean {
  const code = typeof error?.code === 'string' ? error.code : '';
  if (/^22[0-9A-Z]{3}$/.test(code)) return true;
  return (code === 'PGRST202' || code === '42883') && Object.values(args).some(value => value === undefined);
}
