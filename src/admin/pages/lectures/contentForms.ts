// The checkpoint content forms' data: drafts from saved content, request bodies
// and the problem that blocks a save. The fields are in CheckpointContent.tsx.
import type { AdminSentence } from "../../api";
import type { QuizDraft } from "../quizzes/draft";
import { criteriaGraded, draftFromQuiz, draftToBody, emptyDraft } from "../quizzes/draft";
import { blanksFitText, maskedText, tooManyBlanks, type Blank } from "../sentences/blanks";
import { SENTENCE_LIMIT } from "../sentences/draft";
import { anyOverLimit } from "../../lib/textLimit";

export interface SentenceForm {
  korean: string;
  translation: string;
  romanization: string;
  level: string;
  grammar_points: string;
  /** Fields the form does not edit, carried through so a save keeps them. */
  keep: Pick<AdminSentence, "display_text" | "blanks_json" | "topic" | "translation_language"> | null;
  /** The Korean the kept blanks were placed on; changing it drops them. */
  keptKorean: string;
  /**
   * The kept blanks are new to the checkpoint (a copy of shared content), so
   * the server checks them; on the lecture's own sentence, sending stored
   * blanks back is a no-op and other fields can be saved with them as they are.
   */
  mustFit: boolean;
  /** Set once the blanks are repaired or removed here, until the form is saved. */
  blanksChange?: "applied" | "removed";
}

export function emptySentence(): SentenceForm {
  return {
    korean: "",
    translation: "",
    romanization: "",
    level: "1",
    grammar_points: "",
    keep: null,
    keptKorean: "",
    mustFit: false,
  };
}

export function sentenceFormFrom(s: AdminSentence, owned = false): SentenceForm {
  return {
    korean: s.korean,
    translation: s.translation,
    romanization: s.romanization ?? "",
    level: String(s.level ?? 1),
    grammar_points: (s.grammar_points ?? []).join(", "),
    keep: {
      display_text: s.display_text ?? null,
      blanks_json: s.blanks_json ?? null,
      topic: s.topic ?? null,
      translation_language: s.translation_language,
    },
    keptKorean: s.korean,
    mustFit: !owned,
  };
}

/** The form with its blanks replaced; they now belong to the (trimmed) text it shows. */
function withBlanks(f: SentenceForm, blanks: Blank[], display_text: string | null): SentenceForm {
  const korean = f.korean.trim();
  return {
    ...f,
    korean,
    keptKorean: korean,
    keep: f.keep && { ...f.keep, blanks_json: blanks, display_text },
    blanksChange: blanks.length > 0 ? "applied" : "removed",
  };
}

export const repairBlanks = (f: SentenceForm, blanks: Blank[]) =>
  withBlanks(f, blanks, maskedText(f.korean.trim(), blanks));

export const removeBlanks = (f: SentenceForm) => withBlanks(f, [], null);

/** What the blanks panel has to say about the form, if anything. */
export function blankTrouble(f: SentenceForm): "text_changed" | "stale" | null {
  const blanks = f.keep?.blanks_json ?? [];
  if (blanks.length === 0) return null;
  if (f.korean !== f.keptKorean) return "text_changed";
  return blanksFitText(f.korean, blanks) ? null : "stale";
}

/**
 * Whether the Korean text goes back as stored (its kept blanks still fit, and
 * their offsets count it) rather than trimmed: what its length is counted on.
 */
export const koreanSentAsStored = (f: SentenceForm) => f.keep !== null && f.korean === f.keptKorean;

export function sentenceBody(f: SentenceForm): Record<string, unknown> {
  // Blanks are offsets into the Korean text; once it changes they no longer fit.
  const blanksFit = koreanSentAsStored(f);
  return {
    // Offsets count the text as stored, so text the admin left alone goes back
    // as it came: trimming it would move every blank out from under its answer.
    korean: blanksFit ? f.korean : f.korean.trim(),
    translation: f.translation.trim(),
    romanization: f.romanization.trim() || null,
    level: Number(f.level),
    grammar_points: f.grammar_points
      .split(",")
      .map((g) => g.trim())
      .filter(Boolean),
    topic: f.keep?.topic ?? null,
    ...(f.keep?.translation_language ? { translation_language: f.keep.translation_language } : {}),
    display_text: blanksFit ? (f.keep?.display_text ?? null) : null,
    blanks_json: blanksFit ? (f.keep?.blanks_json ?? null) : null,
  };
}

/** Why the sentence cannot be saved yet, or null. */
export function sentenceProblem(f: SentenceForm): string | null {
  if (!f.korean.trim() || !f.translation.trim()) return "따라 말할 한국어 문장과 뜻을 입력하세요.";
  // The same schema as the sentence editor (AdminSentenceCreate), counted
  // on the body as sent: the Korean text as stored when its blanks still fit
  // (untrimmed), trimmed otherwise, like the translation and romanization;
  // the masked text goes only with blanks that fit.
  const body = sentenceBody(f);
  if (
    anyOverLimit([
      [body.korean as string, SENTENCE_LIMIT.korean],
      [body.translation as string, SENTENCE_LIMIT.translation],
      [body.romanization as string | null, SENTENCE_LIMIT.romanization],
      [body.display_text as string | null, SENTENCE_LIMIT.display_text],
      [body.topic as string | null, SENTENCE_LIMIT.topic],
    ])
  )
    return "글자 수가 넘친 칸이 있어요. 표시된 칸을 줄인 뒤 저장하세요.";
  if (f.mustFit && blankTrouble(f) === "stale")
    return tooManyBlanks(f.keep?.blanks_json)
      ? "빈칸은 문장마다 하나만 둘 수 있어요. 남길 빈칸을 적용하거나 빈칸을 지운 뒤 저장하세요."
      : "빈칸이 문장과 맞지 않아요. 빈칸을 고치거나 지운 뒤 저장하세요.";
  return null;
}

export const emptyQuiz = emptyDraft;
export const quizFormFrom = draftFromQuiz;
export const quizBody = draftToBody;

/** Why the question cannot be saved yet, or null. */
export function quizProblem(d: QuizDraft): string | null {
  if (!d.prompt.trim()) return "문제(지시문)를 입력하세요.";
  if (d.answer_format === "single_choice") {
    const filled = d.choices.filter((c) => c.text.trim());
    if (filled.length < 2) return "보기를 2개 이상 입력하세요.";
    if (!filled.some((c) => c.key === d.correct_choice)) return "정답 보기를 고르세요.";
  }
  if (d.answer_format === "short_answer" && !d.blanks.some((b) => b.label.trim() || b.answer.trim()))
    return "정답을 입력하세요.";
  if (d.answer_format === "free_response" && !(Number(d.answer_max_length) > 0)) return "최대 글자 수를 입력하세요.";
  if (criteriaGraded(d) && (!d.scoring_criteria.trim() || !(Number(d.max_score) > 0)))
    return "채점 기준과 만점을 입력하세요.";
  return null;
}
