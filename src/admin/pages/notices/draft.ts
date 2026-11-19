import type { AdminNotice, NoticeTranslation } from "../../api";
import { textLength } from "../../lib/textLimit";

/** The editor's working copy: Korean and English, pinning and publishing. */
export interface NoticeDraft {
  ko_title: string;
  ko_body: string;
  en_title: string;
  en_body: string;
  pinned: boolean;
  published: boolean;
}

export function emptyNoticeDraft(): NoticeDraft {
  return { ko_title: "", ko_body: "", en_title: "", en_body: "", pinned: false, published: false };
}

function pick(notice: AdminNotice, locale: string): NoticeTranslation | undefined {
  return notice.translations.find((t) => t.locale === locale);
}

/** The notice's title as the list names it: Korean first, else any. */
export function noticeTitle(notice: AdminNotice): string | undefined {
  return (pick(notice, "ko") ?? notice.translations[0])?.title;
}

export function draftFromNotice(n: AdminNotice): NoticeDraft {
  const ko = pick(n, "ko");
  const en = pick(n, "en");
  return {
    ko_title: ko?.title ?? "",
    ko_body: ko?.body ?? "",
    en_title: en?.title ?? "",
    en_body: en?.body ?? "",
    pinned: n.pinned,
    published: n.published,
  };
}

/** The editor's languages, as its field labels name them. */
export const NOTICE_LANGUAGE_LABEL: Record<string, string> = { ko: "한국어", en: "영어" };

/** The API's minimum for a title and for a body, in code points (lib/textLimit). */
const MIN_LENGTH = 2;

function languages(d: NoticeDraft): { locale: string; title: string; body: string }[] {
  return [
    { locale: "ko", title: d.ko_title.trim(), body: d.ko_body.trim() },
    { locale: "en", title: d.en_title.trim(), body: d.en_body.trim() },
  ];
}

/**
 * Each language's state: `complete` (both fields pass the API's minimum),
 * `cleared` (both empty — not authored, or deliberately removed) or `partial`
 * (anything else).
 *
 * `partial` is an error, not "not authored". Saving used to drop it and then
 * delete the live translation it stood for, so clearing the English title to
 * retype it and saving a Korean fix took the English notice out of the app.
 */
export type LanguageState = "complete" | "cleared" | "partial";

export function languageStates(d: NoticeDraft): Record<string, LanguageState> {
  return Object.fromEntries(
    languages(d).map(({ locale, title, body }) => [
      locale,
      textLength(title) >= MIN_LENGTH && textLength(body) >= MIN_LENGTH
        ? "complete"
        : !title && !body
          ? "cleared"
          : "partial",
    ]),
  );
}

/** What a too-short field of a half-filled language says, or null. */
export function fieldError(d: NoticeDraft, locale: string, value: string): string | null {
  if (languageStates(d)[locale] !== "partial" || textLength(value.trim()) >= MIN_LENGTH) return null;
  return "2자 이상 입력해 주세요. 이 언어를 지우려면 제목과 본문을 모두 비워 주세요.";
}

/** The languages the draft authors, trimmed: only `complete` ones. */
export function draftTranslations(d: NoticeDraft): NoticeTranslation[] {
  const states = languageStates(d);
  return languages(d)
    .filter(({ locale }) => states[locale] === "complete")
    .map(({ locale, title, body }) => ({ locale, title, body }));
}

/** Locales whose both fields the admin emptied — the only ones a save may delete. */
export function clearedLocales(d: NoticeDraft): string[] {
  const states = languageStates(d);
  return Object.keys(states).filter((locale) => states[locale] === "cleared");
}
