import { expect } from "vitest";
import userEvent from "@testing-library/user-event";

const EMOJI = "\u{1F600}"; // one code point, two UTF-16 units

/** The text of every element the field's `aria-describedby` names. */
function description(input: HTMLElement): string {
  const ids = (input.getAttribute("aria-describedby") ?? "").split(/\s+/).filter(Boolean);
  return ids.map((id) => document.getElementById(id)?.textContent ?? "").join(" ");
}

/**
 * Checks a field against the API's limit, counted in code points (lib/textLimit).
 *
 * The field must carry no `maxLength` (user-event applies that attribute the
 * way a browser does, so a paste would come back cut). A paste over the limit
 * is kept whole, marks the field invalid with the error in its description and,
 * when `save` is given, disables saving. `limit` emoji (two UTF-16 units each)
 * is within the limit. The field is left holding exactly `limit` characters, a
 * valid value (`letters[0]`, "가" by default), so the caller can go on to save it.
 *
 * `trimmed` says how the form sends the field: `true` when the body trims it
 * (whitespace around a full field is then within the limit, as the API sees
 * it), `false` when it is sent as typed (that whitespace counts). Left out,
 * whitespace is not checked.
 */
export async function expectTextLimit(
  input: HTMLElement,
  limit: number,
  {
    save,
    letters = ["가", "나", "다"],
    trimmed,
  }: {
    save?: () => HTMLElement;
    /** Three distinct one-unit characters to fill with (Korean by default). */
    letters?: [string, string, string];
    /** Whether the body sends the field trimmed (see above). */
    trimmed?: boolean;
  } = {},
) {
  const [a, b, c] = letters;
  expect(input).not.toHaveAttribute("maxLength");
  const user = userEvent.setup();
  const fill = async (text: string) => {
    await user.clear(input);
    await user.click(input);
    await user.paste(text);
    expect(input).toHaveValue(text); // nothing cut
  };
  const expectOver = () => {
    expect(input).toHaveAttribute("aria-invalid", "true");
    expect(description(input)).toContain(`${limit.toLocaleString("ko-KR")}자 이하로 줄여 주세요`);
    if (save) expect(save()).toBeDisabled();
  };
  const expectWithin = () => {
    expect(input).not.toHaveAttribute("aria-invalid", "true");
    expect(description(input)).not.toContain("줄여 주세요");
    if (save) expect(save()).toBeEnabled();
  };

  await fill(c.repeat(limit + 100)); // a long paste stays whole
  expectOver();

  await fill(EMOJI.repeat(limit));
  expectWithin();

  await fill(a.repeat(limit));
  await user.paste(b); // one over: kept, not refused
  expect(input).toHaveValue(a.repeat(limit) + b);
  expectOver();

  if (trimmed !== undefined) {
    await fill(` ${a.repeat(limit)}  `); // whitespace around a full field (an <input> drops newlines)
    if (trimmed) expectWithin();
    else expectOver();
  }

  await fill(a.repeat(limit)); // exactly the limit
  expectWithin();
}
