/**
 * Length limits on free text, counted the way the API counts them.
 *
 * The API caps a text field with pydantic's `max_length`, which is Python's
 * `len(str)`: Unicode code points of the value it receives. The admin used the
 * HTML `maxLength` attribute, which counts UTF-16 units, so an emoji or any
 * other astral character counted twice, and which silently cut a paste to fit:
 * paste 600 characters into a 500 field and the last 100 were gone without a
 * word. Fields therefore carry no `maxLength`. They keep whatever is typed or
 * pasted, show a live count against the limit (`Input` / `Textarea` `limit`),
 * and the form blocks saving while any of them is over (`overLimit`), so the
 * admin can see what is too long and trim it themselves.
 *
 * What is counted is the value as the request body carries it. Most bodies
 * `.trim()` a field before sending it; such a field is counted trimmed
 * (`overLimit(value, limit, { trimmed: true })`, the field's `limitTrimmed`),
 * or whitespace the admin cannot see would block a save the API accepts.
 *
 * Nicknames are measured differently (NFC and trimmed) and keep their own rule
 * in lib/nickname.
 */

/** Code points in `value`, as Python's `len` counts them. */
export function textLength(value: string | null | undefined): number {
  if (!value) return 0;
  let n = 0;
  // A string iterator walks code points: a surrogate pair is one step.
  for (const _ of value) n++; // eslint-disable-line @typescript-eslint/no-unused-vars
  return n;
}

/** How a field reaches the API: trimmed, or as typed. */
export interface LimitCount {
  /** The body sends the field `.trim()`med: count that, as the API will. */
  trimmed?: boolean;
}

/** `value` as the API will measure it. */
export function sentText(value: string | null | undefined, { trimmed = false }: LimitCount = {}): string {
  return (trimmed ? value?.trim() : value) ?? "";
}

/** Whether `value`, as sent, is longer than `limit` code points. */
export function overLimit(value: string | null | undefined, limit: number, count: LimitCount = {}): boolean {
  return textLength(sentText(value, count)) > limit;
}

/** Whether any `[value, limit, count?]` is over its limit: the save guard. */
export function anyOverLimit(
  fields: ReadonlyArray<readonly [string | null | undefined, number, LimitCount?]>,
): boolean {
  return fields.some(([value, limit, count]) => overLimit(value, limit, count));
}

/** The message shown under a field that is over its limit. */
export function overLimitMessage(length: number, limit: number): string {
  return `${limit.toLocaleString("ko-KR")}자 이하로 줄여 주세요. 지금 ${length.toLocaleString("ko-KR")}자로 ${(length - limit).toLocaleString("ko-KR")}자 넘었어요.`;
}
