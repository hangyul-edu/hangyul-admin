/**
 * The series cards count their lessons, and the course page reads them from
 * cache: a lecture added, moved or deleted has to refresh them as well.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { ToastProvider } from "../../../hooks/ToastProvider";
import { adminApi, type AdminLecture } from "../../api";
import { useDeleteLecture } from "./useLectures";

vi.mock("../../api", async () => {
  const actual = await vi.importActual<typeof import("../../api")>("../../api");
  return { ...actual, adminApi: { ...actual.adminApi, deleteLecture: vi.fn() } };
});

beforeEach(() => {
  vi.mocked(adminApi.deleteLecture).mockReset().mockResolvedValue(undefined);
});

describe("useDeleteLecture", () => {
  it("refreshes the series whose count just changed", async () => {
    const qc = new QueryClient();
    qc.setQueryData(["admin", "series", "crs_1"], { items: [] });
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={qc}>
        <ToastProvider>{children}</ToastProvider>
      </QueryClientProvider>
    );
    const { result } = renderHook(() => useDeleteLecture(() => {}), { wrapper });
    act(() => result.current.mutate({ lecture_id: "lec_1" } as AdminLecture));
    await waitFor(() => expect(qc.getQueryState(["admin", "series", "crs_1"])?.isInvalidated).toBe(true));
  });
});
