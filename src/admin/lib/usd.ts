/**
 * Exact USD amounts from the API's AI cost ledger, and the one place they are rounded.
 *
 * The API sends AI costs as decimal strings with nine places (`"0.002610000"`,
 * nanodollars), summed unrounded — a single model call costs a fraction of a
 * cent. They are parsed into integer nanodollars (`bigint`), never into a
 * JavaScript number, so adding or subtracting them is exact.
 *
 * Display rule (`formatUsd`), ROUND_HALF_UP (half away from zero):
 * - to whole cents — `US$1,234.57`;
 * - an amount under half a cent, which would read `US$0.00`, to four decimal
 *   places instead — `US$0.0026` — so a real cost never reads as free;
 * - below half of US$0.0001: `<US$0.0001`. Exactly zero is `US$0.00`.
 *
 * Cost *limits* are whole cents (`per_user_daily_cents`); those use
 * `formatMoney` from `./format`.
 */

const PLACES = 9;
const NANOS_PER_USD = 10n ** BigInt(PLACES);
const USD_TEXT = /^(-)?(\d+)(?:\.(\d{1,9}))?$/;

/** An exact USD string from the API as integer nanodollars. */
export function parseUsd(text: string): bigint {
  const match = USD_TEXT.exec(text.trim());
  if (!match) throw new Error(`not a USD amount: ${JSON.stringify(text)}`);
  const [, sign, whole, fraction = ""] = match;
  const nanos = BigInt(whole) * NANOS_PER_USD + BigInt(fraction.padEnd(PLACES, "0"));
  return sign ? -nanos : nanos;
}

/** `a - b`, exact. */
export function subtractUsd(a: string, b: string): bigint {
  return parseUsd(a) - parseUsd(b);
}

/** Integer division rounding half away from zero (ROUND_HALF_UP). */
function roundHalfUp(nanos: bigint, unit: bigint): bigint {
  const magnitude = nanos < 0n ? -nanos : nanos;
  const rounded = (magnitude + unit / 2n) / unit;
  return nanos < 0n ? -rounded : rounded;
}

function render(units: bigint, places: number): string {
  const negative = units < 0n;
  const digits = (negative ? -units : units).toString().padStart(places + 1, "0");
  const whole = BigInt(digits.slice(0, digits.length - places)).toLocaleString("en-US");
  return `${negative ? "-" : ""}US$${whole}.${digits.slice(digits.length - places)}`;
}

/** An exact amount (API string or nanodollars) for display; see the rule above. */
export function formatUsd(amount: string | bigint): string {
  const nanos = typeof amount === "bigint" ? amount : parseUsd(amount);
  const cents = roundHalfUp(nanos, NANOS_PER_USD / 100n);
  if (cents !== 0n || nanos === 0n) return render(cents, 2);
  const tenThousandths = roundHalfUp(nanos, NANOS_PER_USD / 10_000n);
  if (tenThousandths !== 0n) return render(tenThousandths, 4);
  return nanos > 0n ? "<US$0.0001" : "-<US$0.0001";
}
