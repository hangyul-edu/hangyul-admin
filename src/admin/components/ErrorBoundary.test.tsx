import { afterEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { AdminErrorBoundary } from "./ErrorBoundary";
import { loadAdminSession, saveAdminSession } from "../lib/storage";

function Boom(): never {
  throw new Error("kaboom");
}

describe("AdminErrorBoundary reset", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    localStorage.clear();
  });

  it("revokes the stored server session before wiping it", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const fetchMock = vi.fn(() => Promise.resolve(new Response(null, { status: 204 })));
    vi.stubGlobal("fetch", fetchMock);
    saveAdminSession({ accessToken: "acc", refreshToken: "ref", accessExpiresAt: Date.now() + 60_000 });

    render(
      <AdminErrorBoundary>
        <Boom />
      </AdminErrorBoundary>,
    );
    await userEvent.click(screen.getByRole("button", { name: /로그인 정보 초기화/ }));

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toMatch(/\/auth\/logout$/);
    expect(init.method).toBe("POST");
    expect(init.keepalive).toBe(true);
    expect((init.headers as Record<string, string>).authorization).toBe("Bearer acc");
    expect(JSON.parse(init.body as string)).toEqual({ refresh_token: "ref" });
    expect(loadAdminSession()).toBeNull();
  });
});
