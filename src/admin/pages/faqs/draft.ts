import type { AdminFaq, FaqTranslation } from "../../api";
import { SUPPORTED_LANGUAGES } from "../../../lib/language";
import { textLength } from "../../lib/textLimit";

export const CATEGORIES = [
  ["getting_started", "시작하기"],
  ["learning_features", "학습 기능"],
  ["payments_subscriptions_refunds", "결제·구독·환불"],
  ["account_settings", "계정 설정"],
  ["errors_troubleshooting", "오류 해결"],
  ["other", "기타"],
] as const;

export const CATEGORY_LABEL: Record<string, string> = Object.fromEntries(CATEGORIES);

/**
 * Languages a FAQ can be authored in.
 *
 * Taken from the app's supported-language list rather than a FAQ-specific
 * ko/en pair, so adding a language is one entry in `SUPPORTED_LANGUAGES` (plus
 * the matching `AppLanguage` value on the backend) — no schema change, no
 * migration, and no edit here. `AUTHORING_PRIORITY` only decides the order the
 * editor shows: the languages we author first today lead, and anything new
 * appears after them automatically.
 */
const AUTHORING_PRIORITY: string[] = ["ko", "en"];

function rankIn(order: string[]) {
  return (code: string) => {
    const i = order.indexOf(code);
    return i === -1 ? order.length : i;
  };
}

export const AUTHORING_LANGUAGES = [...SUPPORTED_LANGUAGES].sort((a, b) => {
  const rank = rankIn(AUTHORING_PRIORITY);
  return rank(a.code) - rank(b.code);
});

export const LANGUAGE_LABEL: Record<string, string> = Object.fromEntries(
  SUPPORTED_LANGUAGES.map((l) => [l.code, l.nativeLabel]),
);

export interface FaqText {
  question: string;
  answer: string;
}

export interface FaqDraft {
  category: string;
  published: boolean;
  /** Keyed by locale, one entry per authoring language. A language left blank
   *  is simply not submitted, so no FAQ is forced to carry every language. */
  text: Record<string, FaqText>;
}

function emptyText(): Record<string, FaqText> {
  return Object.fromEntries(AUTHORING_LANGUAGES.map((l) => [l.code, { question: "", answer: "" }]));
}

export function emptyFaqDraft(): FaqDraft {
  return { category: "getting_started", published: true, text: emptyText() };
}

/** The API's minimum for a question and for an answer, in code points (lib/textLimit). */
const MIN_LENGTH = 2;

/**
 * A language's state: `complete` (both fields pass the API's minimum),
 * `cleared` (both empty — not authored, or deliberately removed) or `partial`
 * (anything else).
 *
 * `partial` is an error, not "not authored". Saving used to drop it and then
 * delete the live translation it stood for, so clearing an English question to
 * retype it and saving a Korean fix took the English FAQ out of the app.
 */
export type LanguageState = "complete" | "cleared" | "partial";

export function languageState(text: FaqText | undefined): LanguageState {
  const question = text?.question.trim() ?? "";
  const answer = text?.answer.trim() ?? "";
  if (textLength(question) >= MIN_LENGTH && textLength(answer) >= MIN_LENGTH) return "complete";
  return !question && !answer ? "cleared" : "partial";
}

function isComplete(text: FaqText | undefined): boolean {
  return languageState(text) === "complete";
}

/** What a too-short field of a half-filled language says, or null. */
export function fieldError(text: FaqText | undefined, value: string): string | null {
  if (languageState(text) !== "partial" || textLength(value.trim()) >= MIN_LENGTH) return null;
  return "2자 이상 입력해 주세요. 이 언어를 지우려면 질문과 답변을 모두 비워 주세요.";
}

/**
 * Every locale the draft carries: the editor's languages first, then any other
 * locale the FAQ already had.
 *
 * The trailing group matters. A FAQ may hold a translation in a language this
 * build has no fields for — added by a newer client, or by a language rolled
 * out backend-first. Those have to round-trip untouched, otherwise saving an
 * unrelated edit would quietly delete them.
 */
function draftLocales(draft: FaqDraft): string[] {
  const known: string[] = AUTHORING_LANGUAGES.map((l) => l.code);
  const extra = Object.keys(draft.text)
    .filter((code) => !known.includes(code))
    .sort();
  return [...known, ...extra];
}

export function completedLocales(draft: FaqDraft): string[] {
  return draftLocales(draft).filter((code) => isComplete(draft.text[code]));
}

/** Locales left half-filled; any one of them blocks the save. */
export function partialLocales(draft: FaqDraft): string[] {
  return draftLocales(draft).filter((code) => languageState(draft.text[code]) === "partial");
}

/** Whether the admin emptied both of this locale's fields — the only case a save may delete it. */
export function isCleared(draft: FaqDraft, locale: string): boolean {
  return languageState(draft.text[locale]) === "cleared";
}

export function draftFrom(faq: AdminFaq): FaqDraft {
  const text = emptyText();
  for (const t of faq.translations) {
    // Keep a locale the editor has no field for rather than dropping it, so
    // editing a FAQ never silently discards a translation.
    text[t.locale] = { question: t.question, answer: t.answer };
  }
  return { category: faq.category, published: faq.published, text };
}

/** The translations a draft submits: its fully filled languages, trimmed. */
export function draftTranslations(d: FaqDraft): FaqTranslation[] {
  return completedLocales(d).map((locale) => ({
    locale,
    question: d.text[locale].question.trim(),
    answer: d.text[locale].answer.trim(),
  }));
}

/** Registered translations in the editor's language order. Languages with no
 *  content are absent entirely — there is nothing to say about them. */
export function registered(faq: AdminFaq): FaqTranslation[] {
  const rank = rankIn(AUTHORING_LANGUAGES.map((l) => l.code));
  return [...faq.translations].sort((a, b) => rank(a.locale) - rank(b.locale));
}
