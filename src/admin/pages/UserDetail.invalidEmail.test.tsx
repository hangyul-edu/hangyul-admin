/**
 * An older account can hold an email address the API no longer accepts
 * (`email_valid: false`, e.g. `user@localhost`). The 개요 tab shows the address
 * as stored and marks it invalid, so support knows mail may not reach it.
 */
import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { OverviewTab } from "./userDetail/tabs";
import type { AdminUserDetail } from "../api";

function member(overrides: Partial<AdminUserDetail> = {}): AdminUserDetail {
  return {
    user_id: "usr_t",
    email: "legacy@localhost",
    email_valid: false,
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
    accounts: [],
    onboarding: null,
    learning: {
      current_streak: 0,
      best_streak: 0,
      last_active_date: null,
      total_minutes: 0,
      sessions_30d: 0,
      tracks: [],
      daily_sentence_goal: 5,
      daily_question_goal: 5,
      effective_daily_sentence_goal: 5,
      effective_daily_question_goal: 5,
    },
    gamification: {
      points_total: 0,
      season_points: 0,
      league_tier: null,
      league_season_id: null,
      attendance_days_30d: 0,
    },
    ...overrides,
  } as unknown as AdminUserDetail;
}

function renderOverview(user: AdminUserDetail) {
  return render(
    <MemoryRouter>
      <OverviewTab user={user} back={{ to: "/users", label: "회원 목록" }} />
    </MemoryRouter>,
  );
}

describe("개요 — an invalid stored email", () => {
  it("shows the address as stored and marks it invalid", () => {
    renderOverview(member());
    expect(screen.getByText("legacy@localhost", { exact: false })).toBeInTheDocument();
    expect(screen.getByText("유효하지 않은 이메일")).toBeInTheDocument();
  });

  it.each([
    ["a valid address", { email: "t@talkhangyul.co.kr", email_valid: true }],
    ["an older server without the flag", { email: "t@talkhangyul.co.kr", email_valid: undefined }],
  ])("marks nothing for %s", (_label, overrides) => {
    renderOverview(member(overrides));
    expect(screen.getByText("t@talkhangyul.co.kr")).toBeInTheDocument();
    expect(screen.queryByText("유효하지 않은 이메일")).not.toBeInTheDocument();
  });
});
