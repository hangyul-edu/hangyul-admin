import { describe, expect, it } from "vitest";
import { emptyNoticeDraft, fieldError, languageStates } from "./draft";

describe("a language's state", () => {
  // The API's min_length counts code points: one emoji is one, not the two
  // UTF-16 units `.length` reports, so a one-emoji title is refused (422).
  it("counts a title the way the API does", () => {
    const d = { ...emptyNoticeDraft(), ko_title: "\u{1F600}", ko_body: "점검 안내입니다." };
    expect(languageStates(d).ko).toBe("partial");
    expect(fieldError(d, "ko", d.ko_title)).toContain("2자 이상");
    expect(languageStates({ ...d, ko_title: "\u{1F600}\u{1F600}" }).ko).toBe("complete");
  });
});
