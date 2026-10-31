import { beforeEach, describe, expect, it, vi } from "vitest";
import { adminApi, type AdminLecture } from "../api";
import { listSeriesLessons } from "./seriesLessons";

vi.mock("../api", async () => {
  const actual = await vi.importActual<typeof import("../api")>("../api");
  return { ...actual, adminApi: { ...actual.adminApi, listLectures: vi.fn() } };
});

const list = vi.mocked(adminApi.listLectures);

function page(items: string[], total: number, pageNo = 1) {
  return { items: items.map((id) => ({ lecture_id: id }) as AdminLecture), total, page: pageNo, page_size: 100 };
}

beforeEach(() => list.mockReset());

describe("listSeriesLessons", () => {
  it("makes one request for a series that fits one page", async () => {
    list.mockResolvedValue(page(["a", "b"], 2));
    const result = await listSeriesLessons({ series_id: "ser_1" });
    expect(result.items.map((l) => l.lecture_id)).toEqual(["a", "b"]);
    expect(list).toHaveBeenCalledTimes(1);
    expect(list).toHaveBeenCalledWith({ series_id: "ser_1", page: 1, page_size: 100 });
  });

  it("stops early when lessons disappear while it reads", async () => {
    list.mockResolvedValueOnce(page(["a"], 3)).mockResolvedValue(page([], 1, 2));
    const result = await listSeriesLessons({ series_id: "ser_1" });
    expect(result.items).toHaveLength(1);
    expect(list).toHaveBeenCalledTimes(2);
  });
});
