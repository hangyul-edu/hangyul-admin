/**
 * What each tab of the user detail page is for.
 *
 * 개요 answers "how is this account doing right now", so it carries the
 * account and the learner's current state. It used to show the onboarding
 * answers instead — a record of what the member said at signup, which says
 * nothing about how they are doing now and drifts out of date the moment they
 * change a setting. Those answers now have a tab of their own.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ToastProvider } from "../../hooks/ToastProvider";
import { UserDetailPage } from "./UserDetail";
import { BillingTab, MiscTab } from "./userDetail/tabs";
import { adminApi } from "../api";

vi.mock("../api", async () => {
  const actual = await vi.importActual<typeof import("../api")>("../api");
  return { ...actual, adminApi: { ...actual.adminApi, userDetail: vi.fn() } };
});

vi.mock("../auth", () => ({
  useAdminAuth: () => ({
    status: "signed-in",
    me: { user_id: "usr_me", scopes: ["users:read"] },
    login: vi.fn(),
    logout: vi.fn(),
    can: (scope: string) => scope === "users:read",
  }),
}));

const userDetail = vi.mocked(adminApi.userDetail);

function member(overrides: Record<string, unknown> = {}) {
  return {
    user_id: "usr_t",
    email: "t@talkhangyul.co.kr",
    name: "대상",
    nickname: "t",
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
    subscription: null,
    recent_invoices: [],
    coupons: [],
    devices: [],
    friends_count: 0,
    notifications_unread: 0,
    reregistration_count: 0,
    accounts: [
      {
        user_id: "usr_t",
        status: "active",
        is_this_account: true,
        created_at: "2026-01-01T00:00:00Z",
        deactivated_at: null,
        email: "t@talkhangyul.co.kr",
        nickname: "t",
        phone_masked: null,
        social_logins: [],
        study_minutes: 0,
        points_total: 0,
      },
    ],
    onboarding: {
      purpose: "topik",
      speaking_level: null,
      topik_target: "4",
      daily_sentence_goal: 5,
      daily_question_goal: 20,
    },
    learning: {
      current_streak: 4,
      best_streak: 11,
      last_active_date: "2026-09-12",
      total_minutes: 90,
      sessions_30d: 6,
      tracks: [],
      daily_sentence_goal: 20,
      daily_question_goal: 20,
      effective_daily_sentence_goal: 5,
      effective_daily_question_goal: 5,
    },
    gamification: {
      points_total: 250,
      season_points: 40,
      league_tier: "green",
      league_season_id: "2026-W37",
      attendance_days_30d: 5,
    },
    ...overrides,
  } as never;
}

function renderPage() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <ToastProvider>
        <MemoryRouter initialEntries={["/users/usr_t"]}>
          <Routes>
            <Route path="/users/:userId" element={<UserDetailPage />} />
          </Routes>
        </MemoryRouter>
      </ToastProvider>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  userDetail.mockReset();
  userDetail.mockResolvedValue(member());
});

describe("개요", () => {
  it("lists every account of a person who withdrew and signed up again", async () => {
    /* Withdrawing releases the account's identifiers so the person can sign
       up again as a new account. The member app starts them fresh; the admin
       keeps the chain, each withdrawn account under the email it had. */
    userDetail.mockResolvedValue(
      member({
        reregistration_count: 1,
        accounts: [
          {
            user_id: "usr_old",
            status: "deactivated",
            is_this_account: false,
            created_at: "2025-03-01T00:00:00Z",
            deactivated_at: "2026-01-01T00:00:00Z",
            email: "t@talkhangyul.co.kr",
            nickname: "옛닉",
            phone_masked: "010-****-5678",
            social_logins: ["google"],
            study_minutes: 125,
            points_total: 3400,
          },
          {
            user_id: "usr_t",
            status: "active",
            is_this_account: true,
            created_at: "2026-01-01T00:00:00Z",
            deactivated_at: null,
            email: "t@talkhangyul.co.kr",
            nickname: "t",
            phone_masked: null,
            social_logins: [],
            study_minutes: 0,
            points_total: 0,
          },
        ],
      }),
    );
    renderPage();
    expect(await screen.findByText("계정 이력 · 재가입 1회")).toBeInTheDocument();
    const old = screen.getByRole("link", { name: "t@talkhangyul.co.kr" });
    expect(old).toHaveAttribute("href", "/users/usr_old");
    expect(screen.getByText("옛닉")).toBeInTheDocument();
    expect(screen.getByText("010-****-5678")).toBeInTheDocument();
    expect(screen.getByText("Google")).toBeInTheDocument(); // by name, not "google"
    expect(screen.getByText("3,400P")).toBeInTheDocument();
    expect(screen.getByText("현재 보는 계정")).toBeInTheDocument();
  });

  it("shows the phone number's country and the nationality apart", async () => {
    userDetail.mockResolvedValue(member({ phone_country: "CA", nationality: "VN" }));
    renderPage();
    const phoneCountry = await screen.findByText("전화번호 국가");
    expect(phoneCountry.nextElementSibling).toHaveTextContent("CA");
    expect(screen.getByText("국적").nextElementSibling).toHaveTextContent("VN");
  });

  it("shows a nationality the member did not give as —", async () => {
    userDetail.mockResolvedValue(member({ phone_country: "KR", nationality: null }));
    renderPage();
    const nationality = await screen.findByText("국적");
    expect(nationality.nextElementSibling).toHaveTextContent("—");
    expect(screen.getByText("전화번호 국가").nextElementSibling).toHaveTextContent("KR");
  });

  it("has no account history for a person with a single account", async () => {
    renderPage();
    await screen.findByText("계정 정보");
    expect(screen.queryByText(/계정 이력/)).not.toBeInTheDocument();
  });

  it("shows the learner's current state, not their signup answers", async () => {
    renderPage();
    expect(await screen.findByText("계정 정보")).toBeInTheDocument();
    expect(screen.getByText("현재 학습·게임 현황")).toBeInTheDocument();

    // Current state: when they last studied, their streak, their standing.
    expect(screen.getByText("2026-09-12")).toBeInTheDocument();
    expect(screen.getByText("4일 (최고 11일)")).toBeInTheDocument();
    // All-time, and labelled as such: 보유 포인트 read as a spendable wallet
    // for a number that only ever grows.
    expect(screen.getByText("누적 포인트")).toBeInTheDocument();
    expect(screen.queryByText("보유 포인트")).not.toBeInTheDocument();
    expect(screen.getByText("250P")).toBeInTheDocument();
    // The tier reads as the app names it, not as the server stores it.
    expect(screen.getByText("Green")).toBeInTheDocument();
    expect(screen.queryByText("green")).not.toBeInTheDocument();

    // The signup answers are not here.
    expect(screen.queryByText("온보딩 응답")).not.toBeInTheDocument();
    expect(screen.queryByText("학습 목적")).not.toBeInTheDocument();
  });

  it("says 리그 미배정 rather than an empty chip for a member with no standing", async () => {
    userDetail.mockResolvedValue(
      member({
        gamification: {
          points_total: 0,
          season_points: 0,
          league_tier: null,
          league_season_id: null,
          attendance_days_30d: 0,
        },
      }),
    );
    renderPage();
    expect(await screen.findByText("리그 미배정")).toBeInTheDocument();
  });

  it("states the status once, without explaining it", async () => {
    /* The badge beside the name is the whole statement. A 상태 row repeating
       it with a paragraph of what 활성 means was the same fact three times;
       what each state means lives on the user list's 계정 상태 안내. */
    renderPage();
    await screen.findByText("계정 정보");

    expect(screen.getAllByText("활성")).toHaveLength(1);
    expect(screen.queryByText(/정상적으로 로그인하고/)).not.toBeInTheDocument();
    expect(screen.queryByText("상태")).not.toBeInTheDocument();
  });

  it("does not put the internal user id on screen", async () => {
    // A developer handle. It stays in the URL, which is where support copies
    // one from — the rule the league screens already follow.
    renderPage();
    await screen.findByText("계정 정보");

    expect(document.body.textContent).not.toContain("usr_t");
    // …while the things that identify the account to a person remain.
    expect(screen.getAllByText(/t@talkhangyul\.co\.kr/).length).toBeGreaterThan(0);
  });

  it("says so plainly when the member has never studied", async () => {
    userDetail.mockResolvedValue(
      member({
        learning: {
          current_streak: 0,
          best_streak: 0,
          last_active_date: null,
          total_minutes: 0,
          sessions_30d: 0,
          tracks: [],
          daily_sentence_goal: null,
          daily_question_goal: null,
          effective_daily_sentence_goal: null,
          effective_daily_question_goal: null,
        },
      }),
    );
    renderPage();
    expect(await screen.findByText("학습 기록 없음")).toBeInTheDocument();
  });
});

describe("온보딩", () => {
  it("has a tab of its own holding the signup answers", async () => {
    renderPage();
    await screen.findByText("계정 정보");

    await userEvent.click(screen.getByRole("button", { name: "온보딩" }));

    expect(screen.getByText("온보딩 응답")).toBeInTheDocument();
    expect(screen.getByText("학습 목적")).toBeInTheDocument();
    expect(screen.getByText("문장 5 · 문제 20")).toBeInTheDocument();
    // …and points at where the values actually in force are shown, since the
    // two diverge as soon as the member changes a setting.
    expect(screen.getByText(/학습·게임 탭에서/)).toBeInTheDocument();
  });

  it("handles a member who never finished onboarding", async () => {
    userDetail.mockResolvedValue(member({ onboarding: null }));
    renderPage();
    await screen.findByText("계정 정보");

    await userEvent.click(screen.getByRole("button", { name: "온보딩" }));

    expect(screen.getByText("온보딩을 완료하지 않았습니다.")).toBeInTheDocument();
  });
});

describe("등록 기기", () => {
  it("lists two devices with the same platform and build as two rows, without a key clash", async () => {
    // The API sends no device id; two phones registered from the same build
    // and never seen since are identical row for row.
    const phone = { platform: "ios", app_version: "1.4.0", locale: "ko", is_active: true, last_seen_at: null };
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      render(<MiscTab user={member({ devices: [phone, { ...phone }] })} />);
      expect(screen.getAllByText("1.4.0")).toHaveLength(2);
      expect(error.mock.calls.flat().join(" ")).not.toMatch(/same key/);
    } finally {
      error.mockRestore();
    }
  });
});

describe("쿠폰 지급 내역", () => {
  it("marks a coupon voided when the queue was removed, and labels it 무효", () => {
    // SUBS-1: coupons are no longer queued behind a subscription. A grant that
    // was waiting was voided (never activated) and its code given back.
    const grant = {
      grant_id: "cpg_1",
      coupon_id: "cpn_1",
      batch_id: "cpb_1",
      batch_name: "제휴 30일",
      duration_days: 30,
      expires_at: null,
    };
    render(
      <MiscTab
        user={member({
          coupons: [
            { ...grant, status: "void", void_reason: "coupon_queue_removed" },
            { ...grant, grant_id: "cpg_2", status: "active", void_reason: null },
          ],
        })}
      />,
    );
    expect(screen.getByText("무효")).toBeInTheDocument();
    expect(screen.getAllByText("대기 폐지 · 코드 반환")).toHaveLength(1);
    expect(screen.queryByText("사용 대기")).not.toBeInTheDocument();
  });
});

describe("an admin account's tier", () => {
  it("does not call an admin with no tier row a super admin", async () => {
    userDetail.mockResolvedValue(member({ role: "admin", admin_role: null }) as never);
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <ToastProvider>
          <MemoryRouter initialEntries={["/users/usr_t"]}>
            <Routes>
              <Route path="/users/:userId" element={<UserDetailPage />} />
            </Routes>
          </MemoryRouter>
        </ToastProvider>
      </QueryClientProvider>,
    );
    expect(await screen.findByText("권한 등급 없음")).toBeInTheDocument();
    expect(screen.queryByText("최고 관리자")).toBeNull();
  });
});

describe("최근 청구서", () => {
  it("shows a partial refund under the total, and nothing extra when none was refunded", () => {
    // A partial refund leaves the invoice "결제 완료": the total alone read as
    // money kept.
    const invoice = {
      invoice_id: "inv_1",
      plan_name: "연간",
      total_cents: 99990,
      refunded_cents: 30000,
      currency: "KRW",
      status: "paid",
      paid_at: "2026-09-01T00:00:00Z",
      created_at: "2026-09-01T00:00:00Z",
    };
    render(
      <BillingTab
        user={member({
          recent_invoices: [invoice, { ...invoice, invoice_id: "inv_2", total_cents: 9900, refunded_cents: 0 }],
        })}
      />,
    );
    expect(screen.getByText("₩99,990")).toBeInTheDocument();
    expect(screen.getByText("환불 ₩30,000")).toBeInTheDocument();
    expect(screen.getByText("₩9,900")).toBeInTheDocument();
    expect(screen.getAllByText(/^환불 /)).toHaveLength(1);
  });
});
