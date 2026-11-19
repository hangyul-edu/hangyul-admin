/**
 * How the admin portal renders instants, money and durations.
 *
 * Formatting, not presentation: no component imports this to *be* a component,
 * they import it to turn an API value into the string they display. Kept out
 * of the component kit for that reason.
 */

/**
 * The clock the whole admin portal reads and writes on.
 *
 * The API sends instants (UTC), and rendering them in whatever timezone the
 * viewer's laptop happens to be set to means two admins looking at the same
 * row see different times, and neither matches the KST figures on the
 * dashboard. Pinning the portal to Seoul makes every timestamp mean one
 * thing. Mirrors the backend's reporting clock — see
 * src/modules/admin/application/reporting.py.
 */
export const ADMIN_TIME_ZONE = "Asia/Seoul";

/**
 * The locale every date in the portal is formatted in.
 *
 * The portal has no i18n layer, so this is Korean today. It exists as a
 * constant rather than a literal repeated at each call so that adding English
 * later is one edit — and so the date helpers cannot drift apart in the
 * meantime.
 */
export const ADMIN_LOCALE = "ko-KR";

/** Today's calendar date in KST, `YYYY-MM-DD` — not UTC's, which is still yesterday until 09:00. */
export function adminToday(now: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: ADMIN_TIME_ZONE }).format(now);
}

export function formatDateTime(value: string | null | undefined): string {
  if (!value) return "—";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return value;
  return d.toLocaleString(ADMIN_LOCALE, {
    timeZone: ADMIN_TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

/**
 * ISO instant → the `YYYY-MM-DDTHH:mm` a `<input type="datetime-local">` wants,
 * with the wall-clock reading taken in Seoul.
 *
 * `<input type="datetime-local">` has no timezone: it holds a wall-clock
 * reading and the surrounding code decides what that means. Since the portal
 * *displays* KST, its inputs have to read and write KST too — otherwise an
 * admin abroad types 19:00, saves, and the table renders their entry back at
 * a different time.
 */
export function toAdminInputValue(iso: string | null | undefined): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  // en-CA gives ISO-ordered date parts, so the pieces need no reshuffling.
  const [date, time] = d
    .toLocaleString("en-CA", {
      timeZone: ADMIN_TIME_ZONE,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    })
    .split(", ");
  // Some engines render midnight as "24:00"; the input control rejects it.
  return `${date}T${time.replace(/^24:/, "00:")}`;
}

/**
 * The inverse: a `datetime-local` value read as KST → an ISO instant for the API.
 *
 * Returns `null` for an empty or unparseable value so callers can pass it
 * straight through to a nullable field.
 */
export function fromAdminInputValue(value: string | null | undefined): string | null {
  if (!value) return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(value);
  if (!match) return null;
  const [, y, mo, d, h, mi] = match;
  // Seoul is a fixed +09:00 (no DST since 1988), so the offset can be written
  // into the string and Date parses an unambiguous instant. A named zone would
  // need a lookup here to know which offset applied on that date.
  const iso = `${y}-${mo}-${d}T${h}:${mi}:00+09:00`;
  const parsed = new Date(iso);
  return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
}

/**
 * An instant split into the two lines a timestamp is shown on.
 *
 * The audit screens read a column of times looking for *when*, so the seconds
 * matter and the date should not push the time off the edge. Returning the
 * parts rather than a joined string lets the caller put each on its own line
 * and keep both unbreakable, which a single string with a separator cannot do.
 *
 * Same locale and same clock as `formatDateTime` — this changes the shape of
 * the display, not what instant it names. Returns `null` for a missing or
 * unparseable value so the caller decides what to show instead.
 *
 * Both lines are built from Intl option sets rather than a written-out pattern,
 * so `locale` is all that has to change for the portal to read in English.
 */
export function formatDateTimeParts(
  value: string | null | undefined,
  locale: string = ADMIN_LOCALE,
): { date: string; time: string } | null {
  if (!value) return null;
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return null;
  return {
    date: d.toLocaleDateString(locale, {
      timeZone: ADMIN_TIME_ZONE,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }),
    time: d.toLocaleTimeString(locale, {
      timeZone: ADMIN_TIME_ZONE,
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    }),
  };
}

/** Currencies whose smallest unit IS the unit — no cents to divide out. */
const ZERO_DECIMAL = new Set(["KRW", "JPY"]);

/**
 * Minor units → the number a person reads, without a symbol.
 *
 * For chart axes, where the currency is named once on the axis rather than
 * repeated on every tick. Same rule as `formatMoney` so the two cannot
 * disagree about whether a currency has cents.
 */
export function toMajorUnits(cents: number, currency: string): number {
  return ZERO_DECIMAL.has(currency.toUpperCase()) ? cents : cents / 100;
}

/**
 * What an admin typed for an amount → minor units, or null when it is not a
 * valid amount in that currency: whole won for KRW, dollars with up to two
 * decimals for USD. Thousands separators are allowed. The cents are read as
 * digits rather than multiplied, so `12.99` is exactly 1299.
 *
 * Shared by every money input (plan prices, refunds) so they cannot disagree
 * about the shape of an amount; a caller adds its own range rule on top.
 */
export function parseMoneyInput(raw: string, currency: string): number | null {
  const text = raw.trim().replace(/,/g, "");
  let minor: number;
  if (isZeroDecimal(currency)) {
    if (!/^\d+$/.test(text)) return null;
    minor = Number(text);
  } else {
    if (!/^\d+(\.\d{1,2})?$/.test(text)) return null;
    const [whole, frac = ""] = text.split(".");
    minor = Number(whole) * 100 + Number(frac.padEnd(2, "0"));
  }
  return Number.isSafeInteger(minor) ? minor : null;
}

/** The inverse: minor units → what the admin types (`"12.99"`, `"9900"`); null → empty. */
export function moneyInputValue(cents: number | null, currency: string): string {
  if (cents === null) return "";
  return isZeroDecimal(currency) ? String(cents) : (cents / 100).toFixed(2);
}

/** Symbols that name their currency unambiguously: USD is always "US$". */
const UNAMBIGUOUS_SYMBOL: Record<string, string> = { KRW: "₩", USD: "US$" };

/**
 * Minor units → a currency string, formatted the way the money is priced.
 *
 * Plans are priced in KRW and USD (a price per currency in each plan); an
 * invoice is in its subscription's currency and a payment in its invoice's,
 * so the currency always comes from the row. Nothing is converted — the
 * number is already in the currency it says it is.
 *
 * With both currencies on one screen a bare `$` would be ambiguous, so USD
 * always reads `US$12.99` and KRW `₩12,900`. Any other code is labelled as
 * what it is rather than relabelled — including the zero-decimal currencies,
 * where treating the stored integer as cents would divide the amount by a
 * hundred.
 */
export function formatMoney(cents: number, currency: string): string {
  const code = currency.toUpperCase();
  const zeroDecimal = ZERO_DECIMAL.has(code);
  const amount = zeroDecimal ? cents : cents / 100;
  const symbol = UNAMBIGUOUS_SYMBOL[code];
  if (symbol) {
    const number = new Intl.NumberFormat("en-US", {
      minimumFractionDigits: zeroDecimal ? 0 : 2,
      maximumFractionDigits: zeroDecimal ? 0 : 2,
    }).format(Math.abs(amount));
    return `${amount < 0 ? "-" : ""}${symbol}${number}`;
  }
  try {
    return new Intl.NumberFormat("en-US", {
      style: "currency",
      currency: code,
      minimumFractionDigits: zeroDecimal ? 0 : 2,
      maximumFractionDigits: zeroDecimal ? 0 : 2,
    }).format(amount);
  } catch {
    return `${amount.toLocaleString("en-US")} ${code}`;
  }
}

/**
 * `"2026-09-10"` → `"09/10 (목)"`.
 *
 * A bare `09/10` on a chart axis says nothing about the shape of the week, and
 * traffic on this dashboard is weekly: a dip that turns out to be every Sunday
 * is not the same story as a dip on the 13th. The weekday makes that legible
 * without a second axis.
 *
 * The date arrives as a KST calendar date with no time in it, so it is read at
 * Seoul's fixed +09:00 rather than at the viewer's midnight — otherwise a
 * browser west of UTC would name the previous day.
 */
export function chartDayLabel(date: string): string {
  const weekday = weekdayShort(date);
  if (!weekday) return date;
  const [, month, day] = date.split("-");
  return `${month}/${day} (${weekday})`;
}

/**
 * The one-character Korean weekday for a KST calendar date — `"목"`.
 *
 * Empty for a date that cannot be read, so a caller can fall back to the plain
 * date rather than printing `(Invalid Date)`.
 */
export function weekdayShort(date: string): string {
  const parsed = new Date(`${date}T00:00:00+09:00`);
  if (Number.isNaN(parsed.getTime())) return "";
  return parsed.toLocaleDateString(ADMIN_LOCALE, {
    timeZone: ADMIN_TIME_ZONE,
    weekday: "short",
  });
}

/** Currencies whose smallest unit IS the unit — for a chart axis to know. */
export function isZeroDecimal(currency: string): boolean {
  return ZERO_DECIMAL.has(currency.toUpperCase());
}

/**
 * Just the symbol — `$`, `₩` — for a chart axis.
 *
 * An axis names its currency once per tick and has no room for `US$12.99`, so
 * it takes the symbol from the same `en-US` formatting `formatMoney` uses and
 * puts it in front of a plain number. An unknown code has no symbol to show,
 * and returning the code would collide with the digits; the empty string keeps
 * the axis readable and the tooltip still spells the amount out in full.
 */
export function currencySymbol(currency: string): string {
  const code = currency.toUpperCase();
  try {
    const parts = new Intl.NumberFormat("en-US", {
      style: "currency",
      currency: code,
      minimumFractionDigits: 0,
      maximumFractionDigits: 0,
    }).formatToParts(0);
    const symbol = parts.find((p) => p.type === "currency")?.value ?? "";
    return symbol === code ? "" : symbol;
  } catch {
    return "";
  }
}

export function formatDuration(seconds: number): string {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  if (h) return `${h}시간 ${m}분`;
  if (m) return `${m}분 ${s}초`;
  return `${s}초`;
}

/** `"2026-09"` → `"2026년 9월"`. The month string comes from the server. */
export function monthLabel(month: string): string {
  const [year, m] = month.split("-");
  return `${year}년 ${Number(m)}월`;
}
