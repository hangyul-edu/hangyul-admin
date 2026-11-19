// A sentence's blanks in the portal's forms: whether they fit the text, and
// placing them again. They are offsets into the Korean text, kept beside it,
// that the forms otherwise do not show. The panel is in BlankRepair.tsx.

export type Blank = Record<string, unknown>;

/** Text as the server counts blanks: code points of its NFC form (not UTF-16 units). */
const codePoints = (text: string) => Array.from(text.normalize("NFC"));

/**
 * A sentence has no blank (it is read aloud) or exactly one (a fill-in-the-blank):
 * the server refuses a second (`blank_count`). TOPIK ㄱ/ㄴ questions are quizzes
 * and keep their two blanks; this is about sentences only.
 */
export const MAX_SENTENCE_BLANKS = 1;

/** More blanks than a sentence may have: a row stored before the rule. */
export const tooManyBlanks = (blanks: Blank[] | null | undefined) => (blanks?.length ?? 0) > MAX_SENTENCE_BLANKS;

/** What the blanks panel says about a sentence stored with more than one blank. */
export const tooManyBlanksMessage = (count: number) =>
  `이 문장에는 빈칸이 ${count}개 있어요. 빈칸은 문장마다 하나만 둘 수 있어요. 남길 빈칸을 골라 적용하거나 빈칸을 지우세요.`;

/**
 * Same rule as the server: one blank at most, and its span reads its answer
 * (`blank_covers`; the overlap check is kept for the list as a whole).
 */
export function blanksFitText(korean: string, blanks: Blank[]): boolean {
  if (tooManyBlanks(blanks)) return false;
  const text = codePoints(korean);
  const spans: [number, number][] = [];
  for (const { start, length, answer } of blanks) {
    if (typeof start !== "number" || typeof length !== "number" || typeof answer !== "string") return false;
    if (!answer || start < 0 || length <= 0 || start + length > text.length) return false;
    if (text.slice(start, start + length).join("") !== answer.normalize("NFC")) return false;
    spans.push([start, start + length]);
  }
  spans.sort((a, b) => a[0] - b[0]);
  return spans.every(([start], i) => i === 0 || start >= spans[i - 1][1]);
}

/** Where `answer` occurs in `korean`, in code points. */
export function occurrences(korean: string, answer: string): number[] {
  const text = codePoints(korean);
  const key = codePoints(answer);
  if (key.length === 0) return [];
  const found: number[] = [];
  for (let at = 0; at + key.length <= text.length; at++) {
    if (key.every((char, i) => text[at + i] === char)) found.push(at);
  }
  return found;
}

/** The sentence with `blanks` (which must fit it) masked, as the server masks it. */
export function maskedText(korean: string, blanks: Blank[]): string {
  const text = codePoints(korean);
  const spans = blanks.map((b) => [b.start as number, b.length as number]).sort((a, b) => a[0] - b[0]);
  let out = "";
  let at = 0;
  for (const [start, length] of spans) {
    out += `${text.slice(at, start).join("")}___`;
    at = start + length;
  }
  return out + text.slice(at).join("");
}

export interface BlankPlacement {
  answer: string;
  /** Which occurrence of the answer in the sentence, from 0. */
  occurrence: number;
}

/** The occurrence a blank sits on now, when it lines up with `korean`; the first otherwise. */
export function startingPlacement(blank: Blank, korean: string): BlankPlacement {
  const answer = typeof blank.answer === "string" ? blank.answer : "";
  const at = occurrences(korean, answer).indexOf(blank.start as number);
  return { answer, occurrence: Math.max(at, 0) };
}

const stringVariants = (blank: Blank) =>
  Array.isArray(blank.variants) ? blank.variants.filter((v): v is string => typeof v === "string") : [];

/** Stored variants a repair has to leave out: the server takes only a list of strings. */
export function unusableVariants(blanks: Blank[]): number {
  return blanks.reduce((n, blank) => {
    if (blank.variants === undefined) return n;
    return n + (Array.isArray(blank.variants) ? blank.variants.length - stringVariants(blank).length : 1);
  }, 0);
}

const usableIndex = (index: unknown) => typeof index === "number" && Number.isInteger(index) && index >= 0;

/**
 * `blanks` moved to `placements` on `korean` (a miss has start -1), in the
 * shape the server takes: string variants only, and distinct indexes. Stored
 * indexes are kept unless one is unusable or repeated; then all are numbered
 * by position, as the server numbers blanks sent without one.
 */
export function placedBlanks(korean: string, blanks: Blank[], placements: BlankPlacement[]): Blank[] {
  const indexes = blanks.map((blank) => blank.index);
  const keepIndexes = indexes.every(usableIndex) && new Set(indexes).size === indexes.length;
  return blanks.map((blank, i) => {
    const answer = placements[i].answer.trim();
    const start = occurrences(korean, answer)[placements[i].occurrence] ?? -1;
    return {
      ...blank,
      index: keepIndexes ? blank.index : i,
      start,
      length: codePoints(answer).length,
      answer,
      variants: stringVariants(blank),
    };
  });
}
