import { describe, expect, it } from "vitest";
import { fieldError, languageState } from "./draft";

describe("a language's state", () => {
  // The API's min_length counts code points: one emoji is one, not the two
  // UTF-16 units `.length` reports, so a one-emoji answer is refused (422).
  it("counts an answer the way the API does", () => {
    const text = { question: "환불은 어떻게 하나요?", answer: "\u{1F44D}" };
    expect(languageState(text)).toBe("partial");
    expect(fieldError(text, text.answer)).toContain("2자 이상");
    expect(languageState({ ...text, answer: "\u{1F44D}\u{1F44D}" })).toBe("complete");
  });
});
