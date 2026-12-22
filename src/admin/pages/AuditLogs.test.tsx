/**
 * The Activity History table and its detail drawer.
 *
 * `styles/ipWrapping.test.ts` proves `.hgadm-ip` stops an address wrapping;
 * these prove the page actually asks for it. Without this pair the styling
 * could be perfect and unused, or applied in the table and forgotten in the
 * drawer — which is how the two places drift apart.
 */
import { describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ToastProvider } from "../../hooks/ToastProvider";
import { AuditLogsPage } from "./AuditLogs";
import { expectTextLimit } from "../../test/expectTextLimit";
import { adminApi } from "../api";
import type { AuditLogEntry } from "../api";

vi.mock("../api", async () => {
  const actual = await vi.importActual<typeof import("../api")>("../api");
  return { ...actual, adminApi: { ...actual.adminApi, listAuditLogs: vi.fn() } };
});

vi.mock("../auth", () => ({ useAdminAuth: () => ({ can: () => true }) }));

const listAuditLogs = vi.mocked(adminApi.listAuditLogs);

function entry(overrides: Partial<AuditLogEntry> = {}): AuditLogEntry {
  return {
    id: 1,
    actor_type: "admin",
    actor_id: "usr_admin",
    actor_name: "김하늘",
    actor_email: "haneul@talkhangyul.co.kr",
    action: "POST /admin/admins",
    object_type: "admin",
    object_id: "usr_target",
    user_id: "usr_target",
    request_id: "req_1",
    ip_address: "203.0.113.42",
    before: null,
    after: null,
    occurred_at: "2026-09-10T04:05:00Z",
    ...overrides,
  };
}

function renderPage(rows: AuditLogEntry[]) {
  listAuditLogs.mockResolvedValue({ items: rows, total: rows.length, page: 1, page_size: 25 });
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <ToastProvider>
        <MemoryRouter initialEntries={["/audit-logs"]}>
          <AuditLogsPage />
        </MemoryRouter>
      </ToastProvider>
    </QueryClientProvider>,
  );
}

describe("the IP column", () => {
  it("marks the address so it cannot wrap", async () => {
    renderPage([entry()]);
    const ip = await screen.findByText("203.0.113.42");
    expect(ip).toHaveClass("hgadm-ip");
  });

  it("marks a full-length IPv6 the same way", async () => {
    const ipv6 = "2001:0db8:85a3:0000:0000:8a2e:0370:7334";
    renderPage([entry({ ip_address: ipv6 })]);
    expect(await screen.findByText(ipv6)).toHaveClass("hgadm-ip");
  });

  it("keeps the monospace class as well, so the column still aligns", async () => {
    renderPage([entry()]);
    expect(await screen.findByText("203.0.113.42")).toHaveClass("hgadm-cell-mono");
  });

  it("renders an em dash for a row with no address", async () => {
    renderPage([entry({ ip_address: null })]);
    await screen.findByText("관리자 권한 부여");
    expect(screen.getByText("—")).toBeInTheDocument();
  });
});

describe("the detail drawer", () => {
  it("marks the address there too", async () => {
    const user = userEvent.setup();
    renderPage([entry()]);
    await user.click(await screen.findByText("관리자 권한 부여"));

    // Two now: the row behind the dialog, and the dialog's own.
    await waitFor(() => expect(screen.getAllByText("203.0.113.42")).toHaveLength(2));
    for (const node of screen.getAllByText("203.0.113.42")) {
      expect(node).toHaveClass("hgadm-ip");
    }
  });

  it("labels the field IP, since the user agent is not exposed", async () => {
    const user = userEvent.setup();
    renderPage([entry()]);
    await user.click(await screen.findByText("관리자 권한 부여"));

    // "IP" is also the table's column header, so look at the drawer's own
    // definition terms rather than at every match on the page.
    await screen.findByText("대상 사용자");
    const terms = [...document.querySelectorAll("dt")].map((d) => d.textContent);
    expect(terms).toContain("IP");
    expect(terms).not.toContain("IP / UA");
  });
});

describe("internal ids", () => {
  it("never shows the object's, the user's or the request's id", async () => {
    const user = userEvent.setup();
    renderPage([entry()]);
    await user.click(await screen.findByText("관리자 권한 부여"));
    await screen.findByText("대상 사용자");

    expect(document.body.textContent).not.toMatch(/usr_target|usr_admin|req_1/);
    expect(screen.getAllByText("관리자 권한").length).toBeGreaterThan(0);
    expect(screen.getByRole("link", { name: "회원 보기" })).toHaveAttribute("href", "/users/usr_target");
  });
});

describe("the action column", () => {
  it("leads with the operation and keeps the endpoint below it", async () => {
    renderPage([entry()]);
    expect(await screen.findByText("관리자 권한 부여")).toBeInTheDocument();
    expect(screen.getByText("POST /admin/admins")).toBeInTheDocument();
  });
});

describe("a row from the server CLI", () => {
  const cli = entry({
    actor_type: "cli",
    actor_id: null,
    actor_name: null,
    actor_email: null,
    action: "CLI promote-super-admin",
    ip_address: null,
    before: { state: { role: "member", admin_role: null } },
    after: {
      state: { role: "admin", admin_role: "super_admin" },
      operator: { login: "ec2-user", run_as: "hangyul", host: "ip-10-0-0-12" },
    },
  });

  it("names who ran it on the server and marks it 서버 CLI", async () => {
    renderPage([cli]);
    expect(await screen.findByText("최고 관리자 지정 (서버 CLI)")).toBeInTheDocument();
    expect(screen.getByText("ec2-user (hangyul 계정)@ip-10-0-0-12")).toBeInTheDocument();
    expect(screen.getAllByText("서버 CLI").length).toBeGreaterThan(0);
    expect(screen.getByText("일반 → 최고 관리자")).toBeInTheDocument();

    await userEvent.click(screen.getByText("최고 관리자 지정 (서버 CLI)"));
    expect(await screen.findByText("ec2-user (hangyul 계정)@ip-10-0-0-12 (서버 CLI)")).toBeInTheDocument();
  });

  it("can be filtered to on its own", async () => {
    renderPage([cli]);
    await screen.findByText("최고 관리자 지정 (서버 CLI)");
    await userEvent.click(screen.getByRole("button", { name: /수행자: 전체/ }));
    await userEvent.click(screen.getByRole("option", { name: "서버 CLI" }));
    await waitFor(() => expect(listAuditLogs).toHaveBeenLastCalledWith(expect.objectContaining({ actor_type: "cli" })));
  });
});

describe("rows the billing code writes", () => {
  // A member's own "pay now" retry: billing audits it with actor_type "user".
  const memberRetry = entry({
    actor_type: "user",
    actor_id: "usr_member",
    actor_name: "이도윤",
    actor_email: "doyun@example.com",
    action: "billing.invoice_retry",
    object_type: "invoice",
    ip_address: null,
  });

  it("names the action and says a member did it", async () => {
    renderPage([memberRetry]);
    expect(await screen.findByText("청구서 결제 재시도")).toBeInTheDocument();
    expect(screen.getByText("billing.invoice_retry")).toBeInTheDocument();
    expect(screen.getByText("회원")).toBeInTheDocument();
    expect(screen.getByRole("columnheader", { name: "수행자" })).toBeInTheDocument();
  });

  it("names the provider or the job behind a webhook or system row, not an account", async () => {
    renderPage([
      entry({
        id: 2,
        actor_type: "webhook",
        actor_id: "toss_card",
        actor_name: null,
        actor_email: null,
        action: "payment.refunded_at_provider",
        object_type: "payment",
      }),
      entry({
        id: 3,
        actor_type: "system",
        actor_id: "dunning",
        actor_name: null,
        actor_email: null,
        action: "dunning.sent",
      }),
    ]);
    expect(await screen.findByText("결제사에서 처리된 환불 기록")).toBeInTheDocument();
    expect(screen.getByText("토스페이먼츠 카드")).toBeInTheDocument();
    expect(screen.getByText("결제 실패 안내")).toBeInTheDocument();
    expect(screen.queryByText("(이름 없는 계정)")).not.toBeInTheDocument();
  });

  it("names a contact-lookup lockout and the guard that wrote it", async () => {
    renderPage([
      entry({
        id: 4,
        actor_type: "system",
        actor_id: "contact_lookup",
        actor_name: null,
        actor_email: null,
        action: "social.contact_lookup_locked",
        object_type: "user",
      }),
    ]);
    expect(await screen.findByText("전화번호 친구 찾기 잠금 (의심스러운 대량 조회)")).toBeInTheDocument();
    expect(screen.getByText("전화번호 친구 찾기 보호")).toBeInTheDocument();
  });

  it("can be filtered to members' own actions", async () => {
    renderPage([memberRetry]);
    await screen.findByText("청구서 결제 재시도");
    await userEvent.click(screen.getByRole("button", { name: /수행자: 전체/ }));
    await userEvent.click(screen.getByRole("option", { name: "회원" }));
    await waitFor(() =>
      expect(listAuditLogs).toHaveBeenLastCalledWith(expect.objectContaining({ actor_type: "user" })),
    );
  });
});

describe("the 시각 column", () => {
  it("splits the date and the time onto two lines, down to the second", async () => {
    // 04:05:42Z is 13:05:42 in Seoul. Seconds matter here: two admin actions
    // within a minute have to be told apart and put in order.
    const { container } = renderPage([entry({ occurred_at: "2026-09-10T04:05:42Z" })]);
    await screen.findByText("관리자 권한 부여");

    const time = container.querySelector("time")!;
    expect(time.getAttribute("datetime")).toBe("2026-09-10T04:05:42Z");
    expect(time.querySelector(".hgadm-timestamp__date")?.textContent).toBe("2026. 09. 10.");
    expect(time.querySelector(".hgadm-timestamp__time")?.textContent).toBe("오후 01:05:42");
  });

  it("uses the same two lines in the detail drawer", async () => {
    // The drawer used to format its own copy; the two are one component now.
    const user = userEvent.setup();
    renderPage([entry({ occurred_at: "2026-09-10T04:05:42Z" })]);
    await user.click(await screen.findByText("관리자 권한 부여"));

    await waitFor(() => expect(document.querySelectorAll("time")).toHaveLength(2));
    for (const time of document.querySelectorAll("time")) {
      expect(time.querySelector(".hgadm-timestamp__date")?.textContent).toBe("2026. 09. 10.");
      expect(time.querySelector(".hgadm-timestamp__time")?.textContent).toBe("오후 01:05:42");
    }
  });
});

describe("a row the payment provider's webhook wrote", () => {
  // Billing records a refund or payment the provider settled with
  // actor_type "webhook" — the row to find when reconciling a refund.
  const webhook = entry({
    actor_type: "webhook",
    actor_id: null,
    actor_name: null,
    actor_email: null,
    action: "payment.refund",
    ip_address: null,
  });

  it("names the actor type instead of showing the raw value", async () => {
    renderPage([webhook]);
    expect(await screen.findByText("결제사 웹훅")).toBeInTheDocument();
    expect(screen.queryByText("webhook")).not.toBeInTheDocument();
  });

  it("can be filtered to on its own", async () => {
    renderPage([webhook]);
    await screen.findByText("결제사 웹훅");
    await userEvent.click(screen.getByRole("button", { name: /수행자: 전체/ }));
    await userEvent.click(screen.getByRole("option", { name: "결제사 웹훅" }));
    await waitFor(() =>
      expect(listAuditLogs).toHaveBeenLastCalledWith(expect.objectContaining({ actor_type: "webhook" })),
    );
  });
});

describe("the 작업 search", () => {
  it("holds a pasted route over the API's 64-character cap in the box, flagged, and never sends it (422)", async () => {
    renderPage([entry()]);
    await expectTextLimit(await screen.findByPlaceholderText("작업 검색 (예: PATCH /admin/users)"), 64);
    await waitFor(() =>
      expect(listAuditLogs).toHaveBeenLastCalledWith(expect.objectContaining({ action: "가".repeat(64) })),
    );
    expect(listAuditLogs.mock.calls.every(([p]) => [...String(p.action ?? "")].length <= 64)).toBe(true);
  });
});
