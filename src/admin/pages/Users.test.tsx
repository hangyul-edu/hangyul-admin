import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ToastProvider } from "../../hooks/ToastProvider";
import { UsersPage } from "./Users";
import { expectTextLimit } from "../../test/expectTextLimit";
import { adminApi } from "../api";

vi.mock("../api", async () => {
  const actual = await vi.importActual<typeof import("../api")>("../api");
  return {
    ...actual,
    adminApi: {
      ...actual.adminApi,
      listUsers: vi.fn(),
      createTester: vi.fn(),
    },
  };
});

vi.mock("../auth", () => ({
  useAdminAuth: () => ({
    status: "signed-in",
    me: {
      user_id: "usr_admin",
      email: "admin@talkhangyul.co.kr",
      name: "관리자",
      nickname: "admin",
      admin_role: "super_admin",
      scopes: ["users:read", "users:write"],
    },
    login: vi.fn(),
    logout: vi.fn(),
    can: (scope: string) => ["users:read", "users:write"].includes(scope),
  }),
}));

const listUsers = vi.mocked(adminApi.listUsers);

function renderPage(entry = "/users") {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <ToastProvider>
        <MemoryRouter initialEntries={[entry]}>
          <UsersPage />
        </MemoryRouter>
      </ToastProvider>
    </QueryClientProvider>,
  );
}

describe("UsersPage", () => {
  beforeEach(() => {
    listUsers.mockReset();
  });

  it("marks a person who withdrew and signed up again with how many times", async () => {
    const row = {
      email: "back@talkhangyul.co.kr",
      name: "돌아온 학습자",
      nickname: null,
      phone_masked: null,
      role: "member",
      status: "active",
      subscription_status: null,
      plan_id: null,
      plan_name: null,
      created_at: "2026-07-01T00:00:00Z",
      deactivated_at: null,
      has_password: true,
      social_providers: [],
    };
    listUsers.mockResolvedValue({
      items: [
        { ...row, user_id: "usr_back", reregistration_count: 2 },
        { ...row, user_id: "usr_new", name: "새 학습자", reregistration_count: 0 },
      ],
      total: 2,
      page: 1,
      page_size: 25,
    });
    renderPage();
    expect(await screen.findByText("재가입 2회")).toBeInTheDocument();
    // Only the one who came back carries the badge.
    expect(screen.getAllByText(/재가입 \d+회/)).toHaveLength(1);
  });

  it("renders users from the API with masked phone and status badges", async () => {
    listUsers.mockResolvedValue({
      items: [
        {
          user_id: "usr_1",
          email: "learner@talkhangyul.co.kr",
          has_password: true,
          social_providers: ["line", "kakao"],
          name: "학습자",
          nickname: "hangyul-fan",
          phone_masked: "+821••••1234",
          role: "member",
          status: "active",
          subscription_status: "trial",
          plan_id: "plan_monthly",
          plan_name: "월간 프리미엄",
          created_at: "2026-07-01T00:00:00Z",
          deactivated_at: null,
          reregistration_count: 0,
        },
      ],
      total: 1,
      page: 1,
      page_size: 25,
    });
    renderPage();
    // The name is the label; nickname and email sit under it on one line.
    expect(await screen.findByText("학습자")).toBeInTheDocument();
    expect(screen.getByText("hangyul-fan · learner@talkhangyul.co.kr")).toBeInTheDocument();
    expect(screen.getByText("+821••••1234")).toBeInTheDocument();
    // Status badges render the Korean label, not the raw backend enum.
    expect(screen.getByText("무료 체험")).toBeInTheDocument();
    expect(screen.queryByText("trial")).not.toBeInTheDocument();
    // The plan by name; neither its id nor the account's is shown.
    expect(screen.getByText("월간 프리미엄")).toBeInTheDocument();
    expect(screen.queryByText(/plan_monthly|usr_1/)).not.toBeInTheDocument();
    // The account is 활성 — the word the filter and the detail page use. It
    // used to read "이용 중", the *subscription* label, because both domains
    // share the value `active` and both went through one map.
    expect(screen.getAllByText("활성").length).toBeGreaterThan(0);
    expect(screen.queryByText("이용 중")).not.toBeInTheDocument();
    expect(screen.getByText("1건")).toBeInTheDocument();
    // How the member signs in, by name: email first, then the social sign-ins.
    expect(screen.getByRole("columnheader", { name: "로그인 수단" })).toBeInTheDocument();
    for (const method of ["이메일", "카카오", "LINE"]) expect(screen.getByText(method)).toBeInTheDocument();
    expect(screen.queryByText("line")).not.toBeInTheDocument();
  });

  it("falls back to the email when a user has no name", async () => {
    listUsers.mockResolvedValue({
      items: [
        {
          user_id: "usr_2",
          email: "nameless@talkhangyul.co.kr",
          has_password: false,
          social_providers: [],
          name: "",
          nickname: null,
          phone_masked: null,
          role: "member",
          status: "active",
          subscription_status: null,
          plan_id: null,
          plan_name: null,
          created_at: "2026-07-01T00:00:00Z",
          deactivated_at: null,
          reregistration_count: 0,
        },
      ],
      total: 1,
      page: 1,
      page_size: 25,
    });
    renderPage();

    // The row still identifies somebody — never a blank or a placeholder.
    await screen.findByText("nameless@talkhangyul.co.kr");
    const label = document.querySelector(".hgadm-cell-main");
    expect(label?.textContent).toBe("nameless@talkhangyul.co.kr");
    expect(screen.queryByText("(닉네임 없음)")).not.toBeInTheDocument();
    // ...and the email is not repeated underneath itself.
    expect(screen.getAllByText("nameless@talkhangyul.co.kr")).toHaveLength(1);
  });

  it("sorts the user column by name", async () => {
    listUsers.mockResolvedValue({ items: [], total: 0, page: 1, page_size: 25 });
    renderPage();
    await screen.findByText(/사용자/);
    // The column header sorts on what it displays, not on the old email label.
    expect(listUsers).toHaveBeenCalledWith(expect.objectContaining({ sort: "created_at" }));
  });

  it("keeps a sort the API takes from the URL, and reads any other as the default (not a 422)", async () => {
    listUsers.mockResolvedValue({ items: [], total: 0, page: 1, page_size: 25 });
    const { unmount } = renderPage("/users?sort=email&order=asc");
    await waitFor(() =>
      expect(listUsers).toHaveBeenCalledWith(expect.objectContaining({ sort: "email", order: "asc" })),
    );
    unmount();
    listUsers.mockClear();
    renderPage("/users?sort=last_login");
    expect(await screen.findByText("조건에 맞는 사용자가 없습니다.")).toBeInTheDocument();
    expect(listUsers).toHaveBeenCalledWith(expect.objectContaining({ sort: "created_at" }));
    expect(listUsers).not.toHaveBeenCalledWith(expect.objectContaining({ sort: "last_login" }));
  });

  it("shows the empty state when no users match", async () => {
    listUsers.mockResolvedValue({ items: [], total: 0, page: 1, page_size: 25 });
    renderPage();
    expect(await screen.findByText("조건에 맞는 사용자가 없습니다.")).toBeInTheDocument();
  });

  it("shows an error state with retry when the API fails", async () => {
    listUsers.mockRejectedValue(new Error("서버 오류"));
    renderPage();
    expect(await screen.findByText("문제가 발생했어요")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "다시 시도" })).toBeInTheDocument();
    await waitFor(() => expect(listUsers).toHaveBeenCalled());
  });

  it("shows the signup time to the second", async () => {
    // Two accounts a minute apart were indistinguishable while this column
    // stopped at minutes, which is exactly when you need it: reading a burst
    // of signups in the order they happened.
    listUsers.mockResolvedValue({
      items: [
        {
          user_id: "usr_1",
          email: "learner@talkhangyul.co.kr",
          has_password: true,
          social_providers: ["line", "kakao"],
          name: "학습자",
          nickname: null,
          phone_masked: null,
          role: "member",
          status: "active",
          subscription_status: null,
          plan_id: null,
          plan_name: null,
          created_at: "2026-09-11T03:09:35Z",
          deactivated_at: null,
          reregistration_count: 0,
        },
      ],
      total: 1,
      page: 1,
      page_size: 25,
    });
    renderPage();

    // 03:09:35Z is 12:09:35 in Seoul, the clock the whole portal reads on.
    expect(await screen.findByText("오후 12:09:35")).toBeInTheDocument();
    expect(screen.getByText("2026. 09. 11.")).toBeInTheDocument();
  });

  it("explains what each account status means", async () => {
    listUsers.mockResolvedValue({ items: [], total: 0, page: 1, page_size: 25 });
    renderPage();
    await screen.findByText("조건에 맞는 사용자가 없습니다.");

    expect(screen.getByText("계정 상태 안내")).toBeInTheDocument();
    // The two facts an admin cannot guess from the labels.
    expect(screen.getByText(/로그인되어 있던 모든 기기에서 즉시 로그아웃되고/)).toBeInTheDocument();
    expect(screen.getByText(/관리자는 이 상태를 되돌릴 수 없습니다/)).toBeInTheDocument();
  });

  it("offers the same words in the filter that the table prints", async () => {
    listUsers.mockResolvedValue({ items: [], total: 0, page: 1, page_size: 25 });
    renderPage();
    await screen.findByText("조건에 맞는 사용자가 없습니다.");

    // The kit's Select is a button plus a portalled listbox, so the choices
    // exist only once it is open. They are generated from the shared
    // vocabulary, so this fails if a label is changed in only one of the two
    // places it appears.
    const trigger = Array.from(document.querySelectorAll<HTMLButtonElement>(".hgadm-select-trigger")).find((b) =>
      b.textContent?.includes("상태: 전체"),
    );
    await userEvent.setup().click(trigger!);

    const options = Array.from(document.querySelectorAll('[role="option"]')).map((o) => o.textContent);
    expect(options).toEqual(["상태: 전체", "활성", "정지", "탈퇴"]);
  });

  it("holds a search over the API's 254 characters in the box, flagged, and never sends it (422)", async () => {
    listUsers.mockResolvedValue({ items: [], total: 0, page: 1, page_size: 25 });
    renderPage();
    await expectTextLimit(screen.getByPlaceholderText("이메일·닉네임·이름·ID·전화번호 검색"), 254);
    await waitFor(() => expect(listUsers).toHaveBeenLastCalledWith(expect.objectContaining({ q: "가".repeat(254) })));
    expect(listUsers.mock.calls.every(([p]) => [...(p.q ?? "")].length <= 254)).toBe(true);
  });

  it("does not search for a pasted query over 254, even on Enter", async () => {
    listUsers.mockResolvedValue({ items: [], total: 0, page: 1, page_size: 25 });
    const user = userEvent.setup();
    renderPage();
    const box = screen.getByPlaceholderText("이메일·닉네임·이름·ID·전화번호 검색");
    await user.click(box);
    await user.paste("가".repeat(255));
    await user.keyboard("{Enter}");
    await new Promise((r) => setTimeout(r, 450));
    expect(listUsers.mock.calls.some(([p]) => p.q === "가".repeat(255))).toBe(false);
    expect(box).toHaveValue("가".repeat(255));
  });
});
