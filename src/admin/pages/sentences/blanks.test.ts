import { describe, expect, it } from "vitest";
import { blanksFitText, tooManyBlanks } from "./blanks";

const KOREAN = "비가 와서 집에 있었어요.";
const ONE = { index: 0, start: 3, length: 2, answer: "와서" };
const TWO = { index: 1, start: 6, length: 2, answer: "집에" };

describe("a sentence's blanks", () => {
  it("fit with no blank (read aloud) or exactly one", () => {
    expect(blanksFitText(KOREAN, [])).toBe(true);
    expect(blanksFitText(KOREAN, [ONE])).toBe(true);
    expect(tooManyBlanks([ONE])).toBe(false);
    expect(tooManyBlanks(null)).toBe(false);
  });

  it("never fit as two, even apart and each on its answer (the server's blank_count)", () => {
    expect(blanksFitText(KOREAN, [ONE, TWO])).toBe(false);
    expect(tooManyBlanks([ONE, TWO])).toBe(true);
  });
});
