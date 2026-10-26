import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { RouterProvider, createMemoryRouter } from "react-router-dom";
import { AdminErrorBoundary } from "./components/ErrorBoundary";
import { adminRoutes } from "./routes";

vi.mock("./auth", () => ({
  useAdminAuth: () => ({
    status: "signed-in",
    me: {
      user_id: "u",
      email: "a@b.co",
      name: "관리자",
      nickname: "adm",
      admin_role: "super_admin",
      scopes: ["users:read"],
    },
    login: vi.fn(),
    logout: vi.fn(),
    can: () => true,
  }),
}));

// A page that throws while rendering, standing in for an unexpected API shape.
vi.mock("./pages/Users", () => ({
  UsersPage: () => {
    throw new Error("kaboom");
  },
}));
vi.mock("./pages/Admins", () => ({ AdminsPage: () => <div>ADMINS PAGE</div> }));
vi.mock("./pages/Login", () => ({
  LoginPage: () => {
    throw new Error("login kaboom");
  },
}));

// Pages are lazy chunks: the first one can take a while under a busy run.
const SLOW = { timeout: 5000 };

function renderAt(path: string) {
  const router = createMemoryRouter(adminRoutes, { initialEntries: [path] });
  render(
    <AdminErrorBoundary>
      <QueryClientProvider client={new QueryClient()}>
        <RouterProvider router={router} />
      </QueryClientProvider>
    </AdminErrorBoundary>,
  );
  return router;
}

describe("a route that crashes while rendering", () => {
  beforeEach(() => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(console, "warn").mockImplementation(() => {});
  });
  afterEach(() => vi.restoreAllMocks());

  it("shows the portal's error panel inside the layout, not the router's default screen", async () => {
    renderAt("/users");
    expect(await screen.findByText("화면을 표시하지 못했어요", {}, SLOW)).toBeInTheDocument();
    expect(screen.getByText(/kaboom/)).toBeInTheDocument();
    expect(screen.queryByText("Unexpected Application Error!")).toBeNull();
    // The frame survives: the sidebar (with logout) is still there.
    expect(document.querySelector("aside.hgadm-sidebar")).not.toBeNull();
    expect(screen.getByRole("button", { name: "새로고침" })).toBeInTheDocument();
  });

  it("clears once the operator moves to another page", async () => {
    const router = renderAt("/users");
    await screen.findByText("화면을 표시하지 못했어요", {}, SLOW);
    await userEvent.click(screen.getByRole("link", { name: /관리자 계정/ }));
    expect(await screen.findByText("ADMINS PAGE", {}, SLOW)).toBeInTheDocument();
    expect(router.state.location.pathname).toBe("/admins");
    expect(screen.queryByText("화면을 표시하지 못했어요")).toBeNull();
  });

  it("shows the full-screen crash card when the login screen itself throws", async () => {
    renderAt("/login");
    expect(await screen.findByText("화면을 표시하지 못했어요", {}, SLOW)).toBeInTheDocument();
    expect(screen.getByText("login kaboom")).toBeInTheDocument();
    expect(screen.queryByText("Unexpected Application Error!")).toBeNull();
  });
});
