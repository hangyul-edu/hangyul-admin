import type { AdminSentence } from "../../api";
import type { FieldDoc } from "../../components/bulkImport/files";
import { anyOverLimit } from "../../lib/textLimit";
import { blanksFitText, maskedText, type Blank } from "./blanks";

/** The API's limits, in code points (AdminSentenceCreate / AdminSentenceUpdate). */
export const SENTENCE_LIMIT = {
  korean: 500,
  display_text: 500,
  translation: 1000,
  romanization: 1000,
  topic: 80,
} as const;

/** The editor's working copy of a sentence. */
export interface SentenceDraft {
  korean: string;
  translation: string;
  romanization: string;
  topic: string;
  level: string;
  grammar_points: string;
  /** Editing a sentence with blanks: its blanks are character offsets into
   *  the Korean text, and the server refuses new text unless replacement
   *  blanks come with it, so the text is shown but not editable here until
   *  they are removed. */
  blanked?: boolean;
  /** The sentence's blanks and masked form, as read or as repaired here. */
  blanks?: Blank[];
  display_text?: string | null;
  /** Repaired or removed in this form: a save sends them. Otherwise it leaves them
   *  out, so a sentence with bad stored blanks keeps its other fields editable. */
  blanksEdited?: boolean;
  /**
   * Stored with a `display_text` but no blanks (the API takes one without
   * `___` on create and import). The member app shows such a sentence's
   * `korean` and never that text, so it can only be stale or redundant: the
   * editor says so and a save clears it. It does not lock the text.
   */
  strayDisplay?: boolean;
}

export function emptySentenceDraft(): SentenceDraft {
  return { korean: "", translation: "", romanization: "", topic: "", level: "1", grammar_points: "" };
}

export function draftFromSentence(s: AdminSentence): SentenceDraft {
  return {
    korean: s.korean,
    translation: s.translation,
    romanization: s.romanization ?? "",
    topic: s.topic ?? "",
    level: String(s.level),
    grammar_points: s.grammar_points.join(", "),
    blanked: Boolean(s.blanks_json?.length),
    blanks: s.blanks_json ?? [],
    display_text: s.display_text ?? null,
    strayDisplay: !s.blanks_json?.length && Boolean(s.display_text),
  };
}

/** Do the stored blanks fit the stored text? (Not asked once they are edited here.) */
export const blanksStale = (d: SentenceDraft) => !d.blanksEdited && !blanksFitText(d.korean, d.blanks ?? []);

/** The draft with these blanks in place, on the trimmed text they were placed on. */
export function repairBlanks(d: SentenceDraft, blanks: Blank[]): SentenceDraft {
  const korean = d.korean.trim();
  return { ...d, korean, blanks, display_text: maskedText(korean, blanks), blanksEdited: true };
}

/** The draft without blanks; its text can be edited again. */
export function removeBlanks(d: SentenceDraft): SentenceDraft {
  return { ...d, korean: d.korean.trim(), blanks: [], display_text: null, blanksEdited: true, blanked: false };
}

/**
 * Whether a field the save would send is over the API's limit, counted as
 * `sentenceBody` sends it: trimmed. The masked text is sent only with edited
 * blanks, and the Korean text not at all while a blanked sentence's text is
 * locked.
 */
export function sentenceTooLong(d: SentenceDraft): boolean {
  const trimmed = { trimmed: true };
  return anyOverLimit([
    [d.blanked && !d.blanksEdited ? null : d.korean, SENTENCE_LIMIT.korean, trimmed],
    [d.translation, SENTENCE_LIMIT.translation, trimmed],
    [d.romanization, SENTENCE_LIMIT.romanization, trimmed],
    [d.topic, SENTENCE_LIMIT.topic, trimmed],
    [d.blanksEdited ? d.display_text : null, SENTENCE_LIMIT.display_text],
  ]);
}

/** The request body; grammar points are typed comma-separated. */
export function sentenceBody(d: SentenceDraft) {
  return {
    korean: d.korean.trim(),
    translation: d.translation.trim(),
    romanization: d.romanization.trim() || null,
    topic: d.topic.trim() || null,
    level: Number(d.level),
    grammar_points: d.grammar_points
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean),
  };
}

/** The update for a saved sentence: its text and blanks move together or stay out. */
export function sentencePatch(d: SentenceDraft) {
  const body = sentenceBody(d);
  if (d.blanksEdited) return { ...body, blanks_json: d.blanks, display_text: d.display_text ?? null };
  // A display_text without blanks is cleared (see `strayDisplay`).
  if (d.strayDisplay) return { ...body, display_text: null };
  // The Korean text of a blanked sentence is not editable here; leave it out
  // rather than re-sending it.
  return d.blanked ? { ...body, korean: undefined } : body;
}

/** The example file the bulk-import dialog offers for download. */
export const BATCH_TEMPLATE = JSON.stringify(
  [
    {
      korean: "오늘 날씨가 정말 좋아요.",
      translation: "The weather is really nice today.",
      romanization: "oneul nalssiga jeongmal joayo",
      topic: "daily",
      level: 1,
      grammar_points: ["-아요/어요"],
    },
    {
      korean: "주말에 친구를 만나요.",
      translation: "I meet a friend on the weekend.",
      topic: "daily",
      level: 1,
      grammar_points: ["-아요/어요"],
    },
  ],
  null,
  2,
);

/** The upload format, for the import dialog's field reference. */
export const SENTENCE_FIELDS: FieldDoc[] = [
  { name: "korean", need: "필수", meaning: "학습할 한국어 문장 (최대 500자)", example: "오늘 날씨가 좋아요." },
  { name: "translation", need: "필수", meaning: "문장의 뜻", example: "The weather is nice today." },
  { name: "level", need: "선택", meaning: "회화 레벨 1–10, 없으면 1", example: "2" },
  { name: "topic", need: "선택", meaning: "주제 (영문 소문자 권장)", example: "daily" },
  { name: "romanization", need: "선택", meaning: "로마자 발음 표기", example: "oneul nalssiga joayo" },
  { name: "grammar_points", need: "선택", meaning: "이 문장에서 배우는 문법 목록", example: '["-아요/어요"]' },
  {
    name: "display_text",
    need: "선택",
    meaning: "빈칸을 표시해 학습자에게 보여 줄 문장",
    example: "오늘 ___가 좋아요.",
  },
  {
    name: "blanks_json",
    need: "선택",
    meaning:
      "빈칸 위치: start(몇 번째 글자부터), length(몇 글자), answer(그 위치의 글자와 같은 정답). 빈칸은 문장마다 하나만 둘 수 있어요(없으면 따라 말하기 문장)",
    example: '[{"start":3,"length":2,"answer":"날씨"}]',
  },
  { name: "translation_language", need: "선택", meaning: "번역 언어, 없으면 en", example: "en" },
];
