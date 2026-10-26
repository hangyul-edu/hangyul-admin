// The checkpoint content forms' data: drafts from saved content, request bodies
// and the problem that blocks a save. The fields are in CheckpointContent.tsx.
import type { AdminQuiz, AdminSentence } from "../../api";
import type { QuizDraft } from "../quizzes/draft";
import { criteriaGraded, draftFromQuiz, draftToBody } from "../quizzes/draft";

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
}

export function emptySentence(): SentenceForm {
  return { korean: "", translation: "", romanization: "", level: "1", grammar_points: "", keep: null, keptKorean: "" };
}

export function sentenceFormFrom(s: AdminSentence): SentenceForm {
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
  };
}

export function sentenceBody(f: SentenceForm): Record<string, unknown> {
  // Blanks are offsets into the Korean text; once it changes they no longer fit.
  const blanksFit = f.keep !== null && f.korean === f.keptKorean;
  return {
    korean: f.korean.trim(),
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
  return null;
}

export function emptyQuiz(): QuizDraft {
  return {
    answer_format: "single_choice",
    material_kind: "text",
    topik_section: "",
    topik_question_type: "",
    prompt: "",
    prompt_translation: "",
    content_html: "",
    level: "1",
    choices: ["1", "2", "3", "4"].map((key) => ({ key, text: "" })),
    correct_choice: "1",
    blanks: [{ label: "", answer: "" }],
    hint: "",
    explanation: "",
    audio_duration_ms: "0",
    image_url: "",
    answer_max_length: "",
    answer_min_length: "",
    scoring_criteria: "",
    max_score: "",
  };
}

export function quizFormFrom(q: AdminQuiz): QuizDraft {
  const d = draftFromQuiz(q);
  // An imported question that had no choices/blanks gets the empty rows to fill.
  return {
    ...d,
    choices: d.choices.length ? d.choices : emptyQuiz().choices,
    blanks: d.blanks.length ? d.blanks : emptyQuiz().blanks,
  };
}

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
