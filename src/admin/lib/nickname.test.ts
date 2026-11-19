import { describe, expect, it } from "vitest";
import { canonicalNickname, nicknameLength, nicknameProblem, sameNickname } from "./nickname";

const EMOJI = "\u{1F600}"; // one code point, two UTF-16 units

describe("nickname rule", () => {
  it("counts code points, not UTF-16 units", () => {
    expect(EMOJI.length).toBe(2);
    expect(nicknameLength(EMOJI.repeat(20))).toBe(20);
  });

  it("counts decomposed Korean as it counts composed Korean", () => {
    const decomposed = "가".repeat(20).normalize("NFD");
    expect(decomposed.length).toBe(40);
    expect(nicknameLength(decomposed)).toBe(20);
    expect(canonicalNickname(decomposed)).toBe("가".repeat(20));
  });

  it("does not count surrounding whitespace", () => {
    expect(nicknameLength(`  ${"a".repeat(20)}  `)).toBe(20);
  });

  it.each([
    ["ascii", "a"],
    ["korean", "가"],
    ["astral", EMOJI],
  ])("allows 20 and refuses 21: %s", (_, unit) => {
    expect(nicknameProblem(unit.repeat(20))).toBeNull();
    expect(nicknameProblem(unit.repeat(21))).toBe("too_long");
  });

  it("refuses one character, emoji included", () => {
    expect(nicknameProblem("a")).toBe("too_short");
    expect(nicknameProblem(EMOJI)).toBe("too_short");
    expect(nicknameProblem("   ")).toBe("too_short");
  });

  it("exempts the saved nickname only while it is unchanged", () => {
    const saved = "n".repeat(40);
    expect(nicknameProblem(saved, saved)).toBeNull();
    expect(nicknameProblem(` ${saved} `, saved)).toBeNull();
    expect(nicknameProblem(saved.slice(1), saved)).toBe("too_long");
    expect(nicknameProblem(saved.toUpperCase(), saved)).toBe("too_long");
  });

  it.each([
    ["nul", "ab\u0000cd"],
    ["newline", "ab\ncd"],
    ["zero-width space", "ab\u200bcd"],
    ["bom", "\ufeffabcd"],
    ["hangul filler only", "\u3164\u3164"],
    ["hangul filler inside", "kim\u3164"],
    ["halfwidth filler", "\uffa0\uffa0"],
    ["only joiners", "\u200d\u200d"],
    ["only combining marks", "\u0301\u0301"],
    ["braille blank", "\u2800\u2800"],
  ])("refuses a character that does not show: %s", (_, value) => {
    expect(nicknameProblem(value)).toBe("characters");
  });

  it("accepts emoji sequences built with the joiner", () => {
    expect(nicknameProblem("\u{1F468}\u200d\u{1F469}\u200d\u{1F467}")).toBeNull();
  });

  it("trims what the API trims, not what String.trim does", () => {
    // Python's str.strip() removes U+001F and U+0085 but keeps U+FEFF.
    expect(canonicalNickname("\u001fkim\u0085")).toBe("kim");
    expect(canonicalNickname("\ufeffkim")).toBe("\ufeffkim");
  });

  it("exempts a saved nickname with such characters while it is unchanged", () => {
    expect(nicknameProblem("\u3164\u3164", "\u3164\u3164")).toBeNull();
  });

  it("treats letter case as a change", () => {
    expect(sameNickname("kim", "KIM")).toBe(false);
  });
});
