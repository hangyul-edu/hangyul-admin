/**
 * A lecture's workspace shows one step at a time — 기본 정보, 영상,
 * 체크포인트 — as tabs that carry each step's progress, with the open tab in
 * the URL so a reload or a shared link lands on the same step.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Link, MemoryRouter, Route, RouterProvider, Routes, createMemoryRouter, useLocation } from "react-router-dom";
import { adminApi, type AdminLectureDetail } from "../api";
import { ApiError } from "../../lib/http";
import { LectureWorkspacePage } from "./LectureWorkspace";

vi.mock("../auth", () => ({ useAdminAuth: () => ({ can: () => true }) }));
/** Unmounts of the stand-in video panel: a real one would stop its upload then. */
const panel = vi.hoisted(() => ({ unmounts: 0 }));
vi.mock("./lectures/LectureVideoPanel", async () => {
  const { useEffect } = await import("react");
  return {
    LectureVideoPanel: ({ onUploadingChange }: { onUploadingChange?: (uploading: boolean) => void }) => {
      useEffect(
        () => () => {
          panel.unmounts += 1;
        },
        [],
      );
      return (
        <div>
          video-panel
          <button onClick={() => onUploadingChange?.(true)}>start-upload</button>
          <button onClick={() => onUploadingChange?.(false)}>end-upload</button>
        </div>
      );
    },
  };
});
vi.mock("./lectures/CheckpointEditor", () => ({ CheckpointEditor: () => <div>checkpoint-editor</div> }));
vi.mock("./lectures/LectureFormModal", () => ({
  LectureFormModal: ({ onSaved }: { onSaved: () => void }) => <button onClick={onSaved}>save-form</button>,
}));
vi.mock("../api", async () => {
  const actual = await vi.importActual<typeof import("../api")>("../api");
  return {
    ...actual,
    adminApi: { ...actual.adminApi, getLecture: vi.fn(), listLectures: vi.fn(), listCourses: vi.fn() },
  };
});

const LECTURE: AdminLectureDetail = {
  lecture_id: "lec_1",
  track_id: "track_conversation",
  course_id: "crs_1",
  series_id: "ser_1",
  series_title: "KOREAN SURVIVAL KIT",
  course_title: "Speak Korean Instantly",
  title: "인사하기",
  kind: "video",
  duration_seconds: 300,
  thumbnail_url: null,
  access: "free",
  sequence: 1,
  topik_question_type: null,
  video_status: "ready",
  checkpoint_count: 2,
  description: "",
  translations: [],
  series_position: 1,
  series_lecture_count: 1,
};

function Where() {
  const { search } = useLocation();
  return <output aria-label="search">{search}</output>;
}

function renderAt(url: string, lecture: AdminLectureDetail = LECTURE) {
  vi.mocked(adminApi.getLecture).mockResolvedValue(lecture);
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  // The data router, as in the app: the upload's leave guard needs it.
  const router = createMemoryRouter(
    [
      {
        path: "/lectures/:lectureId",
        element: (
          <>
            <LectureWorkspacePage />
            <Where />
            <Link to="/lectures">강의 목록</Link>
          </>
        ),
      },
      { path: "/lectures", element: <h1>강의 목록 화면</h1> },
    ],
    { initialEntries: [url] },
  );
  const view = render(
    <QueryClientProvider client={qc}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return { ...view, qc };
}

beforeEach(() => {
  panel.unmounts = 0;
  vi.mocked(adminApi.getLecture).mockReset();
  vi.mocked(adminApi.listLectures).mockReset();
  vi.mocked(adminApi.listCourses).mockResolvedValue({ items: [] } as never);
});

describe("LectureWorkspacePage", () => {
  it("shows one step at a time, switching from the tabs", async () => {
    renderAt("/lectures/lec_1?tab=info");
    expect(await screen.findByRole("tab", { name: /기본 정보/, selected: true })).toBeInTheDocument();
    // Its place in the series as the app lists it, never a typed number.
    expect(screen.getByText("시리즈 안 순서")).toBeInTheDocument();
    expect(screen.getByText(/1번째 \/ 1개/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "순서 바꾸기 →" })).toHaveAttribute(
      "href",
      "/lectures?course_id=crs_1&series_id=ser_1",
    );
    // Where the lesson lives, by name.
    expect(screen.getByText("Speak Korean Instantly")).toBeInTheDocument();
    expect(screen.getByText("KOREAN SURVIVAL KIT")).toBeInTheDocument();
    expect(screen.queryByText("video-panel")).toBeNull();
    expect(screen.queryByText("checkpoint-editor")).toBeNull();

    await userEvent.click(screen.getByRole("tab", { name: /영상/ }));
    expect(screen.getByText("video-panel")).toBeInTheDocument();
    expect(screen.queryByText("시리즈 안 순서")).toBeNull();
    expect(screen.getByLabelText("search")).toHaveTextContent("?tab=video");

    await userEvent.click(screen.getByRole("button", { name: /다음: 체크포인트 설정/ }));
    expect(screen.getByText("checkpoint-editor")).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: /체크포인트 2개/, selected: true })).toBeInTheDocument();
  });

  it("moves between tabs with the arrow keys", async () => {
    renderAt("/lectures/lec_1?tab=info");
    (await screen.findByRole("tab", { name: /기본 정보/ })).focus();
    await userEvent.keyboard("{ArrowRight}");
    expect(screen.getByRole("tab", { name: /영상/ })).toHaveFocus();
    expect(screen.getByText("video-panel")).toBeInTheDocument();
    await userEvent.keyboard("{ArrowLeft}{ArrowLeft}");
    expect(screen.getByRole("tab", { name: /체크포인트/ })).toHaveAttribute("aria-selected", "true");
  });

  it("opens on the step that needs work", async () => {
    renderAt("/lectures/lec_1");
    expect(await screen.findByText("checkpoint-editor")).toBeInTheDocument();
  });

  it("opens on the video until it is ready", async () => {
    renderAt("/lectures/lec_1", { ...LECTURE, video_status: null, checkpoint_count: 0 });
    expect(await screen.findByText("video-panel")).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: /체크포인트 영상 준비 후/ })).toHaveAttribute("aria-selected", "false");
  });
});

describe("LectureWorkspacePage upload across tabs", () => {
  it("keeps the video panel, and its upload, mounted while another tab is open", async () => {
    renderAt("/lectures/lec_1?tab=video");
    await userEvent.click(await screen.findByRole("button", { name: "start-upload" }));
    await userEvent.click(screen.getByRole("tab", { name: /체크포인트/ }));
    expect(screen.getByText("checkpoint-editor")).toBeInTheDocument();
    expect(panel.unmounts).toBe(0);
    // Hidden meanwhile, so only the open tab is shown.
    expect(screen.getByText("video-panel").closest("section")).not.toBeVisible();

    await userEvent.click(screen.getByRole("tab", { name: /영상/ }));
    expect(screen.getByText("video-panel").closest("section")).toBeVisible();
    expect(panel.unmounts).toBe(0);

    // Once the upload ends, the panel goes with its tab as before.
    await userEvent.click(screen.getByRole("tab", { name: /기본 정보/ }));
    await userEvent.click(screen.getByRole("button", { name: "end-upload", hidden: true }));
    expect(panel.unmounts).toBe(1);
    expect(screen.queryByText("video-panel")).toBeNull();
  });
});

describe("LectureWorkspacePage leaving during an upload", () => {
  it("asks before leaving the lecture while a video uploads, but not for a tab switch", async () => {
    renderAt("/lectures/lec_1?tab=video");
    await userEvent.click(await screen.findByRole("button", { name: "start-upload" }));
    await userEvent.click(screen.getByRole("tab", { name: /체크포인트/ }));
    expect(screen.queryByText("영상을 올리는 중입니다")).toBeNull();

    await userEvent.click(screen.getByRole("link", { name: "강의 목록" }));
    expect(screen.getByText("영상을 올리는 중입니다")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "계속 올리기" }));
    expect(panel.unmounts).toBe(0);
    expect(screen.queryByText("강의 목록 화면")).toBeNull();

    await userEvent.click(screen.getByRole("link", { name: "강의 목록" }));
    await userEvent.click(screen.getByRole("button", { name: "중단하고 나가기" }));
    expect(await screen.findByText("강의 목록 화면")).toBeInTheDocument();
    expect(panel.unmounts).toBe(1);
  });

  it("lets the page go at once when nothing is uploading", async () => {
    renderAt("/lectures/lec_1?tab=video");
    await screen.findByRole("button", { name: "start-upload" });
    await userEvent.click(screen.getByRole("link", { name: "강의 목록" }));
    expect(await screen.findByText("강의 목록 화면")).toBeInTheDocument();
  });
});

describe("LectureWorkspacePage requests", () => {
  it("reads the lecture and its place in the series from the detail endpoint alone", async () => {
    renderAt("/lectures/lec_1?tab=info", { ...LECTURE, series_position: 3, series_lecture_count: 7 });
    expect(await screen.findByText(/3번째 \/ 7개/)).toBeInTheDocument();
    expect(adminApi.getLecture).toHaveBeenCalledTimes(1);
    expect(adminApi.getLecture).toHaveBeenCalledWith("lec_1");
    // Neither the lecture nor its series is looked up through the list.
    expect(adminApi.listLectures).not.toHaveBeenCalled();
  });

  it("shows no position for a lecture outside any series", async () => {
    renderAt("/lectures/lec_1?tab=info", {
      ...LECTURE,
      series_id: null,
      series_title: null,
      series_position: null,
      series_lecture_count: null,
    });
    await screen.findByRole("tab", { name: /기본 정보/ });
    expect(screen.queryByText(/번째/)).toBeNull();
    expect(screen.getByText(/시리즈가 없어요/)).toBeInTheDocument();
  });

  it("refetches the detail — and so the position — when a reorder invalidates the lecture", async () => {
    const { qc } = renderAt("/lectures/lec_1?tab=info", { ...LECTURE, series_position: 1, series_lecture_count: 2 });
    expect(await screen.findByText(/1번째 \/ 2개/)).toBeInTheDocument();
    vi.mocked(adminApi.getLecture).mockResolvedValue({ ...LECTURE, series_position: 2, series_lecture_count: 2 });
    // What LessonOrder and the lecture list's reorder do after saving an order
    // (useReorder's alsoRefresh): the prefix of every open workspace's key.
    await qc.invalidateQueries({ queryKey: ["admin", "lecture"] });
    expect(await screen.findByText(/2번째 \/ 2개/)).toBeInTheDocument();
    expect(adminApi.getLecture).toHaveBeenCalledTimes(2);
    expect(adminApi.listLectures).not.toHaveBeenCalled();
  });

  it("keeps the cached lecture on screen when a background refetch fails", async () => {
    const { qc } = renderAt("/lectures/lec_1?tab=video");
    expect(await screen.findByText("video-panel")).toBeInTheDocument();
    vi.mocked(adminApi.getLecture).mockRejectedValue(new Error("network down"));
    await qc.invalidateQueries({ queryKey: ["admin", "lecture"] });
    await waitFor(() => expect(adminApi.getLecture).toHaveBeenCalledTimes(2));
    expect(screen.getByText("video-panel")).toBeInTheDocument();
    expect(screen.queryByText("network down")).toBeNull();
    expect(panel.unmounts).toBe(0);
  });

  it("says the lecture is missing on a 404", async () => {
    vi.mocked(adminApi.getLecture).mockRejectedValue(
      new ApiError(404, "not_found", "Unknown lecture_id 'lec_gone'.", { reason: "lecture_not_found" }),
    );
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={["/lectures/lec_gone"]}>
          <Routes>
            <Route path="/lectures/:lectureId" element={<LectureWorkspacePage />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );
    expect(await screen.findByText("강의를 찾을 수 없습니다.")).toBeInTheDocument();
    await waitFor(() => expect(adminApi.getLecture).toHaveBeenCalledWith("lec_gone"));
  });
});

describe("LectureWorkspacePage back link", () => {
  it("returns to the list as it was filtered when the lecture was opened", async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    vi.mocked(adminApi.getLecture).mockResolvedValue(LECTURE);
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter
          initialEntries={[
            { pathname: `/lectures/${LECTURE.lecture_id}`, state: { listSearch: "?course_id=crs_1&q=인사" } },
          ]}
        >
          <Routes>
            <Route path="/lectures/:lectureId" element={<LectureWorkspacePage />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );
    const back = await screen.findByRole("link", { name: /강의·영상 관리/ });
    expect(back).toHaveAttribute("href", "/lectures?course_id=crs_1&q=인사");
  });

  it("without that, returns to the lecture's own series (which leads back to its course)", async () => {
    renderAt(`/lectures/${LECTURE.lecture_id}`);
    const back = await screen.findByRole("link", { name: /강의·영상 관리/ });
    expect(back).toHaveAttribute("href", "/lectures?course_id=crs_1&series_id=ser_1");
  });
});

describe("LectureWorkspacePage info", () => {
  it("names a TOPIK lecture's question type rather than printing its code", async () => {
    renderAt("/lectures/lec_1?tab=info", {
      ...LECTURE,
      track_id: "track_topik",
      topik_question_type: "reading_01",
    });
    await screen.findByText("TOPIK 문제 유형");
    expect(document.body.textContent).not.toContain("reading_01");
  });

  it("refreshes the series cards after a save, which may have moved the lecture", async () => {
    const { qc } = renderAt("/lectures/lec_1?tab=info");
    const invalidate = vi.spyOn(qc, "invalidateQueries");

    await userEvent.click(await screen.findByRole("button", { name: "수정" }));
    await userEvent.click(screen.getByRole("button", { name: "save-form" }));

    expect(invalidate).toHaveBeenCalledWith({ queryKey: ["admin", "series"] });
  });
});
