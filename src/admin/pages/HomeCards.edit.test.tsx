/**
 * Editing a banner: an emptied optional field is sent as null.
 *
 * The PATCH leaves omitted fields alone. The editor used to omit an emptied
 * date and fall back to clear_window, which only fired when BOTH dates were
 * empty — so removing just the end (or just the start) of a schedule was
 * reported as saved and changed nothing.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { RouterProvider, createMemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ToastProvider } from "../../hooks/ToastProvider";
import { adminApi, type AdminBanner } from "../api";
import { BannersPage } from "./HomeCards";
import { expectTextLimit } from "../../test/expectTextLimit";

vi.mock("../auth", () => ({
  useAdminAuth: () => ({ can: () => true }),
}));

vi.mock("../api", async () => {
  const actual = await vi.importActual<typeof import("../api")>("../api");
  return {
    ...actual,
    adminApi: { ...actual.adminApi, listBanners: vi.fn(), updateBanner: vi.fn() },
  };
});

const BANNER: AdminBanner = {
  banner_id: "ban_1",
  image_url: "https://cdn.example.com/b.png",
  image_crop: { x: 0.1, y: 0, width: 0.6, height: 1 },
  alt_text: "배너",
  action_url: "/subscription",
  is_active: true,
  starts_at: "2026-07-01T00:00:00Z",
  ends_at: "2026-08-01T00:00:00Z",
  created_at: "2026-06-01T00:00:00Z",
  updated_at: "2026-06-01T00:00:00Z",
};

// The data router (as in the app): the editor's unsaved-changes guard needs it.
function renderPage() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const router = createMemoryRouter([{ path: "/home-cards", element: <BannersPage /> }], {
    initialEntries: ["/home-cards"],
  });
  return render(
    <QueryClientProvider client={qc}>
      <ToastProvider>
        <RouterProvider router={router} />
      </ToastProvider>
    </QueryClientProvider>,
  );
}

describe("banner edit", () => {
  beforeEach(() => {
    vi.mocked(adminApi.listBanners).mockResolvedValue({ items: [BANNER] } as never);
    vi.mocked(adminApi.updateBanner).mockReset().mockResolvedValue(BANNER);
  });

  it("sends only the emptied end date as null, keeping the start", async () => {
    renderPage();
    await userEvent.click(await screen.findByRole("button", { name: "수정" }));
    fireEvent.change(screen.getByLabelText(/노출 종료/), { target: { value: "" } });
    fireEvent.change(screen.getByLabelText(/이동 링크/), { target: { value: "" } });
    await userEvent.click(screen.getByRole("button", { name: "저장" }));

    await waitFor(() => expect(adminApi.updateBanner).toHaveBeenCalledTimes(1));
    const body = vi.mocked(adminApi.updateBanner).mock.calls[0][1];
    expect(body).toHaveProperty("ends_at", null);
    expect(body).toHaveProperty("action_url", null);
    expect(body.starts_at).toBe(new Date(BANNER.starts_at as string).toISOString());
    // The chosen crop is kept as it was.
    expect(body).toHaveProperty("image_crop", BANNER.image_crop);
  });

  it("shows the recommended size and ratio in the editor", async () => {
    renderPage();
    await userEvent.click(await screen.findByRole("button", { name: "수정" }));
    expect(screen.getByText("1005 × 536px")).toBeInTheDocument();
    expect(screen.getByText(/비율 15:8/)).toBeInTheDocument();
  });
});

describe("banner text limits: AdminBannerUpdate alt_text 200, action_url 300", () => {
  beforeEach(() => {
    vi.mocked(adminApi.listBanners).mockResolvedValue({ items: [BANNER] } as never);
    vi.mocked(adminApi.updateBanner).mockReset().mockResolvedValue(BANNER);
  });

  it.each([
    [/^대체 텍스트/, 200, "alt_text"],
    [/^이동 링크/, 300, "action_url"],
  ] as const)("%s: kept whole over the limit, save blocked; at it, saved whole", async (name, limit, key) => {
    renderPage();
    await userEvent.click(await screen.findByRole("button", { name: "수정" }));
    await expectTextLimit(screen.getByRole("textbox", { name }), limit, {
      save: () => screen.getByRole("button", { name: "저장" }),
    });
    await userEvent.click(screen.getByRole("button", { name: "저장" }));
    await waitFor(() => expect(adminApi.updateBanner).toHaveBeenCalledTimes(1));
    expect(vi.mocked(adminApi.updateBanner).mock.calls[0][1]).toHaveProperty(key, "가".repeat(limit));
  });
});
