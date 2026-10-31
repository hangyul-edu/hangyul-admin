import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { RouterProvider, createMemoryRouter, useLocation } from "react-router-dom";
import { ToastProvider } from "../../hooks/ToastProvider";
import { SentencesPage } from "./Sentences";
import { adminApi } from "../api";

import { emptySentenceDraft, sentenceBody } from "./sentences/draft";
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

function renderPage() {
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
            { initialEntries: ["/sentences"] },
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
    // The blanks are offsets into the Korean text and the server does not
    // re-anchor them when the text changes.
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

  it("says a delete removes saved rows but only unlinks study history", async () => {
    // The server cascades saved_sentences and sets sentence_id to null on
    // study history and speech attempts; the copy must not claim more.
    renderPage();
    await userEvent.click(await screen.findByRole("button", { name: "삭제" }));
    expect(await screen.findByText(/저장한 문장 기록은 삭제되고, 학습 이력·발음 시도는 남지만/)).toBeInTheDocument();
    expect(screen.queryByText(/학습 이력·저장 기록도 함께 삭제됩니다/)).not.toBeInTheDocument();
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
