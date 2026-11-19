import { useState } from "react";
import { CATALOG_LANGUAGES, DESCRIPTION_MAX_LENGTH, sentTrimmed, textTooLong } from "../lib/catalogLanguages";
import type { CatalogLocale, LanguageDraft, LanguageText } from "../lib/catalogLanguages";
import { Badge, Input, Textarea } from "./kit";

/**
 * Title and description in every app language, for courses, series and
 * lessons.
 *
 * English is the base and required: it is the item's own `title` /
 * `description`. Each other language (today Korean) is optional, and anything
 * left empty is shown to members in English (per field). One tab per
 * language; a ✓ marks the languages that have something written.
 */

const HANGUL = /[가-힣ㄱ-ㅎㅏ-ㅣ]/;

/**
 * Whether a base title is a Korean stand-in rather than English. Rows that
 * never had English kept their Korean text in the English title when English
 * became the base language; they still need an English title.
 */
function isStandInTitle(title: string | null | undefined): boolean {
  return !!title && HANGUL.test(title);
}

/** "영어 제목 필요" next to a title that is still a Korean stand-in. */
export function StandInBadge({ title }: { title: string | null | undefined }) {
  if (!isStandInTitle(title)) return null;
  return <Badge tone="warning">영어 제목 필요</Badge>;
}

/** Whether a language has anything written (the tab's ✓). */
function filled(text: LanguageText): boolean {
  return text.title.trim() !== "" || text.description.trim() !== "";
}

export function LanguageFields({
  value,
  onChange,
  titleLimit,
  noun,
  descriptionRows = 3,
}: {
  value: LanguageDraft;
  onChange: (next: LanguageDraft) => void;
  /** The API's title limit for this entity, in code points. */
  titleLimit: number;
  /** What is being named — "코스", "시리즈", "강의" — for labels. */
  noun: string;
  descriptionRows?: number;
}) {
  const [active, setActive] = useState<CatalogLocale>("en");
  const language = CATALOG_LANGUAGES.find((l) => l.locale === active)!;
  const text = value[active];
  const set = (patch: Partial<LanguageText>) => onChange({ ...value, [active]: { ...text, ...patch } });
  const titleId = `hgadm-lang-title-${active}`;
  const descriptionId = `hgadm-lang-desc-${active}`;
  const standIn = active === "en" && isStandInTitle(value.en.title);

  return (
    <div className="hgadm-lang">
      <div className="hgadm-lang__tabs" role="tablist" aria-label={`${noun} 언어`}>
        {CATALOG_LANGUAGES.map((l) => (
          <button
            key={l.locale}
            type="button"
            role="tab"
            id={`hgadm-lang-tab-${l.locale}`}
            aria-selected={active === l.locale}
            aria-controls="hgadm-lang-panel"
            className={`hgadm-lang__tab ${active === l.locale ? "is-active" : ""}`}
            onClick={() => setActive(l.locale)}
          >
            {l.label}
            {l.required && <span className="hgadm-lang__req"> (필수)</span>}
            {textTooLong(value[l.locale], titleLimit, l.locale) && (
              <span className="hgadm-lang__over"> 글자 수 초과</span>
            )}
            {filled(value[l.locale]) ? (
              <span className="hgadm-lang__done" aria-label="입력됨">
                ✓
              </span>
            ) : (
              !l.required && <span className="hgadm-lang__empty">비어 있음</span>
            )}
          </button>
        ))}
      </div>

      <div
        className="hgadm-lang__panel"
        role="tabpanel"
        id="hgadm-lang-panel"
        aria-labelledby={`hgadm-lang-tab-${active}`}
      >
        <div className="hgadm-field">
          <label className="hgadm-field__label" htmlFor={titleId}>
            {noun} 제목 · {language.label}
            {language.required && <span className="req">*</span>}
          </label>
          <Input
            id={titleId}
            value={text.title}
            limit={titleLimit}
            limitTrimmed={sentTrimmed(language.locale, "title")}
            aria-invalid={standIn || undefined}
            onChange={(e) => set({ title: e.target.value })}
            placeholder={language.required ? undefined : value.en.title || undefined}
          />
          {standIn && (
            <span className="hgadm-field__hint hgadm-lang__standin" role="note">
              영어 제목을 입력해 주세요 — 지금은 한국어가 임시로 들어가 있어요.
            </span>
          )}
        </div>
        <div className="hgadm-field">
          <label className="hgadm-field__label" htmlFor={descriptionId}>
            설명 · {language.label}
          </label>
          <Textarea
            id={descriptionId}
            rows={descriptionRows}
            limit={DESCRIPTION_MAX_LENGTH}
            limitTrimmed={sentTrimmed(language.locale, "description")}
            value={text.description}
            onChange={(e) => set({ description: e.target.value })}
            placeholder={language.required ? undefined : value.en.description || undefined}
          />
        </div>
        <p className="hgadm-lang__note">
          {language.required
            ? "영어 제목은 꼭 입력해 주세요. 다른 언어로 쓰지 않은 칸은 앱에서 영어로 보여요."
            : `앱 언어가 ${language.label}인 회원에게 보여요. 비워 두면 그 칸은 영어로 보여요.`}
        </p>
      </div>
    </div>
  );
}
