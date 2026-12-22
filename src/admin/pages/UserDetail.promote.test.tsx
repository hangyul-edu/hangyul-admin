/**
 * Promoting a member to administrator from their detail page.
 *
 * The button is a shortcut to `POST /admin/admins` — the same endpoint the
 * admin-accounts page uses, and the only one carrying the `admins:manage`
 * check. These tests pin the things the UI is responsible for: offering the
 * action only where it can succeed, refusing to fire it without a confirmation,
 * sending the tier the operator chose, and showing what the server said.
 *
 * The server re-checks every condition; hiding the button is a courtesy, never
 * the control. `test_only_admins_manage_may_promote` in
 * tests/integration/test_admin_portal_core.py is the test that actually holds
 * the boundary.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ToastProvider } from "../../hooks/ToastProvider";
import { UserDetailPage } from "./UserDetail";
import { expectTextLimit } from "../../test/expectTextLimit";
import { adminApi } from "../api";

vi.mock("../api", async () => {
  const actual = await vi.importActual<typeof import("../api")>("../api");
  return {
    ...actual,
    adminApi: { ...actual.adminApi, userDetail: vi.fn(), grantAdmin: vi.fn(), updateUser: vi.fn() },
  };
});

let scopes: string[] = ["users:read", "users:write", "admins:manage"];
vi.mock("../auth", () => ({
  useAdminAuth: () => ({
    status: "signed-in",
    me: {
      user_id: "usr_me",
      email: "me@talkhangyul.co.kr",
      name: "나",
      nickname: "me",
      admin_role: "super_admin",
      scopes,
    },
    login: vi.fn(),
    logout: vi.fn(),
    can: (scope: string) => scopes.includes(scope),
  }),
}));

const userDetail = vi.mocked(adminApi.userDetail);
const grantAdmin = vi.mocked(adminApi.grantAdmin);

/** A plain, active member — the promotable case. Only the fields this page
 *  reads carry meaningful values; the rest are the empty shape it renders. */
function member(overrides: Record<string, unknown> = {}) {
  return {
    user_id: "usr_target",
    email: "target@talkhangyul.co.kr",
    name: "대상",
    nickname: "target",
    phone_masked: null,
    phone_verified: false,
    phone_country: "KR",
    nationality: "KR",
    role: "member",
    admin_role: null,
    status: "active",
    marketing_opt_in: false,
    social_providers: [],
    has_password: true,
    created_at: "2026-01-01T00:00:00Z",
    deactivated_at: null,
    onboarding: null,
    subscription: null,
    recent_invoices: [],
    learning: {
      current_streak: 0,
      best_streak: 0,
      last_active_date: null,
      total_minutes: 0,
      sessions_30d: 0,
      tracks: [],
      daily_sentence_goal: null,
      daily_question_goal: null,
    },
    gamification: {
      points_total: 0,
      season_points: 0,
      league_tier: null,
      league_season_id: null,
      attendance_days_30d: 0,
    },
    coupons: [],
    reregistration_count: 0,
    accounts: [],
    ...overrides,
  } as never;
}

function renderPage() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <ToastProvider>
        <MemoryRouter initialEntries={["/users/usr_target"]}>
          <Routes>
            <Route path="/users/:userId" element={<UserDetailPage />} />
          </Routes>
        </MemoryRouter>
      </ToastProvider>
    </QueryClientProvider>,
  );
}

const promoteButton = () => screen.queryByRole("button", { name: "관리자로 승격" });

/** The page renders the email twice (heading + detail list); either will do. */
const loaded = () => screen.findAllByText(/target@talkhangyul\.co\.kr/);

/** `Select` in the admin kit is a custom listbox, not a native <select>. */
async function chooseTier(user: ReturnType<typeof userEvent.setup>, label: string) {
  // The trigger renders the current label as plain text (see kit's Select).
  await user.click(screen.getByText("뷰어"));
  await user.click(await screen.findByRole("option", { name: label }));
}

beforeEach(() => {
  vi.clearAllMocks();
  scopes = ["users:read", "users:write", "admins:manage"];
});

describe("who is offered the promote action", () => {
  it("offers it for an active member", async () => {
    userDetail.mockResolvedValue(member());
    renderPage();
    await waitFor(() => expect(promoteButton()).toBeInTheDocument());
  });

  it("hides it when the target is already an administrator", async () => {
    userDetail.mockResolvedValue(member({ role: "admin", admin_role: "operator" }));
    renderPage();
    await loaded();
    expect(promoteButton()).not.toBeInTheDocument();
  });

  it("hides it without the admins:manage scope", async () => {
    scopes = ["users:read", "users:write"]; // an operator: may edit members, not admins
    userDetail.mockResolvedValue(member());
    renderPage();
    await loaded();
    expect(promoteButton()).not.toBeInTheDocument();
  });

  it("hides it on your own account", async () => {
    userDetail.mockResolvedValue(member({ user_id: "usr_me" }));
    renderPage();
    await loaded();
    expect(promoteButton()).not.toBeInTheDocument();
  });

  it("hides it for an account that is not active", async () => {
    userDetail.mockResolvedValue(member({ status: "suspended" }));
    renderPage();
    await loaded();
    expect(promoteButton()).not.toBeInTheDocument();
  });
});

describe("performing the promotion", () => {
  it("does not call the API until the change is confirmed", async () => {
    const user = userEvent.setup();
    userDetail.mockResolvedValue(member());
    renderPage();

    await user.click(await screen.findByRole("button", { name: "관리자로 승격" }));
    await user.click(screen.getByRole("button", { name: "다음" }));

    // The confirmation is on screen and nothing has been sent yet.
    expect(await screen.findByText(/관리자 권한을 부여할까요\?/)).toBeInTheDocument();
    expect(grantAdmin).not.toHaveBeenCalled();
  });

  it("sends the chosen tier and reports success", async () => {
    const user = userEvent.setup();
    userDetail.mockResolvedValue(member());
    grantAdmin.mockResolvedValue({
      user_id: "usr_target",
      email: "target@talkhangyul.co.kr",
      name: "대상",
      nickname: "target",
      admin_role: "support_agent",
      note: null,
      granted_at: "2026-09-10T00:00:00Z",
    } as never);
    renderPage();

    await user.click(await screen.findByRole("button", { name: "관리자로 승격" }));
    await chooseTier(user, "고객지원");
    await user.click(screen.getByRole("button", { name: "다음" }));
    await user.click(await screen.findByRole("button", { name: "권한 부여" }));

    await waitFor(() =>
      expect(grantAdmin).toHaveBeenCalledWith({
        email: "target@talkhangyul.co.kr",
        admin_role: "support_agent",
        note: undefined,
      }),
    );
    expect(await screen.findByText(/관리자 권한을 부여했어요/)).toBeInTheDocument();
  });

  it("keeps a long note whole and blocks 다음 until it fits GrantAdminRequest.note, 200", async () => {
    const user = userEvent.setup();
    userDetail.mockResolvedValue(member());
    grantAdmin.mockResolvedValue({} as never);
    renderPage();
    await user.click(await screen.findByRole("button", { name: "관리자로 승격" }));
    await expectTextLimit(screen.getByPlaceholderText("예: 2026-09 고객지원 온보딩"), 200, {
      save: () => screen.getByRole("button", { name: "다음" }),
    });
    await user.click(screen.getByRole("button", { name: "다음" }));
    await user.click(await screen.findByRole("button", { name: "권한 부여" }));
    await waitFor(() => expect(grantAdmin).toHaveBeenCalledWith(expect.objectContaining({ note: "가".repeat(200) })));
  });

  it("defaults to the least-privileged tier", async () => {
    const user = userEvent.setup();
    userDetail.mockResolvedValue(member());
    renderPage();

    await user.click(await screen.findByRole("button", { name: "관리자로 승격" }));

    // The trigger shows the preselected tier: read-only until widened.
    expect(screen.getByText("뷰어")).toBeInTheDocument();
  });

  it("starts again at the least-privileged tier after a cancelled pick", async () => {
    const user = userEvent.setup();
    userDetail.mockResolvedValue(member());
    renderPage();

    await user.click(await screen.findByRole("button", { name: "관리자로 승격" }));
    await chooseTier(user, "최고 관리자");
    await user.click(screen.getByRole("button", { name: "취소" }));
    await user.click(screen.getByRole("button", { name: "관리자로 승격" }));
    expect(screen.getByText("뷰어")).toBeInTheDocument();
    expect(screen.queryByText("최고 관리자")).not.toBeInTheDocument();
  });

  it("surfaces a server refusal instead of claiming success", async () => {
    const user = userEvent.setup();
    userDetail.mockResolvedValue(member());
    grantAdmin.mockRejectedValue(Object.assign(new Error("이미 관리자입니다."), { status: 409 }));
    renderPage();

    await user.click(await screen.findByRole("button", { name: "관리자로 승격" }));
    await user.click(screen.getByRole("button", { name: "다음" }));
    await user.click(await screen.findByRole("button", { name: "권한 부여" }));

    await waitFor(() => expect(grantAdmin).toHaveBeenCalled());
    expect(screen.queryByText(/관리자 권한을 부여했어요/)).not.toBeInTheDocument();
  });

  it("shows the new state once the record refreshes", async () => {
    const user = userEvent.setup();
    userDetail.mockResolvedValueOnce(member());
    grantAdmin.mockResolvedValue({
      user_id: "usr_target",
      email: "target@talkhangyul.co.kr",
      name: "대상",
      nickname: "target",
      admin_role: "viewer",
      note: null,
      granted_at: "2026-09-10T00:00:00Z",
    } as never);
    // What the refetch triggered by the promotion returns.
    userDetail.mockResolvedValue(member({ role: "admin", admin_role: "viewer" }));
    renderPage();

    await user.click(await screen.findByRole("button", { name: "관리자로 승격" }));
    await user.click(screen.getByRole("button", { name: "다음" }));
    await user.click(await screen.findByRole("button", { name: "권한 부여" }));

    // The badge flips to 관리자 + tier, and the action retires itself.
    expect(await screen.findByText("뷰어")).toBeInTheDocument();
    await waitFor(() => expect(promoteButton()).not.toBeInTheDocument());
  });
});

/**
 * The shortcut to 관리자 계정 관리, shown on an administrator's detail page.
 *
 * `/admins` is gated on `admins:manage`, which only super_admin holds — so an
 * operator, content manager, support agent or viewer following this link
 * landed on 접근 권한이 없습니다. The sidebar already hid the same destination
 * from them; this was the one place that did not.
 */
describe("the 관리자 계정 관리 shortcut", () => {
  const shortcut = () => screen.queryByRole("link", { name: "관리자 계정 관리에서 변경" });

  beforeEach(() => {
    userDetail.mockReset();
    grantAdmin.mockReset();
    userDetail.mockResolvedValue(member({ role: "admin", admin_role: "operator" }));
  });

  it("is offered to someone who can open that page", async () => {
    scopes = ["users:read", "users:write", "admins:manage"];
    renderPage();
    await loaded();
    expect(shortcut()).toBeInTheDocument();
  });

  it("is hidden from a viewer", async () => {
    // Every read scope in the portal, and not admins:manage.
    scopes = ["users:read", "content:read", "commerce:read", "ops:read", "audit:read"];
    renderPage();
    await loaded();
    expect(shortcut()).not.toBeInTheDocument();
  });

  it("is hidden from an operator, who can edit members but not admins", async () => {
    scopes = ["users:read", "users:write", "content:read", "ops:read", "audit:read"];
    renderPage();
    await loaded();
    expect(shortcut()).not.toBeInTheDocument();
  });

  it("is not shown at all for a member who is not an administrator", async () => {
    scopes = ["users:read", "users:write", "admins:manage"];
    userDetail.mockResolvedValue(member());
    renderPage();
    await loaded();
    expect(shortcut()).not.toBeInTheDocument();
  });
});

describe("nickname change", () => {
  it("sends the nickname without surrounding whitespace", async () => {
    // The canonical form: what the server measures, compares and stores.
    scopes = ["users:read", "users:write"];
    userDetail.mockResolvedValue(member());
    const updateUser = vi.mocked(adminApi.updateUser);
    updateUser.mockResolvedValue({} as never);
    renderPage();
    await loaded();
    await userEvent.click(screen.getByRole("button", { name: "닉네임 변경" }));
    const input = screen.getByLabelText(/새 닉네임/);
    await userEvent.clear(input);
    await userEvent.type(input, "  하늘  ");
    await userEvent.click(screen.getByRole("button", { name: "저장" }));
    await waitFor(() => expect(updateUser).toHaveBeenCalledWith("usr_target", { nickname: "하늘" }));
  });

  const EMOJI = "\u{1F600}"; // one code point, two UTF-16 units

  async function openDialog(nickname = "target") {
    scopes = ["users:read", "users:write"];
    userDetail.mockResolvedValue(member({ nickname }));
    vi.mocked(adminApi.updateUser).mockResolvedValue({} as never);
    renderPage();
    await loaded();
    await userEvent.click(screen.getByRole("button", { name: "닉네임 변경" }));
    return {
      input: screen.getByLabelText(/새 닉네임/) as HTMLInputElement,
      save: screen.getByRole("button", { name: "저장" }),
    };
  }

  async function replaceWith(input: HTMLInputElement, value: string) {
    await userEvent.clear(input);
    await userEvent.click(input);
    await userEvent.paste(value);
  }

  it("states the member limit and carries no UTF-16 maxLength", async () => {
    const { input } = await openDialog();
    expect(input).not.toHaveAttribute("maxLength");
    expect(screen.getByText("2~20자, 중복 불가")).toBeInTheDocument();
  });

  it.each([
    ["ascii", "n"],
    ["korean", "가"],
    ["astral", EMOJI],
  ])("saves 20 characters and refuses 21, paste kept whole: %s", async (_, unit) => {
    const { input, save } = await openDialog();

    await replaceWith(input, unit.repeat(21));
    expect(input).toHaveValue(unit.repeat(21));
    expect(save).toBeDisabled();
    expect(screen.getByText("20자 이하로 입력해 주세요.")).toBeInTheDocument();

    await replaceWith(input, unit.repeat(20));
    expect(input).toHaveValue(unit.repeat(20));
    expect(screen.queryByText("20자 이하로 입력해 주세요.")).not.toBeInTheDocument();
    await userEvent.click(save);
    await waitFor(() =>
      expect(vi.mocked(adminApi.updateUser)).toHaveBeenCalledWith("usr_target", { nickname: unit.repeat(20) }),
    );
  });

  it("sends the composed form", async () => {
    const { input, save } = await openDialog();
    await replaceWith(input, "가".repeat(20).normalize("NFD"));
    await userEvent.click(save);
    await waitFor(() =>
      expect(vi.mocked(adminApi.updateUser)).toHaveBeenCalledWith("usr_target", { nickname: "가".repeat(20) }),
    );
  });

  it("loads a nickname over the limit whole and can save it unchanged", async () => {
    const long = "오래된닉네임".repeat(5) + "abcdefghij"; // 40
    const { input, save } = await openDialog(long);
    expect(input).toHaveValue(long);
    expect(save).toBeEnabled();
    expect(screen.queryByText("20자 이하로 입력해 주세요.")).not.toBeInTheDocument();
    await userEvent.click(save);
    await waitFor(() => expect(vi.mocked(adminApi.updateUser)).toHaveBeenCalledWith("usr_target", { nickname: long }));
  });

  it("holds an edit of a nickname over the limit to the limit", async () => {
    const { input, save } = await openDialog("n".repeat(40));
    await userEvent.type(input, "{Backspace}");
    expect(input).toHaveValue("n".repeat(39));
    expect(save).toBeDisabled();
    expect(screen.getByText("20자 이하로 입력해 주세요.")).toBeInTheDocument();
  });

  it("does not offer to save an account with no nickname as one", async () => {
    const { save } = await openDialog("");
    expect(save).toBeDisabled();
  });

  it("shows a nickname over the limit whole on the page", async () => {
    const long = "오래된닉네임".repeat(5) + "abcdefghij";
    scopes = ["users:read"];
    userDetail.mockResolvedValue(member({ nickname: long }));
    renderPage();
    await loaded();
    expect(document.body.textContent).toContain(long);
  });
});
