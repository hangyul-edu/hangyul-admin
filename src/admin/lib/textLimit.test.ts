import { describe, expect, it } from "vitest";
import { anyOverLimit, overLimit, textLength } from "./textLimit";

const EMOJI = "\u{1F600}"; // one code point, two UTF-16 units

describe("text limit", () => {
  it("counts code points like Python's len, not UTF-16 units", () => {
    expect(EMOJI.repeat(20).length).toBe(40);
    expect(textLength(EMOJI.repeat(20))).toBe(20);
    expect(textLength("가나다")).toBe(3);
    expect(textLength(null)).toBe(0);
  });

  it("counts decomposed Korean as sent: pydantic does not normalize", () => {
    // len(unicodedata.normalize("NFD", "가")) == 2 in Python.
    expect(textLength("가".normalize("NFD"))).toBe(2);
  });

  it("allows exactly the limit and refuses one more", () => {
    expect(overLimit("a".repeat(20), 20)).toBe(false);
    expect(overLimit(EMOJI.repeat(20), 20)).toBe(false);
    expect(overLimit(EMOJI.repeat(21), 20)).toBe(true);
    expect(
      anyOverLimit([
        ["ok", 5],
        ["toolong", 5],
      ]),
    ).toBe(true);
    expect(
      anyOverLimit([
        ["ok", 5],
        ["", 0],
      ]),
    ).toBe(false);
  });

  it("counts a field the body trims on its trimmed value", () => {
    const full = ` ${"가".repeat(20)}\n`;
    expect(overLimit(full, 20)).toBe(true);
    expect(overLimit(full, 20, { trimmed: true })).toBe(false);
    expect(overLimit(` ${"가".repeat(21)} `, 20, { trimmed: true })).toBe(true);
    expect(anyOverLimit([[full, 20, { trimmed: true }]])).toBe(false);
    expect(anyOverLimit([[full, 20]])).toBe(true);
  });
});
