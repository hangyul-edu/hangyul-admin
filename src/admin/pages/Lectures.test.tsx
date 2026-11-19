/**
 * The lesson list orders lessons only where an order exists: one series,
 * shown whole. Any other view is a search and offers no order controls.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, RouterProvider, createMemoryRouter, useLocation } from "react-router-dom";
import { ToastProvider } from "../../hooks/ToastProvider";
import { adminApi, type AdminLecture } from "../api";
import { LecturesPage } from "./Lectures";
import { expectTextLimit } from "../../test/expectTextLimit";

vi.mock("../auth", () => ({ useAdminAuth: () => ({ can: () => true }) }));
vi.mock("../api", async () => {
  const actual = await vi.importActual<typeof import("../api")>("../api");
  return {
    ...actual,
    adminApi: {
      ...actual.adminApi,
      listCourses: vi.fn(),
      listSeries: vi.fn(),
      listLectures: vi.fn(),
      reorderSeriesLectures: vi.fn(),
      createLecture: vi.fn(),
    },
  };
});

const lesson = (id: string, title: string, extra: Partial<AdminLecture> = {}): AdminLecture => ({
  lecture_id: id,
  track_id: "track_conversation",
  course_id: "crs_1",
  series_id: "ser_kit",
  series_title: "KOREAN SURVIVAL KIT",
  course_title: "Speak Korean Instantly",
  title,
  description: "",
  kind: "video",
  duration_seconds: 210,
  thumbnail_url: null,
  access: "free",
  sequence: 1,
  topik_question_type: null,
  video_status: "ready",
  checkpoint_count: 0,
  translations: [],
  ...extra,
});

const L1 = lesson("l1", "1-1 Greetings", { translations: [{ locale: "ko", title: "1-1 인사", description: "" }] });
const L2 = lesson("l2", "1-2 Introductions");

function renderAt(url: string) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <ToastProvider>
        <MemoryRouter initialEntries={[url]}>
          <LecturesPage />
        </MemoryRouter>
      </ToastProvider>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  vi.mocked(adminApi.listCourses).mockResolvedValue({ items: [] });
  vi.mocked(adminApi.listSeries).mockResolvedValue({
    items: [
      {
        series_id: "ser_kit",
        course_id: "crs_1",
        title: "KOREAN SURVIVAL KIT",
        description: "",
        thumbnail_url: null,
        level: null,
        sequence: 1,
        lecture_count: 2,
        translations: [],
      },
    ],
  });
  vi.mocked(adminApi.listLectures)
    .mockReset()
    .mockResolvedValue({ items: [L1, L2], total: 2, page: 1, page_size: 25 });
  vi.mocked(adminApi.reorderSeriesLectures)
    .mockReset()
    .mockResolvedValue({ items: [L2, L1] });
});

describe("LecturesPage order", () => {
  it("offers no order controls on the whole catalogue", async () => {
    renderAt("/lectures");
    await screen.findByText("1-1 Greetings");
    expect(screen.queryByRole("button", { name: /위로 이동/ })).toBeNull();
    expect(screen.getByRole("note")).toHaveTextContent(/코스와 시리즈를 고르면/);
    // The Korean title reads under the English one.
    expect(screen.getByText("1-1 인사")).toBeInTheDocument();
    // English titles: no stand-in warning.
    expect(screen.queryByText("영어 제목 필요")).toBeNull();
  });

  it("orders one series' lessons as the app lists them", async () => {
    renderAt("/lectures?course_id=crs_1&series_id=ser_kit");
    await screen.findByText("1-2 Introductions");
    expect(adminApi.listLectures).toHaveBeenLastCalledWith(
      expect.objectContaining({ series_id: "ser_kit", page: 1, page_size: 100 }),
    );
    expect(screen.getByLabelText("1번째")).toBeInTheDocument();
    expect(screen.getByLabelText("2번째")).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "1-2 Introductions 위로 이동" }));
    await waitFor(() => expect(adminApi.reorderSeriesLectures).toHaveBeenCalledWith("ser_kit", ["l2", "l1"]));
  });

  it("explains that a narrowed series view cannot be reordered", async () => {
    renderAt("/lectures?course_id=crs_1&series_id=ser_kit&access=free");
    await screen.findByText("1-1 Greetings");
    expect(screen.queryByRole("button", { name: /위로 이동/ })).toBeNull();
    expect(screen.getByRole("note")).toHaveTextContent(/필터를 비우세요/);
  });
});

describe("LecturesPage back to the course", () => {
  it("opened for a course's series, links back to that course's series list", async () => {
    // Regression: 코스 관리 → 시리즈 → "강의 N개 보기" landed here with no way back.
    vi.mocked(adminApi.listCourses).mockResolvedValue({
      items: [{ course_id: "crs_1", title: "Speak Korean Instantly" }],
    } as never);
    renderAt("/lectures?course_id=crs_1&series_id=ser_1");
    const back = await screen.findByRole("link", { name: /Speak Korean Instantly 시리즈 목록/ });
    expect(back).toHaveAttribute("href", "/courses?course_id=crs_1");
  });

  it("shows no course back link on the unfiltered list", async () => {
    renderAt("/lectures");
    await screen.findByText("강의·영상 관리");
    expect(screen.queryByRole("link", { name: /시리즈 목록/ })).toBeNull();
  });
});

describe("LecturesPage add", () => {
  it("opens the new lecture's workspace after 만들고 영상 올리기", async () => {
    // Regression: the form's unsaved-changes guard held the navigation sent
    // from its onSaved, and dropped it when the form closed.
    vi.mocked(adminApi.listCourses).mockResolvedValue({
      items: [{ course_id: "crs_1", track_id: "track_conversation", title: "Speak Korean Instantly" }],
    } as never);
    vi.mocked(adminApi.createLecture).mockResolvedValue(lesson("lec_new", "Hello"));
    function Workspace() {
      return <div>workspace {useLocation().pathname}</div>;
    }
    const router = createMemoryRouter(
      [
        { path: "/lectures", element: <LecturesPage /> },
        { path: "/lectures/:id", element: <Workspace /> },
      ],
      { initialEntries: ["/lectures?course_id=crs_1&series_id=ser_kit"] },
    );
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <ToastProvider>
          <RouterProvider router={router} />
        </ToastProvider>
      </QueryClientProvider>,
    );
    await screen.findByText("1-1 Greetings");
    await userEvent.click(screen.getByRole("button", { name: "+ 강의 추가" }));
    await userEvent.type(await screen.findByLabelText(/강의 제목 · 영어/), "Hello");
    await userEvent.click(screen.getByRole("button", { name: "만들고 영상 올리기" }));

    expect(await screen.findByText("workspace /lectures/lec_new")).toBeInTheDocument();
    expect(router.state.location.state).toEqual({ listSearch: "?course_id=crs_1&series_id=ser_kit" });
    expect(screen.queryByText("저장하지 않은 변경이 있습니다")).toBeNull();
  });
});

describe("search limit: q is at most 200 code points (API Query max_length)", () => {
  it("holds a longer query in the box, flagged, and never sends it", async () => {
    const user = userEvent.setup();
    renderAt("/lectures");
    const box = await screen.findByPlaceholderText("강의 제목 검색");
    await user.click(box);
    await user.paste("가".repeat(201));
    await user.keyboard("{Enter}");
    await new Promise((r) => setTimeout(r, 450));
    expect(
      vi.mocked(adminApi.listLectures).mock.calls.some(([p]) => String((p as { q?: string })?.q ?? "").length > 200),
    ).toBe(false);
    await expectTextLimit(box, 200);
  });
});
