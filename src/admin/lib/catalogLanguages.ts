import type { CatalogTranslation } from "../api";
import { overLimit } from "./textLimit";

/** The app languages a catalogue item is written in; English is the base. */
export const CATALOG_LANGUAGES = [
  { locale: "en", label: "영어", required: true },
  { locale: "ko", label: "한국어", required: false },
] as const;

export type CatalogLocale = (typeof CATALOG_LANGUAGES)[number]["locale"];

export type LanguageText = { title: string; description: string };

export type LanguageDraft = Record<CatalogLocale, LanguageText>;

/** A form draft from an item's English text and its translations. */
export function languageDraft(
  item?: {
    title: string;
    description?: string | null;
    translations?: CatalogTranslation[];
  } | null,
): LanguageDraft {
  const ko = item?.translations?.find((t) => t.locale === "ko");
  return {
    en: { title: item?.title ?? "", description: item?.description ?? "" },
    ko: { title: ko?.title ?? "", description: ko?.description ?? "" },
  };
}

/** The non-English entries to send; a language with nothing written is left out. */
export function translationsOf(draft: LanguageDraft): CatalogTranslation[] {
  const ko = { title: draft.ko.title.trim(), description: draft.ko.description.trim() };
  return ko.title || ko.description ? [{ locale: "ko", ...ko }] : [];
}

/** The Korean title, for a second line under the English one in lists. */
export function koreanTitle(item: { translations?: CatalogTranslation[] }): string | null {
  return item.translations?.find((t) => t.locale === "ko" && t.title.trim())?.title ?? null;
}

/** The API's limit on a description, every entity and language (AdminTranslation and every Admin*Create / Admin*Update). */
export const DESCRIPTION_MAX_LENGTH = 2000;

/**
 * Whether a field reaches the API trimmed, so its length is counted trimmed:
 * every title (the bodies send `en.title.trim()`, and `translationsOf` trims)
 * and every translation; the English description is sent as typed.
 */
export function sentTrimmed(locale: CatalogLocale, field: keyof LanguageText): boolean {
  return field === "title" || locale !== "en";
}

/** Whether one language's text is over the API's limits, counted as it is sent. */
export function textTooLong(text: LanguageText, titleLimit: number, locale: CatalogLocale): boolean {
  return (
    overLimit(text.title, titleLimit, { trimmed: sentTrimmed(locale, "title") }) ||
    overLimit(text.description, DESCRIPTION_MAX_LENGTH, { trimmed: sentTrimmed(locale, "description") })
  );
}

/**
 * Whether any language is over the API's limits: the form's save guard. The
 * tab of a language that is over says so, since its fields may be hidden.
 */
export function languageTooLong(value: LanguageDraft, titleLimit: number): boolean {
  return CATALOG_LANGUAGES.some((l) => textTooLong(value[l.locale], titleLimit, l.locale));
}
