import type { CatalogTranslation } from "../api";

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
