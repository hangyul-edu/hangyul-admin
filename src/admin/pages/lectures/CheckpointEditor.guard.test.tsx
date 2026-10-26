/**
 * The checkpoint draft keeps unsaved edits safe.
 *
 * Dirty = the draft differs from what it opened with (a new checkpoint at the
 * preview's time, or an existing one). Closing the panel, opening another
 * checkpoint over it, switching tab (a URL change) and leaving the page all
 * ask first; a clean draft closes at once. A successful save closes the
 * draft; a failed save keeps the edits and the guard.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Link, RouterProvider, createMemoryRouter, useLocation } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ToastProvider } from "../../../hooks/ToastProvider";
import { adminApi, type AdminCheckpoint, type AdminLecture } from "../../api";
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
      listQuizzes: vi.fn(),
    },
  };
});

const LECTURE: AdminLecture = {
  lecture_id: "lec_1",
  track_id: "track_conversation",
  course_id: "crs_1",
  series_id: "ser_1",
  series_title: "시리즈 1",
  course_title: "코스 1",
  title: "인사하기",
  kind: "video",
  duration_seconds: 300,
  thumbnail_url: null,
  access: "free",
  sequence: 1,
  topik_question_type: null,
  video_status: "ready",
  checkpoint_count: 1,
  description: "",
  translations: [],
};

const SPEAKING: AdminCheckpoint = {
  checkpoint_id: "cp_1",
  lecture_id: "lec_1",
  interaction_type: "speaking_exercise",
  at_second: 75,
  sentence_id: "sen_hello_01",
  quiz_id: null,
  content_label: "반갑습니다",
  content_detail: "Nice to meet you.",
  content_archived: false,
  needs_review: false,
  out_of_range: false,
};

function Where() {
  const { pathname, search } = useLocation();
  return <div data-testid="where">{pathname + search}</div>;
}

// The data router (as in the app): the workspace at its checkpoints tab, a
// link standing in for the sidebar, and the info tab reached by a URL change.
function renderEditor() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const router = createMemoryRouter(
    [
      {
        path: "/lectures/:lectureId",
        element: (
          <>
            <nav aria-label="사이드바">
              <Link to="/users">사용자</Link>
            </nav>
            <CheckpointEditor lecture={LECTURE} canWrite />
            <Where />
          </>
        ),
      },
      {
        path: "/users",
        element: (
          <>
            <h1>사용자 목록</h1>
            <Where />
          </>
        ),
      },
    ],
    { initialEntries: ["/lectures/lec_1?tab=checkpoints"] },
  );
  render(
    <QueryClientProvider client={qc}>
      <ToastProvider>
        <RouterProvider router={router} />
      </ToastProvider>
    </QueryClientProvider>,
  );
  return router;
}

const panel = () => screen.queryByLabelText("체크포인트 편집");
const prompts = () => screen.queryAllByText("저장하지 않은 변경이 있습니다");
const korean = () => screen.getByLabelText("따라 말할 한국어 문장");
const stay = () => userEvent.click(screen.getByRole("button", { name: "계속 편집" }));
const leave = () => userEvent.click(screen.getByRole("button", { name: "나가기" }));

/** Open a new draft at the preview's current time. */
async function openDraft() {
  const router = renderEditor();
  await waitFor(() => expect(document.querySelector("video")).not.toBeNull());
  await userEvent.click(screen.getByRole("button", { name: /회화 문장 추가/ }));
  expect(panel()).toBeInTheDocument();
  return router;
}

beforeEach(() => {
  vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {});
  vi.spyOn(HTMLMediaElement.prototype, "play").mockImplementation(() => Promise.resolve());
  vi.mocked(adminApi.listCheckpoints)
    .mockReset()
    .mockResolvedValue({ lecture_id: "lec_1", video_id: "vid_1", duration_seconds: 300, items: [SPEAKING] });
  vi.mocked(adminApi.previewLectureVideo).mockReset().mockResolvedValue({
    video_id: "vid_1",
    url: "http://127.0.0.1:8000/media/lecture-videos/v.mp4",
    duration_seconds: 300,
    expires_at: "2026-10-01T00:00:00Z",
  });
  vi.mocked(adminApi.listSentences)
    .mockReset()
    .mockResolvedValue({ items: [], total: 0, page: 1, page_size: 10 } as never);
  vi.mocked(adminApi.listQuizzes)
    .mockReset()
    .mockResolvedValue({ items: [], total: 0, limit: 10, offset: 0 } as never);
  vi.mocked(adminApi.createCheckpoint).mockReset().mockResolvedValue(SPEAKING);
  vi.mocked(adminApi.replaceCheckpoint).mockReset().mockResolvedValue(SPEAKING);
});

describe("checkpoint draft guard", () => {
  it("asks before closing a dirty draft, and before opening another checkpoint over it", async () => {
    await openDraft();
    await userEvent.type(korean(), "감사합니다");

    await userEvent.click(screen.getByRole("button", { name: "닫기" }));
    expect(prompts()).toHaveLength(1);
    await stay();
    await waitFor(() => expect(prompts()).toHaveLength(0));
    expect(korean()).toHaveValue("감사합니다");

    await userEvent.click(screen.getByRole("button", { name: /1:15\.00 .*체크포인트/ }));
    expect(prompts()).toHaveLength(1);
    await stay();
    await waitFor(() => expect(prompts()).toHaveLength(0));
    expect(korean()).toHaveValue("감사합니다");
  });

  it("'계속 편집' keeps the draft open with the edit intact", async () => {
    await openDraft();
    await userEvent.type(korean(), "감사합니다");
    await userEvent.click(screen.getByRole("button", { name: "닫기" }));
    await stay();
    await waitFor(() => expect(prompts()).toHaveLength(0));
    expect(panel()).toBeInTheDocument();
    expect(korean()).toHaveValue("감사합니다");
  });

  it("'나가기' closes the draft and drops the edit", async () => {
    await openDraft();
    await userEvent.type(korean(), "감사합니다");
    await userEvent.click(screen.getByRole("button", { name: "닫기" }));
    await leave();
    await waitFor(() => expect(panel()).toBeNull());
    await userEvent.click(screen.getByRole("button", { name: /회화 문장 추가/ }));
    expect(korean()).toHaveValue("");
    expect(adminApi.createCheckpoint).not.toHaveBeenCalled();
  });

  it("closes a clean draft at once — typing and undoing it counts as clean", async () => {
    await openDraft();
    await userEvent.type(korean(), "가");
    await userEvent.type(korean(), "{Backspace}");
    await userEvent.click(screen.getByRole("button", { name: "닫기" }));
    expect(prompts()).toHaveLength(0);
    expect(panel()).toBeNull();
  });

  it("a successful save closes the draft: nothing asks afterwards", async () => {
    const router = await openDraft();
    await userEvent.type(korean(), "감사합니다");
    await userEvent.type(screen.getByLabelText("뜻 (영어)"), "Thank you.");
    await userEvent.click(screen.getByRole("button", { name: "저장" }));
    await waitFor(() => expect(adminApi.createCheckpoint).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(panel()).toBeNull());

    await userEvent.click(screen.getByRole("link", { name: "사용자" }));
    expect(await screen.findByText("사용자 목록")).toBeInTheDocument();
    expect(prompts()).toHaveLength(0);
    expect(router.state.location.pathname).toBe("/users");
  });

  it("a failed save keeps the edits and still asks", async () => {
    vi.mocked(adminApi.createCheckpoint).mockRejectedValue(new Error("저장에 실패했어요 (테스트)"));
    await openDraft();
    await userEvent.type(korean(), "감사합니다");
    await userEvent.type(screen.getByLabelText("뜻 (영어)"), "Thank you.");
    await userEvent.click(screen.getByRole("button", { name: "저장" }));
    expect(await screen.findByText("저장에 실패했어요 (테스트)")).toBeInTheDocument();
    expect(panel()).toBeInTheDocument();
    expect(korean()).toHaveValue("감사합니다");

    await userEvent.click(screen.getByRole("button", { name: "닫기" }));
    expect(prompts()).toHaveLength(1);
    await stay();
    expect(korean()).toHaveValue("감사합니다");
  });

  it("a tab switch (URL change) or a route change while the draft is dirty asks exactly once", async () => {
    const router = await openDraft();
    await userEvent.type(korean(), "감사합니다");

    void router.navigate("/lectures/lec_1?tab=info");
    await waitFor(() => expect(prompts()).toHaveLength(1));
    await stay();
    await waitFor(() => expect(prompts()).toHaveLength(0));
    expect(screen.getByTestId("where")).toHaveTextContent("/lectures/lec_1?tab=checkpoints");
    expect(korean()).toHaveValue("감사합니다");

    void router.navigate("/users");
    await waitFor(() => expect(prompts()).toHaveLength(1));
    await leave();
    expect(await screen.findByText("사용자 목록")).toBeInTheDocument();
    expect(prompts()).toHaveLength(0);
  });
});
