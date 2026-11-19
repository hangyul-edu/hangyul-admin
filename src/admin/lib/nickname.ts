/**
 * The nickname rule, as the API applies it (src/common/domain/nickname.py).
 *
 * A nickname is measured in its canonical form, NFC and trimmed, and counted in
 * Unicode code points. `.length` and the `maxLength` attribute count UTF-16
 * units, so an emoji would count twice: `maxLength` would stop 20 emoji at 10,
 * and could not be told apart from truncating a value already saved. Inputs
 * therefore carry no `maxLength`; they show this rule's verdict instead, which
 * also leaves a Korean IME composition alone.
 *
 * Only characters that show: a control character, a format character (other
 * than the zero-width joiner and the tag characters emoji are built from), a
 * Hangul filler, or a nickname with nothing visible is refused, as the API
 * refuses it (`details.reason: nickname_characters`).
 *
 * The limit applies to a change. A nickname saved before it stays as it is, and
 * being unchanged it is never a problem.
 */
export const NICKNAME_MIN_LENGTH = 2;
export const NICKNAME_MAX_LENGTH = 20;

export type NicknameProblem = "too_short" | "too_long" | "characters";

// What Python's str.strip() removes (the characters str.isspace() accepts).
// String.prototype.trim() differs: it keeps U+001C–U+001F and U+0085 and
// strips U+FEFF, which would make the count here disagree with the API's.
const SPACE = "\\t\\n\\v\\f\\r\\x1c-\\x20\\x85\\xa0\\u1680\\u2000-\\u200a\\u2028\\u2029\\u202f\\u205f\\u3000";
const EDGE_SPACE = new RegExp(`^[${SPACE}]+|[${SPACE}]+$`, "g");
const SPACE_CHAR = new RegExp(`^[${SPACE}]$`);
// Letters by category, blank on screen.
const HANGUL_FILLER = /^[\u3164\u115f\u1160\uffa0]$/;
const CONTROL = /^\p{Cc}$/u;
const FORMAT = /^\p{Cf}$/u;
const UNSEEN = /^[\p{Cc}\p{Cf}\p{Mn}\p{Me}\p{Zs}\p{Zl}\p{Zp}\u2800]$/u;

/** The format characters that only take part in emoji (a ZWJ family, a subdivision flag). */
function emojiFormat(ch: string): boolean {
  const cp = ch.codePointAt(0) ?? 0;
  return cp === 0x200d || (cp >= 0xe0020 && cp <= 0xe007f);
}

function unusable(ch: string): boolean {
  return CONTROL.test(ch) || HANGUL_FILLER.test(ch) || (FORMAT.test(ch) && !emojiFormat(ch));
}

function visible(ch: string): boolean {
  return !(SPACE_CHAR.test(ch) || UNSEEN.test(ch) || HANGUL_FILLER.test(ch));
}

export function canonicalNickname(value: string): string {
  return value.normalize("NFC").replace(EDGE_SPACE, "");
}

export function nicknameLength(value: string): number {
  return Array.from(canonicalNickname(value)).length;
}

/** Whether `value` leaves `saved` as it is. Letter case is a change. */
export function sameNickname(value: string, saved: string): boolean {
  return canonicalNickname(value) === canonicalNickname(saved);
}

/** What stops `value` being saved over `saved`, if anything. */
export function nicknameProblem(value: string, saved?: string | null): NicknameProblem | null {
  if (saved && sameNickname(value, saved)) return null;
  const chars = Array.from(canonicalNickname(value));
  if (chars.some(unusable)) return "characters";
  if (chars.length < NICKNAME_MIN_LENGTH) return "too_short";
  if (chars.length > NICKNAME_MAX_LENGTH) return "too_long";
  return chars.some(visible) ? null : "characters";
}
