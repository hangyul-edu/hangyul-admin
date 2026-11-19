import { describe, expect, it } from "vitest";
import type { AdminSentence } from "../../api";
import { emptySentence, sentenceFormFrom, sentenceProblem } from "./contentForms";

const OVER = "글자 수가 넘친 칸이 있어요. 표시된 칸을 줄인 뒤 저장하세요.";

describe("checkpoint sentence limits count the body as sent", () => {
  it("counts new text, translation and romanization trimmed", () => {
    const form = {
      ...emptySentence(),
      korean: ` ${"가".repeat(500)} `,
      translation: ` ${"a".repeat(1000)} `,
      romanization: ` ${"a".repeat(1000)} `,
    };
    expect(sentenceProblem(form)).toBeNull();
    expect(sentenceProblem({ ...form, translation: ` ${"a".repeat(1001)} ` })).toBe(OVER);
  });

  it("counts stored text whose blanks still fit untrimmed: it goes back as stored", () => {
    const korean = ` ${"가".repeat(499)}`;
    const stored = {
      sentence_id: "sen_1",
      korean,
      display_text: null,
      translation: "t",
      translation_language: "en",
      romanization: null,
      topic: null,
      level: 1,
      grammar_points: [],
      blanks_json: [],
      has_audio: false,
      audio_voice: "ko-KR",
      is_ai_generated: false,
    } as AdminSentence;
    expect(sentenceProblem(sentenceFormFrom(stored, true))).toBeNull();
    expect(sentenceProblem(sentenceFormFrom({ ...stored, korean: `${korean} ` }, true))).toBe(OVER);
  });
});
