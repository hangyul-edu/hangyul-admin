import type { MockApi } from "./api";

/** The dashboard, with a figure or two to look for. */
export function mockDashboard(api: MockApi): void {
  const month = "2026-06";
  api
    .on("GET /admin/metrics/overview", {
      generated_at: "2026-06-15T03:00:00Z",
      users: { total: 4321, active: 4000, new_today: 7 },
      ai: { llm_cost_month_usd: "12.50" },
      revenue: { this_month: month, by_currency: [{ currency: "krw", this_month_cents: 990000 }] },
      recent_signups: [
        { user_id: "user_kim", email: "kim@example.test", name: "김하늘", created_at: "2026-06-15T01:00:00Z" },
      ],
    })
    .on("GET /admin/metrics/timeseries", ({ query }: { query: Record<string, string> }) => ({
      metric: query.metric,
      days: Number(query.days),
      points: [
        { date: "2026-06-14", value: 3 },
        { date: "2026-06-15", value: 7 },
      ],
    }))
    .on("GET /admin/metrics/monthly-revenue", {
      current_month: month,
      months: 6,
      series: [{ currency: "krw", points: [{ month, value_cents: 990000 }] }],
    });
}

export const MEMBER = {
  user_id: "user_kim",
  email: "kim@example.test",
  email_valid: true,
  name: "김하늘",
  nickname: "하늘이",
  phone_masked: "+82 10-****-5678",
  role: "member",
  status: "active",
  created_at: "2026-05-01T00:00:00Z",
  has_password: true,
};

/** The member directory: finds MEMBER by any part of the email. */
export function mockMembers(api: MockApi): void {
  const { user_id, email, name, nickname, phone_masked, role, status, created_at, has_password } = MEMBER;
  const row = { user_id, email, name, nickname, phone_masked, role, status, created_at, has_password };
  api
    .on("GET /admin/users", ({ query }: { query: Record<string, string> }) => {
      const items = !query.q || email.includes(query.q) ? [row] : [];
      return { items, total: items.length, page: Number(query.page ?? 1), page_size: 25 };
    })
    .on("GET /admin/users/{user_id}", MEMBER);
}
