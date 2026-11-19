import { describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, useLocation } from "react-router-dom";

// The picker's "today" is the portal's one KST today (lib/format adminToday),
// not a private copy that could drift from it.
vi.mock("../lib/format", async () => {
  const actual = await vi.importActual<typeof import("../lib/format")>("../lib/format");
  return { ...actual, adminToday: () => "2026-03-10" };
});

import { PeriodPicker } from "./insights";

function Loc() {
  return <div data-testid="loc">{useLocation().search}</div>;
}

describe("PeriodPicker", () => {
  it("anchors its presets on the admin's KST today", async () => {
    const user = userEvent.setup();
    render(
      <MemoryRouter>
        <PeriodPicker />
        <Loc />
      </MemoryRouter>,
    );
    // The default 28 days ends on today.
    expect(screen.getByText(/2026\.02\.11 – 2026\.03\.10/)).toBeInTheDocument();
    await user.click(screen.getByRole("radio", { name: "최근 7일" }));
    await waitFor(() => {
      const params = new URLSearchParams(screen.getByTestId("loc").textContent ?? "");
      expect(params.get("current_start")).toBe("2026-03-04");
      expect(params.get("current_end")).toBe("2026-03-10");
      expect(params.get("comparison_end")).toBe("2026-03-03");
      expect(params.get("comparison_start")).toBe("2026-02-25");
    });
  });
});
