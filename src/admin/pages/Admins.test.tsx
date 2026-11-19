/**
 * Changing someone's admin access changes their member record too (role
 * admin ↔ member, and the tier badge on their detail page). The user screens
 * cache both, so the admin-accounts page must mark them stale — otherwise the
 * directory keeps showing a revoked admin as 관리자 until the cache ages out.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ToastProvider } from "../../hooks/ToastProvider";
import type { AdminAccount } from "../api";
import { expectTextLimit } from "../../test/expectTextLimit";

const listAdmins = vi.fn();
const revokeAdmin = vi.fn();
const grantAdmin = vi.fn();

vi.mock("../api", async () => {
  const actual = await vi.importActual<typeof import("../api")>("../api");
  return {
    ...actual,
    adminApi: {
      ...actual.adminApi,
      listAdmins: () => listAdmins(),
      revokeAdmin: (id: string) => revokeAdmin(id),
      grantAdmin: (b: unknown) => grantAdmin(b),
    },
  };
});
vi.mock("../auth", () => ({
  useAdminAuth: () => ({ me: { user_id: "usr_me" }, can: () => true }),
}));

const { AdminsPage } = await import("./Admins");

const OTHER: AdminAccount = {
  user_id: "usr_other",
  email: "ops@talkhangyul.co.kr",
  name: "운영 담당",
  nickname: null,
  admin_role: "operator",
  note: null,
  granted_at: "2026-09-01T00:00:00Z",
};

function renderPage() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const invalidate = vi.spyOn(qc, "invalidateQueries");
  render(
    <QueryClientProvider client={qc}>
      <ToastProvider>
        <MemoryRouter initialEntries={["/admins"]}>
          <AdminsPage />
        </MemoryRouter>
      </ToastProvider>
    </QueryClientProvider>,
  );
  return invalidate;
}

beforeEach(() => {
  [listAdmins, revokeAdmin, grantAdmin].forEach((m) => m.mockReset());
  listAdmins.mockResolvedValue({ items: [OTHER] });
  revokeAdmin.mockResolvedValue(undefined);
  grantAdmin.mockResolvedValue(OTHER);
});

describe("AdminsPage", () => {
  it("marks the user directory and detail stale after revoking", async () => {
    const invalidate = renderPage();
    await userEvent.click(await screen.findByRole("button", { name: "권한 회수" }));
    await userEvent.click(screen.getByRole("button", { name: "회수" }));
    await waitFor(() => expect(revokeAdmin).toHaveBeenCalledWith("usr_other"));
    await waitFor(() => expect(invalidate).toHaveBeenCalledWith({ queryKey: ["admin", "users"] }));
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ["admin", "user"] });
  });

  it("marks the user screens stale after granting", async () => {
    const invalidate = renderPage();
    await userEvent.click(await screen.findByRole("button", { name: "+ 관리자 추가" }));
    await userEvent.type(screen.getByLabelText(/대상 이메일/), "new@talkhangyul.co.kr");
    await userEvent.click(screen.getByRole("button", { name: "다음" }));
    await userEvent.click(screen.getByRole("button", { name: "권한 부여" }));
    await waitFor(() =>
      expect(grantAdmin).toHaveBeenCalledWith(
        expect.objectContaining({ email: "new@talkhangyul.co.kr", admin_role: "viewer" }),
      ),
    );
    await waitFor(() => expect(invalidate).toHaveBeenCalledWith({ queryKey: ["admin", "users"] }));
  });
});

describe("granting admin access", () => {
  /** The tier `Select` is the kit's custom listbox; its trigger shows the
   *  current option in `__value` (beside invisible copies of every option). */
  const tierValue = () => document.querySelector(".hgadm-select-trigger__value");

  async function fillGrant(email: string, tierLabel?: RegExp) {
    await userEvent.click(await screen.findByRole("button", { name: "+ 관리자 추가" }));
    await userEvent.type(screen.getByLabelText(/대상 이메일/), email);
    if (tierLabel) {
      await userEvent.click(tierValue()!);
      await userEvent.click(screen.getByRole("option", { name: tierLabel }));
    }
  }

  it("asks for a confirmation naming the account and the tier before granting", async () => {
    renderPage();
    await fillGrant("boss@talkhangyul.co.kr", /^최고 관리자/);
    await userEvent.click(screen.getByRole("button", { name: "다음" }));

    expect(grantAdmin).not.toHaveBeenCalled();
    expect(
      await screen.findByText(/boss@talkhangyul\.co\.kr 계정이 '최고 관리자' 등급의 관리자가 됩니다/),
    ).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "권한 부여" }));
    await waitFor(() =>
      expect(grantAdmin).toHaveBeenCalledWith(
        expect.objectContaining({ email: "boss@talkhangyul.co.kr", admin_role: "super_admin" }),
      ),
    );
  });

  it("keeps a long note whole and blocks 다음 until it fits GrantAdminRequest.note, 200", async () => {
    renderPage();
    await fillGrant("boss@talkhangyul.co.kr");
    await expectTextLimit(screen.getByPlaceholderText("예: CS팀 온보딩"), 200, {
      save: () => screen.getByRole("button", { name: "다음" }),
    });
    await userEvent.click(screen.getByRole("button", { name: "다음" }));
    await userEvent.click(await screen.findByRole("button", { name: "권한 부여" }));
    await waitFor(() => expect(grantAdmin).toHaveBeenCalledWith(expect.objectContaining({ note: "가".repeat(200) })));
  });

  it("starts the next grant back at 뷰어, not at the tier just granted", async () => {
    renderPage();
    await fillGrant("boss@talkhangyul.co.kr", /^최고 관리자/);
    await userEvent.click(screen.getByRole("button", { name: "다음" }));
    await userEvent.click(screen.getByRole("button", { name: "권한 부여" }));
    await waitFor(() => expect(grantAdmin).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(screen.queryByLabelText(/대상 이메일/)).not.toBeInTheDocument());

    await userEvent.click(screen.getByRole("button", { name: "+ 관리자 추가" }));
    expect(screen.getByLabelText(/대상 이메일/)).toHaveValue("");
    expect(tierValue()).toHaveTextContent(/^뷰어 —/);
  });

  it("starts at 뷰어 again after a grant was abandoned with 취소", async () => {
    renderPage();
    await fillGrant("boss@talkhangyul.co.kr", /^최고 관리자/);
    await userEvent.click(screen.getByRole("button", { name: "취소" }));

    await userEvent.click(screen.getByRole("button", { name: "+ 관리자 추가" }));
    expect(screen.getByLabelText(/대상 이메일/)).toHaveValue("");
    expect(tierValue()).toHaveTextContent(/^뷰어 —/);
    expect(grantAdmin).not.toHaveBeenCalled();
  });

  it("offers 변경 only once a different tier is picked", async () => {
    const user = userEvent.setup();
    renderPage();
    await user.click(await screen.findByRole("button", { name: "권한 등급 변경" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByRole("button", { name: "변경" })).toBeDisabled();
  });
});
