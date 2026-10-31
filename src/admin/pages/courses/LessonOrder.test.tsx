/**
 * The order of a long series. The API pages lectures at 100; every lesson past
 * that still has to be listed and movable, here and in the lecture list.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, render, renderHook, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { ToastProvider } from "../../../hooks/ToastProvider";
import { adminApi, type AdminLecture, type AdminSeries } from "../../api";
import { useLectureList } from "../lectures/useLectures";
import { LessonOrder } from "./LessonOrder";

vi.mock("../../api", async () => {
  const actual = await vi.importActual<typeof import("../../api")>("../../api");
  return {
    ...actual,
    adminApi: {
      ...actual.adminApi,
      listCourses: vi.fn(),
      listSeries: vi.fn(),
      listLectures: vi.fn(),
      reorderSeriesLectures: vi.fn(),
    },
  };
});

const ALL = Array.from({ length: 150 }, (_, i) => ({
  lecture_id: `lec_${i + 1}`,
  title: `Lesson ${i + 1}`,
})) as AdminLecture[];
const IDS = ALL.map((l) => l.lecture_id);

function wrapper({ children }: { children: ReactNode }) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return (
    <QueryClientProvider client={qc}>
      <ToastProvider>{children}</ToastProvider>
    </QueryClientProvider>
  );
}

beforeEach(() => {
  vi.mocked(adminApi.listCourses).mockReset().mockResolvedValue({ items: [] });
  vi.mocked(adminApi.listSeries).mockReset().mockResolvedValue({ items: [] });
  vi.mocked(adminApi.listLectures)
    .mockReset()
    .mockImplementation(async ({ page = 1, page_size = 25 }) => {
      const start = (Number(page) - 1) * Number(page_size);
      return {
        items: ALL.slice(start, start + Number(page_size)),
        total: ALL.length,
        page: Number(page),
        page_size: Number(page_size),
      };
    });
  vi.mocked(adminApi.reorderSeriesLectures).mockReset().mockResolvedValue({ items: [] });
});

describe("a series longer than one API page", () => {
  it("lists every lesson, and moves the one past the page", async () => {
    render(<LessonOrder series={{ series_id: "ser_1", title: "Long" } as AdminSeries} canWrite />, { wrapper });
    const list = await screen.findByRole("list", { name: "‘Long’ 강의 순서" });
    expect(within(list).getAllByRole("listitem")).toHaveLength(150);

    const row = within(list).getByText("Lesson 101").closest("li") as HTMLElement;
    await userEvent.click(within(row).getByRole("button", { name: /위로/ }));
    await waitFor(() => expect(adminApi.reorderSeriesLectures).toHaveBeenCalledTimes(1));
    const [, sent] = vi.mocked(adminApi.reorderSeriesLectures).mock.calls[0];
    expect(sent).toHaveLength(150);
    expect(sent.slice(99, 101)).toEqual(["lec_101", "lec_100"]);
  });

  it("is listed whole in the lecture list's order view", async () => {
    const filters = { q: "", track: "", courseId: "crs_1", seriesId: "ser_1", access: "", page: 1 };
    const { result } = renderHook(() => useLectureList(filters), { wrapper });
    await waitFor(() => expect(result.current.lectureIds).toEqual(IDS));

    act(() => result.current.reorder.move(result.current.lectureIds, "lec_150", -1));
    await waitFor(() => expect(adminApi.reorderSeriesLectures).toHaveBeenCalledTimes(1));
    expect(vi.mocked(adminApi.reorderSeriesLectures).mock.calls[0][1].slice(-2)).toEqual(["lec_150", "lec_149"]);
  });
});
