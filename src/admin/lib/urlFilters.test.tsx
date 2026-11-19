import { describe, expect, it } from "vitest";
import { renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { MemoryRouter } from "react-router-dom";
import { useUrlFilters } from "./urlFilters";
import { isoDate } from "./learning";

function filtersAt(url: string) {
  const wrapper = ({ children }: { children: ReactNode }) => (
    <MemoryRouter initialEntries={[url]}>{children}</MemoryRouter>
  );
  return renderHook(() => useUrlFilters(), { wrapper }).result.current;
}

describe("useUrlFilters().oneOf", () => {
  it("keeps a value the API accepts, numbers compared as text", () => {
    const f = filtersAt("/?level=3&kind=assembly");
    expect(f.oneOf("level", [1, 2, 3])).toBe("3");
    expect(f.oneOf("kind", ["assembly", "customization"])).toBe("assembly");
  });

  it("reads anything else, or nothing, as the fallback", () => {
    const f = filtersAt("/?level=abc&big=7&kind=");
    expect(f.oneOf("level", [1, 2, 3])).toBe("");
    expect(f.oneOf("big", [1, 2, 3], "1")).toBe("1");
    expect(f.oneOf("kind", ["assembly"], "assembly")).toBe("assembly");
    expect(f.oneOf("missing", ["a"], "a")).toBe("a");
  });
});

describe("isoDate", () => {
  it("passes only real YYYY-MM-DD calendar dates", () => {
    expect(isoDate("2026-02-28")).toBe("2026-02-28");
    expect(isoDate("2026-02-30")).toBeUndefined();
    expect(isoDate("2026-2-3")).toBeUndefined();
    expect(isoDate("yesterday")).toBeUndefined();
    expect(isoDate("")).toBeUndefined();
  });
});
