import { beforeEach, describe, expect, it, vi } from "vitest";
import { useState } from "react";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { RouterProvider, createMemoryRouter, useLocation } from "react-router-dom";
import { ToastProvider } from "../../hooks/ToastProvider";
import { QuizzesPage } from "./Quizzes";
import { criteriaGraded, draftFromQuiz, draftToBody } from "./quizzes/draft";
import type { QuizDraft } from "./quizzes/draft";
import { QuizEditor } from "./quizzes/QuizEditor";
import { expectTextLimit } from "../../test/expectTextLimit";
import { adminApi } from "../api";
import type { AdminQuiz } from "../api";

vi.mock("../api", async () => {
  const actual = await vi.importActual<typeof import("../api")>("../api");
  return { ...actual, adminApi: { ...actual.adminApi, listQuizzes: vi.fn() } };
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

const listQuizzes = vi.mocked(adminApi.listQuizzes);

function Loc() {
  return <div data-testid="loc">{useLocation().search}</div>;
}

function renderPage(url = "/quizzes") {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <ToastProvider>
        {/* A data router: the editor's unsaved-changes guard needs one. */}
        <RouterProvider
          router={createMemoryRouter(
            [
              {
                path: "/quizzes",
                element: (
                  <>
                    <QuizzesPage />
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

const toolbar = () => document.querySelector(".hgadm-toolbar") as HTMLElement;

/** Pick an option from one of the toolbar dropdowns. */
async function choose(user: ReturnType<typeof userEvent.setup>, trigger: string, option: string) {
  await user.click(within(toolbar()).getByText(trigger));
  await user.click(await screen.findByRole("option", { name: option }));
}

/** Params of the most recent request — `.at` is outside this project's TS lib. */
const lastCall = () => listQuizzes.mock.calls[listQuizzes.mock.calls.length - 1][0] as Record<string, unknown>;

describe("QuizzesPage source filter", () => {
  beforeEach(() => {
    listQuizzes.mockReset();
    listQuizzes.mockResolvedValue({ items: [], total: 0, limit: 25, offset: 0 } as never);
  });

  it("sends no source parameter until one is chosen", async () => {
    renderPage();
    await waitFor(() => expect(listQuizzes).toHaveBeenCalled());
    // Undefined rather than a sentinel, so the backend treats it as "both".
    expect(lastCall().is_ai_generated).toBeUndefined();
    expect(within(toolbar()).getByText("출처: 전체")).toBeInTheDocument();
  });

  it("filters to AI-generated questions", async () => {
    const user = userEvent.setup();
    renderPage();
    await waitFor(() => expect(listQuizzes).toHaveBeenCalled());

    await choose(user, "출처: 전체", "AI 생성");

    // The URL carries the same parameter name the sentence page uses…
    await waitFor(() => expect(screen.getByTestId("loc").textContent).toContain("is_ai_generated=true"));
    // …and it reaches the API as a boolean, not the raw string.
    await waitFor(() => expect(lastCall().is_ai_generated).toBe(true));
  });

  it("filters to manually entered questions", async () => {
    const user = userEvent.setup();
    renderPage();
    await waitFor(() => expect(listQuizzes).toHaveBeenCalled());

    await choose(user, "출처: 전체", "수동");

    await waitFor(() => expect(lastCall().is_ai_generated).toBe(false));
  });

  it("clears back to both when 전체 is chosen again", async () => {
    const user = userEvent.setup();
    renderPage();
    await waitFor(() => expect(listQuizzes).toHaveBeenCalled());

    await choose(user, "출처: 전체", "AI 생성");
    await waitFor(() => expect(lastCall().is_ai_generated).toBe(true));

    await choose(user, "AI 생성", "출처: 전체");
    // Back to omitted — `false` here would silently mean "manual only".
    await waitFor(() => expect(lastCall().is_ai_generated).toBeUndefined());
    expect(screen.getByTestId("loc").textContent).not.toContain("is_ai_generated=true");
  });

  it("resets to the first page so results cannot be paged past", async () => {
    const user = userEvent.setup();
    renderPage();
    await waitFor(() => expect(listQuizzes).toHaveBeenCalled());

    await choose(user, "출처: 전체", "AI 생성");
    // Same guarantee the other filters give: offset returns to 0.
    await waitFor(() => expect(lastCall().offset).toBe(0));
  });

  it("narrows alongside the existing filters rather than replacing them", async () => {
    const user = userEvent.setup();
    renderPage();
    await waitFor(() => expect(listQuizzes).toHaveBeenCalled());

    await choose(user, "급수: 전체", "2급");
    await choose(user, "출처: 전체", "AI 생성");

    await waitFor(() => {
      const call = lastCall();
      expect(call.level).toBe("2");
      expect(call.is_ai_generated).toBe(true);
    });
  });

  it("sits with the other filters in the one toolbar", async () => {
    renderPage();
    await waitFor(() => expect(listQuizzes).toHaveBeenCalled());
    // Four dropdowns in the shared flex row, so the new one inherits the same
    // gap and wrapping as the rest.
    expect(toolbar().querySelectorAll(".hgadm-select").length).toBe(4);
    expect(toolbar().querySelector(".hgadm-search")).not.toBeNull();
  });
});

describe("quiz preview", () => {
  it("renders the passage HTML sanitized, never as live markup", async () => {
    // content_html is often LLM-generated and is previewed in an admin session.
    listQuizzes.mockReset();
    listQuizzes.mockResolvedValue({
      items: [
        {
          quiz_id: "q_x",
          answer_format: "single_choice",
          material_kind: "table",
          topik_section: "reading",
          topik_question_type: null,
          is_ai_generated: true,
          image_url: null,
          prompt: "표를 보고 고르십시오.",
          prompt_translation: null,
          content_html:
            '<table><tr><td>가격</td></tr></table><img src=x onerror="window.__pwned=1"><script>window.__pwned=2</script>',
          level: 2,
          correct_choice: "1",
          choices: [
            { key: "1", text: "하나" },
            { key: "2", text: "둘" },
          ],
          blanks: [],
          hint: null,
          explanation: null,
          has_listening_audio: false,
          audio_duration_ms: 0,
          answer_max_length: null,
          answer_min_length: null,
          scoring_criteria: [],
          max_score: null,
        },
      ],
      total: 1,
      limit: 25,
      offset: 0,
    } as never);
    renderPage();
    await userEvent.click(await screen.findByText("표를 보고 고르십시오."));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("가격")).toBeInTheDocument();
    expect(dialog.querySelector("img")).toBeNull();
    expect(dialog.querySelector("script")).toBeNull();
    expect(dialog.innerHTML).not.toContain("onerror");
  });
});

describe("quiz editor body (PUT replaces the question wholesale)", () => {
  const base: AdminQuiz = {
    quiz_id: "q1",
    answer_format: "free_response",
    material_kind: "image",
    topik_section: "writing",
    topik_question_type: "writing_53",
    is_ai_generated: false,
    image_url: "https://cdn.example/chart.png",
    prompt: "그래프를 보고 쓰십시오.",
    prompt_translation: null,
    content_html: null,
    level: 4,
    correct_choice: null,
    choices: [],
    blanks: [],
    hint: null,
    explanation: null,
    has_listening_audio: false,
    audio_duration_ms: 0,
    answer_max_length: 300,
    answer_min_length: 200,
    scoring_criteria: ["내용", "구성"],
    max_score: 30,
  };

  it("round-trips image_url and answer_min_length, which an edit used to clear", () => {
    const body = draftToBody(draftFromQuiz(base));
    expect(body.image_url).toBe("https://cdn.example/chart.png");
    expect(body.answer_min_length).toBe(200);
    expect(body.answer_max_length).toBe(300);
    expect(body.material_kind).toBe("image");
  });

  it("offers the rubric fields for a short answer with an open blank", () => {
    const short = draftFromQuiz({
      ...base,
      answer_format: "short_answer",
      material_kind: "text",
      image_url: null,
      answer_max_length: null,
      answer_min_length: null,
      scoring_criteria: [],
      max_score: null,
      blanks: [{ label: "ㄱ", answer: "있으면" }],
    });
    expect(criteriaGraded(short)).toBe(false);
    const open = { ...short, blanks: [{ label: "ㄱ", answer: "" }] };
    expect(criteriaGraded(open)).toBe(true);
  });
});

describe("quiz image URL limit: AdminCreateQuizRequest image_url, 500", () => {
  it("keeps a long URL whole and blocks saving until it fits", async () => {
    const onSave = vi.fn();
    const start = draftFromQuiz({
      quiz_id: "q1",
      answer_format: "free_response",
      material_kind: "image",
      topik_section: "writing",
      topik_question_type: "writing_53",
      is_ai_generated: false,
      image_url: "",
      prompt: "그래프를 보고 쓰십시오.",
      prompt_translation: null,
      content_html: null,
      level: 4,
      correct_choice: null,
      choices: [],
      blanks: [],
      hint: null,
      explanation: null,
      has_listening_audio: false,
      audio_duration_ms: 0,
      answer_max_length: 300,
      answer_min_length: 200,
      scoring_criteria: ["내용"],
      max_score: 30,
    });
    function Harness() {
      const [draft, setDraft] = useState<QuizDraft | null>(start);
      return (
        <QuizEditor
          draft={draft}
          setDraft={setDraft}
          editingId="q1"
          savedKind="image"
          canWrite
          saving={false}
          onSave={onSave}
          onAudioUploaded={() => {}}
        />
      );
    }
    const router = createMemoryRouter([{ path: "/", element: <Harness /> }]);
    render(
      <QueryClientProvider client={new QueryClient()}>
        <ToastProvider>
          <RouterProvider router={router} />
        </ToastProvider>
      </QueryClientProvider>,
    );
    await expectTextLimit(screen.getByRole("textbox", { name: /^이미지 URL/ }), 500, {
      save: () => screen.getByRole("button", { name: "저장" }),
      trimmed: true, // draftToBody trims it
    });
    await userEvent.click(screen.getByRole("button", { name: "저장" }));
    expect(onSave.mock.calls[0][0].image_url).toBe("가".repeat(500));
  });
});

describe("QuizzesPage unsaved question draft", () => {
  it("asks before an edited draft is dismissed, and keeps it on 계속 편집", async () => {
    listQuizzes.mockResolvedValue({ items: [], total: 0, limit: 25, offset: 0 } as never);
    renderPage();
    await userEvent.click(await screen.findByRole("button", { name: "+ 문제 추가" }));
    await userEvent.type(screen.getByLabelText(/문제 지문/), "알맞은 것을 고르십시오.");
    await userEvent.keyboard("{Escape}");
    expect(await screen.findByText("저장하지 않은 변경이 있습니다")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "계속 편집" }));
    expect(screen.getByLabelText(/문제 지문/)).toHaveValue("알맞은 것을 고르십시오.");

    await userEvent.click(screen.getByRole("button", { name: "취소" }));
    await userEvent.click(await screen.findByRole("button", { name: "나가기" }));
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "문제 추가" })).toBeNull());
  });

  it("closes an untouched draft at once", async () => {
    listQuizzes.mockResolvedValue({ items: [], total: 0, limit: 25, offset: 0 } as never);
    renderPage();
    await userEvent.click(await screen.findByRole("button", { name: "+ 문제 추가" }));
    expect(screen.getByRole("dialog", { name: "문제 추가" })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "취소" }));
    expect(screen.queryByRole("dialog", { name: "문제 추가" })).toBeNull();
    expect(screen.queryByText("저장하지 않은 변경이 있습니다")).toBeNull();
  });
});

describe("search limit: q is at most 200 code points (API Query max_length)", () => {
  it("holds a longer query in the box, flagged, and never sends it", async () => {
    const user = userEvent.setup();
    renderPage();
    const box = await screen.findByPlaceholderText("문항·번역 검색");
    await user.click(box);
    await user.paste("가".repeat(201));
    await user.keyboard("{Enter}");
    await new Promise((r) => setTimeout(r, 450));
    expect(listQuizzes.mock.calls.some(([p]) => String((p as { q?: string })?.q ?? "").length > 200)).toBe(false);
    await expectTextLimit(box, 200);
  });
});

describe("QuizzesPage URL filters", () => {
  beforeEach(() => {
    listQuizzes.mockReset();
    listQuizzes.mockResolvedValue({ items: [], total: 0, limit: 25, offset: 0 } as never);
  });

  it("drops filter values the API would reject instead of erroring the list", async () => {
    renderPage("/quizzes?level=abc&answer_format=essay&topik_section=speaking&is_ai_generated=maybe");
    await waitFor(() => expect(listQuizzes).toHaveBeenCalled());
    const params = lastCall();
    expect(params.level).toBeUndefined();
    expect(params.answer_format).toBeUndefined();
    expect(params.topik_section).toBeUndefined();
    expect(params.is_ai_generated).toBeUndefined();
    expect(within(toolbar()).getByText("급수: 전체")).toBeInTheDocument();
  });

  it("keeps filter values the API accepts", async () => {
    renderPage("/quizzes?level=3&answer_format=short_answer&topik_section=reading&is_ai_generated=false");
    await waitFor(() => expect(listQuizzes).toHaveBeenCalled());
    expect(lastCall()).toMatchObject({
      level: "3",
      answer_format: "short_answer",
      topik_section: "reading",
      is_ai_generated: false,
    });
  });
});

describe("draftToBody after a format switch", () => {
  it("sends no writing fields for a multiple-choice question, even if the draft still holds them", async () => {
    const { emptyDraft } = await import("./quizzes/draft");
    const draft: QuizDraft = {
      ...emptyDraft(),
      answer_format: "single_choice",
      prompt: "질문",
      choices: [
        { key: "1", text: "가" },
        { key: "2", text: "나" },
      ],
      correct_choice: "1",
      // Left over from the question's free-response form, now hidden.
      answer_max_length: "300",
      answer_min_length: "10",
      scoring_criteria: "내용\n구성",
      max_score: "10",
    };
    expect(draftToBody(draft)).toMatchObject({
      answer_max_length: null,
      answer_min_length: null,
      scoring_criteria: null,
      max_score: null,
    });
  });

  it("keeps the writing fields for a free-response question", async () => {
    const { emptyDraft } = await import("./quizzes/draft");
    const body = draftToBody({
      ...emptyDraft(),
      answer_format: "free_response",
      prompt: "쓰세요",
      answer_max_length: "300",
      scoring_criteria: "내용",
      max_score: "10",
    });
    expect(body).toMatchObject({ answer_max_length: 300, scoring_criteria: ["내용"], max_score: 10 });
  });
});
