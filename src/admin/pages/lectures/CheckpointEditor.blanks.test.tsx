/**
 * A checkpoint's sentence carries blanks the form does not otherwise show. They
 * are offsets into the text, stored ones can be wrong, and the server refuses
 * wrong ones on anything new to the checkpoint: here they can be repaired or
 * removed, and text the admin left alone goes back exactly as it was read.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { RouterProvider, createMemoryRouter } from "react-router-dom";
import { ToastProvider } from "../../../hooks/ToastProvider";
import { ApiError } from "../../../lib/http";
import { adminApi, type AdminCheckpoint, type AdminLecture, type AdminSentence } from "../../api";
import { CheckpointEditor } from "./CheckpointEditor";

vi.mock("../../api", async () => {
  const actual = await vi.importActual<typeof import("../../api")>("../../api");
  return {
    ...actual,
    adminApi: {
      ...actual.adminApi,
      listCheckpoints: vi.fn(),
      previewLectureVideo: vi.fn(),
      createCheckpoint: vi.fn(),
      replaceCheckpoint: vi.fn(),
      listSentences: vi.fn(),
    },
  };
});

const LECTURE = { lecture_id: "lec_1", track_id: "track_conversation" } as AdminLecture;
const KOREAN = "비가 와서 집에 있었어요.";
const MASKED = "비가 ___ 집에 있었어요.";
const BLANK = { index: 0, start: 3, length: 2, answer: "와서", variants: ["오니까"] };
const SENTENCE: AdminSentence = {
  sentence_id: "sen_cat_1",
  korean: KOREAN,
  display_text: MASKED,
  translation: "It rained.",
  translation_language: "en",
  romanization: null,
  topic: "weather",
  level: 2,
  grammar_points: [],
  blanks_json: [BLANK],
  has_audio: false,
  audio_voice: "ko-KR",
  is_ai_generated: false,
};
const STALE: [string, Record<string, unknown>][] = [
  ["over other words", { ...BLANK, start: 0 }],
  ["past the end of the text", { ...BLANK, start: 50 }],
  ["without an offset, as seeded", { index: 0, answer: "와서", length: 3, variants: ["오니까"] }],
];
const OVERLAPPING = [
  { index: 0, start: 0, length: 5, answer: "비가 와서", variants: [] },
  { index: 1, start: 3, length: 4, answer: "와서 집", variants: [] },
];
const TWO_APART = [BLANK, { index: 1, start: 6, length: 2, answer: "집에", variants: [] }];

const checkpoint = (sentence: AdminSentence, content_owned: boolean): AdminCheckpoint => ({
  checkpoint_id: "cp_1",
  lecture_id: "lec_1",
  interaction_type: "speaking_exercise",
  at_second: 75,
  sentence_id: content_owned ? "sen_owned_1" : sentence.sentence_id,
  quiz_id: null,
  content_label: sentence.korean,
  content_detail: sentence.translation,
  content_archived: false,
  needs_review: false,
  out_of_range: false,
  content_owned,
  sentence,
});

function withItems(items: AdminCheckpoint[]) {
  vi.mocked(adminApi.listCheckpoints).mockResolvedValue({
    lecture_id: "lec_1",
    video_id: "vid_1",
    duration_seconds: 300,
    items,
  });
}

function renderEditor() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const router = createMemoryRouter([{ path: "/", element: <CheckpointEditor lecture={LECTURE} canWrite /> }]);
  return render(
    <QueryClientProvider client={qc}>
      <ToastProvider>
        <RouterProvider router={router} />
      </ToastProvider>
    </QueryClientProvider>,
  );
}

async function video(): Promise<HTMLVideoElement> {
  await waitFor(() => expect(document.querySelector("video")).not.toBeNull());
  return document.querySelector("video")!;
}

/** A new checkpoint at 0:40, filled from `sentence` in the catalogue. */
async function copyIn(sentence: AdminSentence) {
  vi.mocked(adminApi.listSentences).mockResolvedValue({
    items: [sentence],
    total: 1,
    page: 1,
    page_size: 8,
  } as never);
  renderEditor();
  const el = await video();
  act(() => {
    el.currentTime = 40;
    fireEvent.timeUpdate(el);
  });
  await userEvent.click(screen.getByRole("button", { name: /회화 문장 추가/ }));
  await userEvent.click(screen.getByText("기존 문장에서 불러오기"));
  await userEvent.click(await screen.findByRole("button", { name: new RegExp(sentence.translation) }));
}

async function open(item: AdminCheckpoint) {
  withItems([item]);
  renderEditor();
  await video();
  await userEvent.click(screen.getByRole("button", { name: "1:15.00 회화 · 따라 말하기 체크포인트" }));
}

const save = () => screen.getByRole("button", { name: "저장" });
/** The repair panel shown for blanks that need it (not the one tucked under 빈칸 고치기·지우기). */
const panel = () =>
  screen.queryAllByRole("group", { name: "빈칸 고치기" }).find((group) => !group.closest("details")) ?? null;
/** The collapsed 빈칸 고치기·지우기 offered for blanks that fit. */
const tucked = () => screen.queryByText("빈칸 고치기·지우기")?.closest("details") ?? null;

async function savedSentence(api: "createCheckpoint" | "replaceCheckpoint") {
  await waitFor(() => expect(adminApi[api]).toHaveBeenCalledTimes(1));
  const call: unknown[] = vi.mocked(adminApi[api]).mock.calls[0];
  return (call[call.length - 1] as { sentence: Record<string, unknown> }).sentence;
}

beforeEach(() => {
  vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {});
  vi.spyOn(HTMLMediaElement.prototype, "play").mockImplementation(() => Promise.resolve());
  vi.mocked(adminApi.listCheckpoints).mockReset();
  withItems([]);
  vi.mocked(adminApi.previewLectureVideo).mockReset().mockResolvedValue({
    video_id: "vid_1",
    url: "http://127.0.0.1:8000/media/lecture-videos/v.mp4",
    duration_seconds: 300,
    expires_at: "2026-10-01T00:00:00Z",
  });
  vi.mocked(adminApi.listSentences).mockReset();
  vi.mocked(adminApi.createCheckpoint)
    .mockReset()
    .mockResolvedValue({} as never);
  vi.mocked(adminApi.replaceCheckpoint)
    .mockReset()
    .mockResolvedValue({} as never);
});

describe("a stale catalogue sentence copied into a checkpoint", () => {
  it.each(STALE)("blocks the save until blanks %s are repaired", async (_, blank) => {
    await copyIn({ ...SENTENCE, blanks_json: [blank] });

    expect(within(panel()!).getByRole("alert")).toHaveTextContent("빈칸이 문장과 맞지 않아요");
    expect(screen.getByText("빈칸이 문장과 맞지 않아요. 빈칸을 고치거나 지운 뒤 저장하세요.")).toBeInTheDocument();
    expect(save()).toBeDisabled();

    await userEvent.click(screen.getByRole("button", { name: "빈칸 적용" }));
    expect(panel()).toBeNull();
    await userEvent.click(save());

    const body = await savedSentence("createCheckpoint");
    expect(body.korean).toBe(KOREAN);
    expect(body.blanks_json).toEqual([{ ...BLANK }]);
    expect(body.display_text).toBe(MASKED);
  });

  it("takes the blanks away instead when asked", async () => {
    await copyIn({ ...SENTENCE, blanks_json: [{ ...BLANK, start: 0 }] });
    await userEvent.click(screen.getByRole("button", { name: "빈칸 지우기" }));
    expect(panel()).toBeNull();
    await userEvent.click(save());

    const body = await savedSentence("createCheckpoint");
    expect(body.blanks_json).toEqual([]);
    expect(body.display_text).toBeNull();
  });

  it("will not apply an answer the sentence does not contain", async () => {
    await copyIn({ ...SENTENCE, blanks_json: [{ ...BLANK, start: 0 }] });
    const answer = screen.getByLabelText("빈칸 1 정답");
    await userEvent.clear(answer);
    await userEvent.type(answer, "눈이");
    expect(screen.getByText("정답이 문장에 그대로 들어 있어야 해요.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "빈칸 적용" })).toBeDisabled();
    expect(save()).toBeDisabled();

    await userEvent.clear(answer);
    await userEvent.type(answer, "집에");
    await userEvent.click(screen.getByRole("button", { name: "빈칸 적용" }));
    await userEvent.click(save());

    const body = await savedSentence("createCheckpoint");
    expect(body.blanks_json).toEqual([{ ...BLANK, start: 6, length: 2, answer: "집에" }]);
    expect(body.display_text).toBe("비가 와서 ___ 있었어요.");
  });

  it("lets the admin choose which occurrence a repeated answer means", async () => {
    await copyIn({
      ...SENTENCE,
      korean: "또 와서 또 와서 좋아요.",
      display_text: null,
      blanks_json: [{ ...BLANK, start: 0 }],
    });
    await userEvent.click(screen.getByLabelText("빈칸 1 위치"));
    await userEvent.click(screen.getByRole("option", { name: "2번째" }));
    await userEvent.click(screen.getByRole("button", { name: "빈칸 적용" }));
    await userEvent.click(save());

    const body = await savedSentence("createCheckpoint");
    expect(body.blanks_json).toEqual([{ ...BLANK, start: 7 }]);
    expect(body.display_text).toBe("또 와서 또 ___ 좋아요.");
  });

  it("counts positions the way the server does, in code points", async () => {
    await copyIn({
      ...SENTENCE,
      korean: "😀 비가 와서 좋아요.",
      display_text: null,
      blanks_json: [{ ...BLANK, start: 0 }],
    });
    await userEvent.click(screen.getByRole("button", { name: "빈칸 적용" }));
    await userEvent.click(save());

    const body = await savedSentence("createCheckpoint");
    expect(body.blanks_json).toEqual([{ ...BLANK, start: 5 }]);
    expect(body.display_text).toBe("😀 비가 ___ 좋아요.");
  });

  it("repairs a text the admin corrects, placing the blank on the new text", async () => {
    await copyIn({ ...SENTENCE, blanks_json: [{ ...BLANK, start: 0 }] });
    const korean = screen.getByLabelText("따라 말할 한국어 문장");
    await userEvent.clear(korean);
    await userEvent.type(korean, "눈이 많이 와서 좋아요.");
    expect(within(panel()!).getByRole("alert")).toHaveTextContent("문장을 바꾸면 빈칸이 지워져요");

    await userEvent.click(screen.getByRole("button", { name: "빈칸 적용" }));
    await userEvent.click(save());

    const body = await savedSentence("createCheckpoint");
    expect(body.korean).toBe("눈이 많이 와서 좋아요.");
    expect(body.blanks_json).toEqual([{ ...BLANK, start: 6 }]);
    expect(body.display_text).toBe("눈이 많이 ___ 좋아요.");
  });

  it("does not press repairs on blanks that fit, but keeps them one click away", async () => {
    await copyIn(SENTENCE);
    expect(panel()).toBeNull();
    expect(tucked()).not.toBeNull();
    expect(tucked()).not.toHaveAttribute("open");
    await userEvent.click(save());

    const body = await savedSentence("createCheckpoint");
    expect(body).toMatchObject({ korean: KOREAN, blanks_json: [BLANK], display_text: MASKED });
  });
});

describe("the lecture's own sentence with blanks that fit", () => {
  it("removes them when asked, as the 문장 editor does", async () => {
    // Regression: the checkpoint form offered 빈칸 지우기 only for broken
    // blanks, so a fitting blank could not be taken off a checkpoint sentence.
    await open(checkpoint(SENTENCE, true));
    await userEvent.click(screen.getByText("빈칸 고치기·지우기"));
    await userEvent.click(within(tucked()!).getByRole("button", { name: "빈칸 지우기" }));
    expect(screen.getByRole("status", { name: "빈칸 변경" })).toHaveTextContent("빈칸을 지웠어요");
    expect(tucked()).toBeNull();
    await userEvent.click(save());

    const body = await savedSentence("replaceCheckpoint");
    expect(body).toMatchObject({ korean: KOREAN, blanks_json: [], display_text: null });
  });

  it("moves the blank to another answer", async () => {
    await open(checkpoint(SENTENCE, true));
    await userEvent.click(screen.getByText("빈칸 고치기·지우기"));
    const answer = within(tucked()!).getByLabelText("빈칸 1 정답");
    await userEvent.clear(answer);
    await userEvent.type(answer, "집에");
    await userEvent.click(within(tucked()!).getByRole("button", { name: "빈칸 적용" }));
    await userEvent.click(save());

    const body = await savedSentence("replaceCheckpoint");
    expect(body).toMatchObject({
      blanks_json: [{ ...BLANK, start: 6, answer: "집에" }],
      display_text: "비가 와서 ___ 있었어요.",
    });
  });
});

describe("a linked catalogue sentence with stale blanks", () => {
  const LINKED = checkpoint({ ...SENTENCE, blanks_json: [{ ...BLANK, start: 0 }] }, false);

  it("stays linked while its content is not edited", async () => {
    await open(LINKED);
    expect(panel()).not.toBeNull();
    const nudges = screen.getByRole("group", { name: "시점 조정" });
    await userEvent.click(within(nudges).getByRole("button", { name: "+1초" }));
    expect(save()).toBeEnabled();
    await userEvent.click(save());

    await waitFor(() => expect(adminApi.replaceCheckpoint).toHaveBeenCalledTimes(1));
    expect(adminApi.replaceCheckpoint).toHaveBeenCalledWith("lec_1", "cp_1", {
      at_second: 76,
      sentence_id: "sen_cat_1",
    });
  });

  it("cannot be edited into a copy without its blanks repaired", async () => {
    await open(LINKED);
    const translation = screen.getByLabelText("뜻 (영어)");
    await userEvent.type(translation, " Hard.");
    expect(save()).toBeDisabled();

    await userEvent.click(screen.getByRole("button", { name: "빈칸 적용" }));
    await userEvent.click(save());

    const body = await savedSentence("replaceCheckpoint");
    expect(body).toMatchObject({ translation: "It rained. Hard.", blanks_json: [BLANK], display_text: MASKED });
  });
});

describe("the lecture's own sentence with stale stored blanks", () => {
  it.each(STALE)("keeps saving other fields with blanks %s", async (_, blank) => {
    await open(checkpoint({ ...SENTENCE, blanks_json: [blank] }, true));
    expect(within(panel()!).getByRole("alert")).toHaveTextContent("그대로 두어도 다른 내용은 저장돼요");
    await userEvent.type(screen.getByLabelText("뜻 (영어)"), " Hard.");
    expect(save()).toBeEnabled();
    await userEvent.click(save());

    const body = await savedSentence("replaceCheckpoint");
    expect(body).toMatchObject({ korean: KOREAN, translation: "It rained. Hard.", display_text: MASKED });
    expect(body.blanks_json).toEqual([blank]);
  });

  it("can be repaired in place", async () => {
    await open(checkpoint({ ...SENTENCE, blanks_json: [{ ...BLANK, start: 0 }] }, true));
    await userEvent.click(screen.getByRole("button", { name: "빈칸 적용" }));
    await userEvent.click(save());

    const body = await savedSentence("replaceCheckpoint");
    expect(body).toMatchObject({ blanks_json: [BLANK], display_text: MASKED });
  });
});

describe("text stored with surrounding whitespace", () => {
  const PADDINGS: [string, string, string][] = [
    ["leading", "  ", ""],
    ["trailing", "", " \t"],
    ["surrounding", "\n ", "  "],
  ];

  it.each(PADDINGS)("sends %s whitespace back untouched on the lecture's own sentence", async (_, lead, trail) => {
    const korean = `${lead}${KOREAN}${trail}`;
    const blank = { ...BLANK, start: BLANK.start + lead.length };
    await open(checkpoint({ ...SENTENCE, korean, blanks_json: [blank] }, true));
    expect(panel()).toBeNull();
    await userEvent.type(screen.getByLabelText("뜻 (영어)"), " Hard.");
    await userEvent.click(save());

    const body = await savedSentence("replaceCheckpoint");
    expect(body.korean).toBe(korean);
    expect(body.blanks_json).toEqual([blank]);
  });

  it.each(PADDINGS)("copies %s whitespace with the positions that count it", async (_, lead, trail) => {
    const korean = `${lead}${KOREAN}${trail}`;
    const blank = { ...BLANK, start: BLANK.start + lead.length };
    await copyIn({ ...SENTENCE, korean, blanks_json: [blank] });
    expect(panel()).toBeNull();
    await userEvent.click(save());

    const body = await savedSentence("createCheckpoint");
    expect(body.korean).toBe(korean);
    expect(body.blanks_json).toEqual([blank]);
  });

  it("repairs positions counted on the stripped text, trimming it", async () => {
    await copyIn({ ...SENTENCE, korean: `  ${KOREAN}` });
    expect(save()).toBeDisabled();
    await userEvent.click(screen.getByRole("button", { name: "빈칸 적용" }));
    await userEvent.click(save());

    const body = await savedSentence("createCheckpoint");
    expect(body).toMatchObject({ korean: KOREAN, blanks_json: [BLANK], display_text: MASKED });
  });

  it("trims text the admin did change", async () => {
    await open(checkpoint({ ...SENTENCE, display_text: null, blanks_json: null }, true));
    await userEvent.type(screen.getByLabelText("따라 말할 한국어 문장"), "  ");
    await userEvent.click(save());

    expect((await savedSentence("replaceCheckpoint")).korean).toBe(KOREAN);
  });
});

describe("a sentence with two blanks", () => {
  it.each([
    ["apart", TWO_APART],
    ["overlapping", OVERLAPPING],
  ])("copied with two blanks %s, cannot be saved until one is kept", async (_, two) => {
    await copyIn({ ...SENTENCE, display_text: null, blanks_json: two });
    expect(within(panel()!).getByRole("alert")).toHaveTextContent(
      "이 문장에는 빈칸이 2개 있어요. 빈칸은 문장마다 하나만 둘 수 있어요.",
    );
    expect(screen.getByText(/빈칸은 문장마다 하나만 둘 수 있어요. 남길 빈칸을 적용하거나/)).toBeInTheDocument();
    expect(save()).toBeDisabled();
    // One blank is placed at a time: there is never a second answer field to fill.
    expect(screen.queryByLabelText("빈칸 2 정답")).toBeNull();

    await userEvent.click(screen.getByLabelText("남길 빈칸"));
    await userEvent.click(screen.getByRole("option", { name: /^빈칸 2:/ }));
    const second = screen.getByLabelText("빈칸 2 정답");
    await userEvent.clear(second);
    await userEvent.type(second, "집에");
    await userEvent.click(screen.getByRole("button", { name: "빈칸 적용" }));
    await userEvent.click(save());

    const body = await savedSentence("createCheckpoint");
    expect(body.blanks_json).toEqual([{ index: 0, start: 6, length: 2, answer: "집에", variants: [] }]);
    expect(body.display_text).toBe("비가 와서 ___ 있었어요.");
  });

  it("copied with two blanks, can have them all removed", async () => {
    await copyIn({ ...SENTENCE, display_text: null, blanks_json: TWO_APART });
    await userEvent.click(screen.getByRole("button", { name: "빈칸 지우기" }));
    await userEvent.click(save());

    const body = await savedSentence("createCheckpoint");
    expect(body.blanks_json).toEqual([]);
    expect(body.display_text).toBeNull();
  });

  it("stored on the lecture's own sentence do not stop other edits", async () => {
    await open(checkpoint({ ...SENTENCE, display_text: null, blanks_json: TWO_APART }, true));
    expect(within(panel()!).getByRole("alert")).toHaveTextContent("그대로 두어도 다른 내용은 저장돼요");
    await userEvent.type(screen.getByLabelText("뜻 (영어)"), " Hard.");
    await userEvent.click(save());

    expect((await savedSentence("replaceCheckpoint")).blanks_json).toEqual(TWO_APART);
  });

  it("refused by the server say why in Korean and keep the draft", async () => {
    vi.mocked(adminApi.createCheckpoint).mockRejectedValue(
      new ApiError(422, "validation_error", "A sentence takes at most one blank.", { reason: "blank_count" }),
    );
    await copyIn(SENTENCE);
    await userEvent.click(save());

    expect(
      await screen.findByText("빈칸은 문장마다 하나만 둘 수 있어요. 남길 빈칸 하나만 두거나 빈칸을 지워 주세요."),
    ).toBeInTheDocument();
    expect(screen.getByLabelText("따라 말할 한국어 문장")).toHaveValue(KOREAN);
  });
});

describe("a save the server refuses", () => {
  it.each([
    ["blank_text_mismatch", "빈칸 위치의 글자가 정답과 달라요. 빈칸 위치와 정답을 확인해 주세요."],
    ["blanks_required", "빈칸이 있는 문장의 원문을 바꾸려면 새 빈칸을 함께 보내거나 빈칸을 지워 주세요."],
    ["blank_display_mismatch", "보이는 문장이 한국어 문장이나 빈칸과 맞지 않아요."],
  ])("shows %s in Korean and leaves the form open", async (reason, wording) => {
    vi.mocked(adminApi.replaceCheckpoint).mockRejectedValue(new ApiError(422, "validation_error", "No.", { reason }));
    await open(checkpoint(SENTENCE, true));
    await userEvent.type(screen.getByLabelText("뜻 (영어)"), " Hard.");
    await userEvent.click(save());

    expect(await screen.findByText(wording)).toBeInTheDocument();
    expect(screen.getByLabelText("뜻 (영어)")).toHaveValue("It rained. Hard.");
  });
});

describe("after a repair", () => {
  it("says what the learner will see, until it is saved", async () => {
    await copyIn({ ...SENTENCE, blanks_json: [{ ...BLANK, start: 0 }] });
    await userEvent.click(screen.getByRole("button", { name: "빈칸 적용" }));

    expect(screen.getByRole("status", { name: "빈칸 변경" })).toHaveTextContent(
      `빈칸을 적용했어요. 학습자에게는 "${MASKED}"로 보여요.`,
    );
    expect(screen.getByRole("status", { name: "빈칸 변경" })).toHaveTextContent("저장해야 반영돼요.");
  });

  it("says the blanks are gone once removed", async () => {
    await copyIn({ ...SENTENCE, blanks_json: [{ ...BLANK, start: 0 }] });
    await userEvent.click(screen.getByRole("button", { name: "빈칸 지우기" }));

    expect(screen.getByRole("status", { name: "빈칸 변경" })).toHaveTextContent("빈칸을 지웠어요. 저장해야 반영돼요.");
  });

  it("says nothing on a sentence whose blanks were not touched", async () => {
    await copyIn(SENTENCE);
    expect(screen.queryByRole("status", { name: "빈칸 변경" })).toBeNull();
  });
});

describe("blanks stored with malformed fields", () => {
  it("are repaired into a blank the server takes, keeping the usable variants", async () => {
    const broken = [{ index: "first", start: 0, length: 2, answer: "와서", variants: ["오니까", 7, null] }];
    await copyIn({ ...SENTENCE, display_text: null, blanks_json: broken });
    expect(screen.getByText(/대체 정답 2개는 글자가 아니라서 빼고 적용해요/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "빈칸 적용" }));
    await userEvent.click(save());

    const body = await savedSentence("createCheckpoint");
    expect(body.blanks_json).toEqual([{ index: 0, start: 3, length: 2, answer: "와서", variants: ["오니까"] }]);
  });

  it("keep their own index when it is usable", async () => {
    await copyIn({ ...SENTENCE, display_text: null, blanks_json: [{ ...BLANK, start: 0, index: 4 }] });
    await userEvent.click(screen.getByRole("button", { name: "빈칸 적용" }));
    await userEvent.click(save());

    const body = await savedSentence("createCheckpoint");
    expect((body.blanks_json as { index: number }[]).map((b) => b.index)).toEqual([4]);
  });

  it("of a sentence with two are repaired into the one kept", async () => {
    const broken = [
      { index: "first", start: 0, length: 2, answer: "와서", variants: ["오니까", 7, null] },
      { index: 0, start: 9, length: 2, answer: "있었", variants: "없었" },
    ];
    await copyIn({ ...SENTENCE, display_text: null, blanks_json: broken });
    expect(screen.getByText(/대체 정답 2개는 글자가 아니라서 빼고 적용해요/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "빈칸 적용" }));
    await userEvent.click(save());

    const body = await savedSentence("createCheckpoint");
    expect(body.blanks_json).toEqual([{ index: 0, start: 3, length: 2, answer: "와서", variants: ["오니까"] }]);
  });
});
