import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { RouterProvider, createMemoryRouter, useLocation } from "react-router-dom";
import { ToastProvider } from "../../hooks/ToastProvider";
import { ApiError } from "../../lib/http";
import { SentencesPage } from "./Sentences";
import { adminApi } from "../api";

import { emptySentenceDraft, sentenceBody, sentenceTooLong } from "./sentences/draft";
import { expectTextLimit } from "../../test/expectTextLimit";
vi.mock("../api", async () => {
  const actual = await vi.importActual<typeof import("../api")>("../api");
  return {
    ...actual,
    adminApi: {
      ...actual.adminApi,
      listSentences: vi.fn(),
      sentenceTopics: vi.fn(),
    },
  };
});
vi.mock("../auth", () => ({
  useAdminAuth: () => ({
    status: "signed-in",
    me: {
      user_id: "u",
      email: "a@b.co",
      name: "관리자",
      nickname: "adm",
      admin_role: "super_admin",
      scopes: ["content:read", "content:write"],
    },
    login: vi.fn(),
    logout: vi.fn(),
    can: () => true,
  }),
}));

const listSentences = vi.mocked(adminApi.listSentences);
const sentenceTopics = vi.mocked(adminApi.sentenceTopics);

function Loc() {
  return <div data-testid="loc">{useLocation().search}</div>;
}

function renderPage(url = "/sentences") {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <ToastProvider>
        {/* A data router: the editor's unsaved-changes guard needs one. */}
        <RouterProvider
          router={createMemoryRouter(
            [
              {
                path: "/sentences",
                element: (
                  <>
                    <SentencesPage />
                    <Loc />
                  </>
                ),
              },
            ],
            { initialEntries: [url] },
          )}
        />
      </ToastProvider>
    </QueryClientProvider>,
  );
}

/** The filter dropdowns, in the order they appear in the toolbar. */
function filterOrder(): string[] {
  const toolbar = document.querySelector(".hgadm-toolbar") as HTMLElement;
  // Each Select renders its current option's text in the trigger.
  return [...toolbar.querySelectorAll(".hgadm-select-trigger > span")].map((el) => el.textContent ?? "");
}

describe("SentencesPage filters", () => {
  beforeEach(() => {
    listSentences.mockReset();
    sentenceTopics.mockReset();
    listSentences.mockResolvedValue({ items: [], total: 0, page: 1, page_size: 25 } as never);
    sentenceTopics.mockResolvedValue({ topics: ["인사", "여행"] } as never);
  });

  it("places the level filter directly beside the source filter", async () => {
    renderPage();
    await waitFor(() => expect(filterOrder().length).toBe(3));
    // 주제 → 레벨 → 출처: level and source are adjacent, with nothing between.
    expect(filterOrder()).toEqual(["주제: 전체", "레벨: 전체", "출처: 전체"]);
    const [, levelIdx, sourceIdx] = filterOrder().map((_, i) => i);
    expect(sourceIdx - levelIdx).toBe(1);
  });

  it("keeps every filter in the one toolbar, so spacing stays uniform", async () => {
    renderPage();
    await waitFor(() => expect(filterOrder().length).toBe(3));
    const toolbar = document.querySelector(".hgadm-toolbar")!;
    // Search box and all three dropdowns are siblings of the same flex row —
    // that shared `gap` is what makes the moved control line up with the rest.
    expect(toolbar.querySelector(".hgadm-search")).not.toBeNull();
    expect(toolbar.querySelectorAll(".hgadm-select").length).toBe(3);
  });

  it("names a curriculum topic in Korean and filters by its code", async () => {
    const user = userEvent.setup();
    sentenceTopics.mockResolvedValue({ topics: ["cafe", "daily"], labels: { cafe: "카페" } } as never);
    renderPage();
    await waitFor(() => expect(filterOrder().length).toBe(3));
    const toolbar = document.querySelector(".hgadm-toolbar") as HTMLElement;
    await user.click(within(toolbar).getByText("주제: 전체"));
    expect(await screen.findByRole("option", { name: "daily" })).toBeInTheDocument();
    await user.click(screen.getByRole("option", { name: "카페" }));
    await waitFor(() => expect(screen.getByTestId("loc").textContent).toContain("topic=cafe"));
  });

  it("names the topic being typed, or says it is new", async () => {
    const user = userEvent.setup();
    sentenceTopics.mockResolvedValue({
      topics: ["cafe"],
      labels: { cafe: "카페", sustainability: "지속 가능한 생활" },
    } as never);
    renderPage();
    await waitFor(() => expect(filterOrder().length).toBe(3));
    await user.click(screen.getByRole("button", { name: /문장 추가/ }));
    const topic = screen.getByRole("textbox", { name: /^주제/ });
    await user.type(topic, "sustainability");
    expect(screen.getByText("지속 가능한 생활")).toBeInTheDocument();
    await user.clear(topic);
    await user.type(topic, "brand_new");
    expect(screen.getByText(/새 주제/)).toBeInTheDocument();
  });

  it("still writes the same query parameter when a level is picked", async () => {
    const user = userEvent.setup();
    renderPage();
    await waitFor(() => expect(filterOrder().length).toBe(3));

    const toolbar = document.querySelector(".hgadm-toolbar") as HTMLElement;
    await user.click(within(toolbar).getByText("레벨: 전체"));
    await user.click(await screen.findByRole("option", { name: "레벨 3" }));

    // The move is layout only: same param, and the page resets as before.
    await waitFor(() => expect(screen.getByTestId("loc").textContent).toContain("level=3"));
    await waitFor(() => expect(listSentences).toHaveBeenCalledWith(expect.objectContaining({ level: "3" })));
  });

  it("leaves the source filter's behaviour untouched", async () => {
    const user = userEvent.setup();
    renderPage();
    await waitFor(() => expect(filterOrder().length).toBe(3));

    const toolbar = document.querySelector(".hgadm-toolbar") as HTMLElement;
    await user.click(within(toolbar).getByText("출처: 전체"));
    await user.click(await screen.findByRole("option", { name: "AI 생성" }));

    await waitFor(() => expect(screen.getByTestId("loc").textContent).toContain("is_ai_generated=true"));
  });
});

describe("SentencesPage editor", () => {
  const blanked = {
    sentence_id: "sen_1",
    korean: "비가 와서 집에 있었어요.",
    display_text: "비가 ___ 집에 있었어요.",
    translation: "It rained, so I stayed home.",
    translation_language: "en",
    romanization: null,
    topic: "날씨",
    level: 3,
    grammar_points: ["-아서"],
    blanks_json: [{ start: 3, end: 5, answer: "와서" }],
    has_audio: false,
    audio_voice: "ko-KR",
    is_ai_generated: false,
  };

  beforeEach(() => {
    listSentences.mockReset();
    sentenceTopics.mockReset();
    listSentences.mockResolvedValue({ items: [blanked], total: 1, page: 1, page_size: 25 } as never);
    sentenceTopics.mockResolvedValue({ topics: ["날씨"] } as never);
  });

  it("does not let the Korean text of a blanked sentence drift from its blanks", async () => {
    // The blanks are offsets into the Korean text: the server refuses new text
    // without replacement blanks, so the text stays put until they are removed.
    const update = vi.spyOn(adminApi, "updateSentence").mockResolvedValue(blanked as never);
    renderPage();
    await userEvent.click(await screen.findByRole("button", { name: "수정" }));
    const korean = screen.getByLabelText(/^한국어 문장/);
    expect(korean).toHaveAttribute("readonly");
    await userEvent.click(screen.getByRole("button", { name: "저장" }));
    await waitFor(() => expect(update).toHaveBeenCalledTimes(1));
    expect(update.mock.calls[0][1].korean).toBeUndefined();
    expect(update.mock.calls[0][1].translation).toBe(blanked.translation);
  });

  it.each([
    [
      "with whitespace around its text",
      { korean: "  비가 와서 집에 있었어요. ", blanks_json: [{ start: 5, length: 2, answer: "와서" }] },
    ],
    ["with stale blanks", { blanks_json: [{ start: 0, length: 2, answer: "와서" }] }],
    [
      "with two blanks",
      {
        blanks_json: [
          { start: 0, length: 5, answer: "비가 와서" },
          { start: 3, length: 4, answer: "와서 집" },
        ],
      },
    ],
  ])("saves other fields of a sentence %s without sending its text or blanks", async (_, stored) => {
    // The server only checks blanks when they or the text change, so leaving
    // both out is what keeps a row with bad stored data editable.
    const row = { ...blanked, ...stored };
    listSentences.mockResolvedValue({ items: [row], total: 1, page: 1, page_size: 25 } as never);
    const update = vi.spyOn(adminApi, "updateSentence").mockResolvedValue(row as never);
    update.mockClear();
    renderPage();
    await userEvent.click(await screen.findByRole("button", { name: "수정" }));
    await userEvent.type(screen.getByLabelText(/^번역/), " Really.");
    await userEvent.click(screen.getByRole("button", { name: "저장" }));
    await waitFor(() => expect(update).toHaveBeenCalledTimes(1));
    const body = update.mock.calls[0][1];
    expect(body.translation).toBe(`${blanked.translation} Really.`);
    expect(body.korean).toBeUndefined();
    expect(body).not.toHaveProperty("blanks_json");
  });

  it("says a delete removes saved rows but only unlinks study history", async () => {
    // The server cascades saved_sentences and sets sentence_id to null on
    // study history and speech attempts; the copy must not claim more.
    renderPage();
    await userEvent.click(await screen.findByRole("button", { name: "삭제" }));
    expect(await screen.findByText(/저장한 문장 기록은 삭제되고, 학습 이력·발음 시도는 남지만/)).toBeInTheDocument();
    expect(screen.queryByText(/학습 이력·저장 기록도 함께 삭제됩니다/)).not.toBeInTheDocument();
  });
});

describe("SentencesPage repairing a sentence's blanks", () => {
  const KOREAN = "비가 와서 집에 있었어요.";
  const MASKED = "비가 ___ 집에 있었어요.";
  const BLANK = { index: 0, start: 3, length: 2, answer: "와서", variants: ["오니까"] };
  const SENTENCE = {
    sentence_id: "sen_1",
    korean: KOREAN,
    display_text: MASKED,
    translation: "It rained.",
    translation_language: "en",
    romanization: null,
    topic: "날씨",
    level: 3,
    grammar_points: [],
    blanks_json: [BLANK],
    has_audio: false,
    audio_voice: "ko-KR",
    is_ai_generated: false,
  };
  const panel = () => screen.queryByRole("group", { name: "빈칸 고치기", hidden: true });

  async function open(row: object) {
    listSentences.mockReset();
    sentenceTopics.mockReset();
    listSentences.mockResolvedValue({ items: [row], total: 1, page: 1, page_size: 25 } as never);
    sentenceTopics.mockResolvedValue({ topics: ["날씨"] } as never);
    const update = vi.spyOn(adminApi, "updateSentence").mockResolvedValue(row as never);
    update.mockClear();
    renderPage();
    await userEvent.click(await screen.findByRole("button", { name: "수정" }));
    return update;
  }

  async function saved(update: Awaited<ReturnType<typeof open>>) {
    await userEvent.click(screen.getByRole("button", { name: "저장" }));
    await waitFor(() => expect(update).toHaveBeenCalledTimes(1));
    return update.mock.calls[0][1];
  }

  it.each([
    ["over other words", { ...BLANK, start: 0 }],
    ["past the end of the text", { ...BLANK, start: 50 }],
    ["without an offset, as seeded", { index: 0, answer: "와서", length: 3, variants: ["오니까"] }],
  ])("places blanks %s back on their answer", async (_, stale) => {
    const update = await open({ ...SENTENCE, blanks_json: [stale] });
    expect(within(panel()!).getByRole("alert")).toHaveTextContent("빈칸이 문장과 맞지 않아요");

    await userEvent.click(screen.getByRole("button", { name: "빈칸 적용" }));
    expect(screen.queryByRole("alert")).toBeNull();
    const body = await saved(update);
    expect(body).toMatchObject({ korean: KOREAN, blanks_json: [BLANK], display_text: MASKED });
  });

  it("repairs positions counted on the stripped text, trimming the stored text", async () => {
    const update = await open({ ...SENTENCE, korean: `  ${KOREAN} ` });
    expect(within(panel()!).getByRole("alert")).toHaveTextContent("빈칸이 문장과 맞지 않아요");
    await userEvent.click(screen.getByRole("button", { name: "빈칸 적용" }));

    expect(await saved(update)).toMatchObject({ korean: KOREAN, blanks_json: [BLANK], display_text: MASKED });
  });

  it("can trim padded text whose blanks fit, moving them with it", async () => {
    const update = await open({ ...SENTENCE, korean: `  ${KOREAN}`, blanks_json: [{ ...BLANK, start: 5 }] });
    expect(screen.queryByRole("alert")).toBeNull();
    await userEvent.click(screen.getByText("빈칸 고치기·지우기"));
    await userEvent.click(screen.getByRole("button", { name: "빈칸 적용" }));

    expect(await saved(update)).toMatchObject({ korean: KOREAN, blanks_json: [BLANK], display_text: MASKED });
  });

  it("removes stale blanks, and the text can then be edited", async () => {
    const update = await open({ ...SENTENCE, blanks_json: [{ ...BLANK, start: 0 }] });
    await userEvent.click(screen.getByRole("button", { name: "빈칸 지우기" }));
    expect(panel()).toBeNull();
    expect(screen.getByText("바꾼 빈칸은 저장해야 반영돼요.")).toBeInTheDocument();

    const korean = screen.getByLabelText(/^한국어 문장/);
    expect(korean).not.toHaveAttribute("readonly");
    await userEvent.type(korean, " 정말요");
    expect(await saved(update)).toMatchObject({
      korean: `${KOREAN} 정말요`,
      blanks_json: [],
      display_text: null,
    });
  });

  it("removes the blanks of a sentence they fit", async () => {
    const update = await open(SENTENCE);
    await userEvent.click(screen.getByText("빈칸 고치기·지우기"));
    await userEvent.click(screen.getByRole("button", { name: "빈칸 지우기" }));

    expect(await saved(update)).toMatchObject({ korean: KOREAN, blanks_json: [], display_text: null });
  });

  it("will not apply an answer the sentence does not contain", async () => {
    await open({ ...SENTENCE, blanks_json: [{ ...BLANK, start: 0 }] });
    const answer = screen.getByLabelText("빈칸 1 정답");
    await userEvent.clear(answer);
    await userEvent.type(answer, "눈이");

    expect(screen.getByText("정답이 문장에 그대로 들어 있어야 해요.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "빈칸 적용" })).toBeDisabled();
  });

  it.each([
    [
      "apart",
      [
        { index: 0, start: 3, length: 2, answer: "와서", variants: [] },
        { index: 1, start: 6, length: 2, answer: "집에", variants: [] },
      ],
    ],
    [
      "overlapping",
      [
        { index: 0, start: 0, length: 5, answer: "비가 와서", variants: [] },
        { index: 1, start: 3, length: 4, answer: "와서 집", variants: [] },
      ],
    ],
  ])("shows a sentence stored with two blanks %s and saves only the one kept", async (_, two) => {
    const update = await open({ ...SENTENCE, display_text: null, blanks_json: two });
    expect(within(panel()!).getByRole("alert")).toHaveTextContent(
      "이 문장에는 빈칸이 2개 있어요. 빈칸은 문장마다 하나만 둘 수 있어요.",
    );
    // One blank is placed at a time: there is never a second answer field to fill.
    expect(screen.getByLabelText("빈칸 1 정답")).toHaveValue(two[0].answer);
    expect(screen.queryByLabelText("빈칸 2 정답")).toBeNull();

    await userEvent.click(screen.getByLabelText("남길 빈칸"));
    await userEvent.click(screen.getByRole("option", { name: /^빈칸 2:/ }));
    expect(screen.queryByLabelText("빈칸 1 정답")).toBeNull();
    const second = screen.getByLabelText("빈칸 2 정답");
    await userEvent.clear(second);
    await userEvent.type(second, "집에");
    await userEvent.click(screen.getByRole("button", { name: "빈칸 적용" }));

    expect(await saved(update)).toMatchObject({
      blanks_json: [{ index: 0, start: 6, length: 2, answer: "집에", variants: [] }],
      display_text: "비가 와서 ___ 있었어요.",
    });
  });

  it("removes all the blanks of a sentence stored with two", async () => {
    const two = [BLANK, { index: 1, start: 6, length: 2, answer: "집에", variants: [] }];
    const update = await open({ ...SENTENCE, display_text: null, blanks_json: two });
    await userEvent.click(screen.getByRole("button", { name: "빈칸 지우기" }));
    expect(await saved(update)).toMatchObject({ blanks_json: [], display_text: null });
  });

  it("does not lock a sentence that has a display_text but no blanks, and clears that text on save", async () => {
    // Regression: any display_text locked the Korean text, and with no blanks
    // there was no 빈칸 지우기 to unlock it. The member app shows such a
    // sentence's korean, never that text, so the editor names it and clears it.
    const update = await open({ ...SENTENCE, blanks_json: [], display_text: "비가 와서 집에 있었어요" });
    const korean = screen.getByLabelText(/^한국어 문장/);
    expect(korean).not.toHaveAttribute("readonly");
    expect(screen.getByRole("note", { name: "빈칸 없는 보이는 문장" })).toHaveTextContent(
      "“비가 와서 집에 있었어요”이 있어요",
    );
    expect(screen.getByRole("note", { name: "빈칸 없는 보이는 문장" })).toHaveTextContent("저장하면 이 값은 지워져요");
    await userEvent.clear(korean);
    await userEvent.type(korean, "비가 와서 집에 있어요.");
    const body = await saved(update);
    expect(body).toMatchObject({ korean: "비가 와서 집에 있어요.", display_text: null });
    expect(body).not.toHaveProperty("blanks_json");
  });

  it("does not force a repair on an unrelated edit", async () => {
    const stale = [{ ...BLANK, start: 0 }];
    const update = await open({ ...SENTENCE, blanks_json: stale });
    await userEvent.type(screen.getByLabelText(/^번역/), " Hard.");

    const body = await saved(update);
    expect(body.translation).toBe("It rained. Hard.");
    expect(body.korean).toBeUndefined();
    expect(body).not.toHaveProperty("blanks_json");
    expect(body).not.toHaveProperty("display_text");
  });

  it("keeps the repair and the form when the server refuses the save", async () => {
    const update = await open({ ...SENTENCE, blanks_json: [{ ...BLANK, start: 0 }] });
    update.mockRejectedValueOnce(
      new ApiError(422, "validation_error", "A sentence takes at most one blank.", { reason: "blank_count" }),
    );
    await userEvent.click(screen.getByRole("button", { name: "빈칸 적용" }));
    await userEvent.type(screen.getByLabelText(/^번역/), " Hard.");
    await saved(update);

    expect(
      await screen.findByText("빈칸은 문장마다 하나만 둘 수 있어요. 남길 빈칸 하나만 두거나 빈칸을 지워 주세요."),
    ).toBeInTheDocument();
    expect(screen.getByRole("dialog", { name: "문장 수정" })).toBeInTheDocument();
    expect(screen.getByLabelText(/^번역/)).toHaveValue("It rained. Hard.");

    await userEvent.click(screen.getByRole("button", { name: "저장" }));
    await waitFor(() => expect(update).toHaveBeenCalledTimes(2));
    expect(update.mock.calls[1][1]).toMatchObject({ blanks_json: [BLANK], translation: "It rained. Hard." });
  });
});

describe("SentencesPage unsaved sentence draft", () => {
  it("asks before an edited draft is dismissed, and keeps it on 계속 편집", async () => {
    listSentences.mockResolvedValue({ items: [], total: 0, page: 1, page_size: 25 } as never);
    sentenceTopics.mockResolvedValue({ topics: [] } as never);
    renderPage();
    await userEvent.click(await screen.findByRole("button", { name: "+ 문장 추가" }));
    await userEvent.type(screen.getByLabelText(/한국어 문장/), "안녕하세요");
    await userEvent.keyboard("{Escape}");
    expect(await screen.findByText("저장하지 않은 변경이 있습니다")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "계속 편집" }));
    expect(screen.getByLabelText(/한국어 문장/)).toHaveValue("안녕하세요");

    await userEvent.click(screen.getByRole("button", { name: "취소" }));
    await userEvent.click(await screen.findByRole("button", { name: "나가기" }));
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "문장 추가" })).toBeNull());
  });

  it("closes an untouched draft at once", async () => {
    listSentences.mockResolvedValue({ items: [], total: 0, page: 1, page_size: 25 } as never);
    sentenceTopics.mockResolvedValue({ topics: [] } as never);
    renderPage();
    await userEvent.click(await screen.findByRole("button", { name: "+ 문장 추가" }));
    expect(screen.getByRole("dialog", { name: "문장 추가" })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "취소" }));
    expect(screen.queryByRole("dialog", { name: "문장 추가" })).toBeNull();
    expect(screen.queryByText("저장하지 않은 변경이 있습니다")).toBeNull();
  });
});

describe("sentence draft body", () => {
  it("saves what the editor validated: trimmed text, no blank topic", () => {
    const body = sentenceBody({
      korean: " 안녕하세요 ",
      translation: " Hello ",
      romanization: "  ",
      topic: " cafe ",
      level: "1",
      grammar_points: "",
    });
    expect(body).toMatchObject({ korean: "안녕하세요", translation: "Hello", romanization: null, topic: "cafe" });
    expect(sentenceBody({ ...emptySentenceDraft(), topic: "   " }).topic).toBeNull();
  });
});

describe("sentence text limits: AdminSentenceCreate / AdminSentenceUpdate", () => {
  beforeEach(() => {
    listSentences.mockReset();
    sentenceTopics.mockReset();
    listSentences.mockResolvedValue({ items: [], total: 0, page: 1, page_size: 25 } as never);
    sentenceTopics.mockResolvedValue({ topics: [] } as never);
  });

  async function openNew() {
    renderPage();
    await userEvent.click(await screen.findByRole("button", { name: "+ 문장 추가" }));
    const dialog = screen.getByRole("dialog", { name: "문장 추가" });
    return dialog;
  }

  it.each([
    [/^한국어 문장/, 500, "korean"],
    [/^번역/, 1000, "translation"],
    [/^로마자 표기/, 1000, "romanization"],
    [/^주제/, 80, "topic"],
  ] as const)("%s, %i: kept whole over it, save blocked; at it, saved whole", async (name, limit, key) => {
    const create = vi.spyOn(adminApi, "createSentence").mockResolvedValue({} as never);
    create.mockClear();
    const dialog = await openNew();
    if (key !== "korean") await userEvent.type(within(dialog).getByRole("textbox", { name: /^한국어 문장/ }), "안녕");
    if (key !== "translation") await userEvent.type(within(dialog).getByRole("textbox", { name: /^번역/ }), "Hi");
    await expectTextLimit(within(dialog).getByRole("textbox", { name }), limit, {
      save: () => within(dialog).getByRole("button", { name: "저장" }),
      // sentenceBody trims every one of these, so whitespace does not count.
      trimmed: true,
    });
    await userEvent.click(within(dialog).getByRole("button", { name: "저장" }));
    await waitFor(() => expect(create).toHaveBeenCalledTimes(1));
    expect(create.mock.calls[0][0]).toHaveProperty(key, "가".repeat(limit));
  });

  it("does not block a locked sentence over the limit: its text is not sent", async () => {
    const long = {
      sentence_id: "sen_long",
      korean: "가".repeat(510),
      display_text: "___" + "가".repeat(508),
      translation: "Long",
      translation_language: "en",
      romanization: null,
      topic: null,
      level: 1,
      grammar_points: [],
      blanks_json: [{ start: 0, length: 2, answer: "가가" }],
      has_audio: false,
      audio_voice: "ko-KR",
      is_ai_generated: false,
    };
    listSentences.mockResolvedValue({ items: [long], total: 1, page: 1, page_size: 25 } as never);
    const update = vi.spyOn(adminApi, "updateSentence").mockResolvedValue(long as never);
    update.mockClear();
    renderPage();
    await userEvent.click(await screen.findByRole("button", { name: "수정" }));
    expect(screen.getByRole("button", { name: "저장" })).toBeEnabled();
  });

  it("holds a search over the API's 200 in the box and never sends it", async () => {
    const user = userEvent.setup();
    renderPage();
    const box = await screen.findByPlaceholderText("한국어·번역 검색");
    await user.click(box);
    await user.paste("가".repeat(201));
    await user.keyboard("{Enter}");
    await new Promise((r) => setTimeout(r, 450));
    expect(listSentences.mock.calls.some(([p]) => String((p as { q?: string }).q ?? "").length > 200)).toBe(false);
    await expectTextLimit(box, 200);
  });
});

describe("sentenceTooLong", () => {
  it("counts the masked text only when edited blanks send it", () => {
    const base = { ...emptySentenceDraft(), korean: "가", translation: "t" };
    expect(sentenceTooLong({ ...base, display_text: "가".repeat(501) })).toBe(false);
    expect(sentenceTooLong({ ...base, display_text: "가".repeat(501), blanksEdited: true })).toBe(true);
    expect(sentenceTooLong({ ...base, display_text: "\u{1F600}".repeat(500), blanksEdited: true })).toBe(false);
  });
});

describe("SentencesPage URL filters", () => {
  beforeEach(() => {
    listSentences.mockReset();
    sentenceTopics.mockReset();
    listSentences.mockResolvedValue({ items: [], total: 0, page: 1, page_size: 25 } as never);
    sentenceTopics.mockResolvedValue({ topics: [] } as never);
  });

  const lastParams = () =>
    listSentences.mock.calls[listSentences.mock.calls.length - 1][0] as unknown as Record<string, unknown>;

  it("drops filter values the API would reject instead of erroring the list", async () => {
    renderPage("/sentences?level=abc&is_ai_generated=maybe");
    await waitFor(() => expect(listSentences).toHaveBeenCalled());
    expect(lastParams().level).toBeUndefined();
    expect(lastParams().is_ai_generated).toBeUndefined();
  });

  it("drops an out-of-range level", async () => {
    renderPage("/sentences?level=11");
    await waitFor(() => expect(listSentences).toHaveBeenCalled());
    expect(lastParams().level).toBeUndefined();
  });

  it("keeps a valid level", async () => {
    renderPage("/sentences?level=4");
    await waitFor(() => expect(listSentences).toHaveBeenCalled());
    expect(String(lastParams().level)).toBe("4");
  });
});
