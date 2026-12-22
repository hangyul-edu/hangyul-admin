import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Link, RouterProvider, createMemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ToastProvider } from "../../hooks/ToastProvider";
import { NotificationsPage } from "./Notifications";
import { expectTextLimit } from "../../test/expectTextLimit";
import type { BroadcastJob, BroadcastJobDetail } from "../api";

const api = vi.hoisted(() => ({
  createBroadcast: vi.fn(),
  listBroadcasts: vi.fn(),
  getBroadcast: vi.fn(),
  cancelBroadcast: vi.fn(),
  retryBroadcast: vi.fn(),
}));
vi.mock("../api", async () => {
  const actual = await vi.importActual<typeof import("../api")>("../api");
  return { ...actual, adminApi: { ...actual.adminApi, ...api } };
});

function job(overrides: Partial<BroadcastJobDetail> = {}): BroadcastJobDetail {
  return {
    job_id: "bcj_000000000001",
    kind: "marketing_notice",
    status: "queued",
    title: "가을 할인",
    body: null,
    deep_link: null,
    image_url: null,
    dedup_key: null,
    total_recipients: 300,
    processed_count: 0,
    sent_count: 0,
    skipped_count: 0,
    failed_count: 0,
    unknown_count: 0,
    in_flight_count: 0,
    inbox_created_count: 0,
    retry_pending: false,
    attempts: 0,
    next_attempt_at: null,
    last_error: null,
    created_by_admin_id: "user_admin",
    created_at: "2026-12-23T01:00:00Z",
    started_at: null,
    finished_at: null,
    cancelled_at: null,
    outcomes: [],
    ...overrides,
  };
}

beforeEach(() => {
  for (const fn of Object.values(api)) fn.mockReset();
  api.listBroadcasts.mockResolvedValue({ items: [], total: 0 });
  api.getBroadcast.mockImplementation(async (jobId: string) => job({ job_id: jobId }));
});

// The data router (as in the app): the unsaved-changes guard blocks its
// navigations. A link stands in for the sidebar.
function renderPage() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const router = createMemoryRouter(
    [
      {
        path: "/notifications",
        element: (
          <>
            <nav aria-label="사이드바">
              <Link to="/users">사용자</Link>
            </nav>
            <NotificationsPage />
          </>
        ),
      },
      { path: "/users", element: <h1>사용자 목록</h1> },
    ],
    { initialEntries: ["/notifications"] },
  );
  return render(
    <QueryClientProvider client={qc}>
      <ToastProvider>
        <RouterProvider router={router} />
      </ToastProvider>
    </QueryClientProvider>,
  );
}

/** The device mock-up beside the form. */
function preview(): HTMLElement {
  return screen.getByText("미리보기").closest(".hgadm-card") as HTMLElement;
}

async function confirmSend(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole("button", { name: "발송하기" }));
  await user.click(screen.getByRole("button", { name: "발송" }));
}

describe("notification preview", () => {
  it("shows no icon or decorative image beside the title", () => {
    renderPage();
    // The slot previously held a gradient square — first with the glyph "한",
    // then the app mark. Neither is here now: the preview is text only.
    expect(preview().querySelector(".hgadm-brand-mark")).toBeNull();
    expect(preview().querySelector("svg")).toBeNull();
    expect(preview().querySelector("img")).toBeNull();
  });

  it("leaves no gap where the icon used to sit", () => {
    renderPage();
    // The row was a flex container whose gap and alignment existed only to
    // place the icon. With one child left, that spacing would show as an
    // indent before the title.
    const title = screen.getByText("알림 제목");
    const box = title.closest(".hgadm-push-preview") as HTMLElement;
    expect(box).not.toBeNull();
    // Title and body stack in one plain block: no flex row, no gap before the title.
    expect(box.className).not.toMatch(/hgadm-row|hgadm-note/);
  });

  it("previews the title and body the admin is typing", async () => {
    const user = userEvent.setup();
    renderPage();
    expect(preview().textContent).toContain("알림 제목");

    await user.type(screen.getByLabelText(/제목/), "점검 안내");
    expect(preview().textContent).toContain("점검 안내");
    // The placeholder gives way to the real copy.
    expect(preview().textContent).not.toContain("알림 제목");
  });

  it("asks before leaving with a draft typed but not sent; a clean form leaves at once", async () => {
    const user = userEvent.setup();
    const { unmount } = renderPage();
    await user.click(screen.getByRole("link", { name: "사용자" }));
    expect(await screen.findByRole("heading", { name: "사용자 목록" })).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).toBeNull();
    unmount();

    renderPage();
    await user.type(screen.getByLabelText(/제목/), "점검 안내");
    await user.click(screen.getByRole("link", { name: "사용자" }));
    const dialog = await screen.findByRole("dialog");
    expect(dialog).toHaveTextContent("저장하지 않은 변경이 있습니다");
    await user.click(screen.getByRole("button", { name: "계속 편집" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(screen.getByLabelText(/제목/)).toHaveValue("점검 안내");

    await user.click(screen.getByRole("link", { name: "사용자" }));
    await user.click(screen.getByRole("button", { name: "나가기" }));
    expect(await screen.findByRole("heading", { name: "사용자 목록" })).toBeInTheDocument();
  });
});

describe("queuing a broadcast", () => {
  it("queues a job instead of waiting for the send, and clears the draft", async () => {
    const user = userEvent.setup();
    api.createBroadcast.mockResolvedValueOnce(job({ kind: "marketing_push", title: "가을 할인" }));
    renderPage();
    await user.type(screen.getByLabelText(/제목/), "가을 할인");
    await user.type(screen.getByLabelText(/^이미지 URL/), "https://cdn.example/a.png");
    await confirmSend(user);

    expect(api.createBroadcast).toHaveBeenCalledTimes(1);
    expect(api.createBroadcast).toHaveBeenCalledWith(
      expect.objectContaining({
        kind: "marketing_push",
        title: "가을 할인",
        image_url: "https://cdn.example/a.png",
        dedup_key: undefined,
        idempotency_key: expect.any(String),
      }),
    );
    expect(await screen.findByText("발송을 시작했어요. 진행 상황은 아래에서 확인할 수 있어요.")).toBeInTheDocument();
    expect(await screen.findByText(/발송 진행 상황/)).toBeInTheDocument();
    expect(screen.getByLabelText(/제목/)).toHaveValue("");
  });

  it("sends the same idempotency key again after a failed request, and a new one for the next draft", async () => {
    const user = userEvent.setup();
    api.createBroadcast
      .mockRejectedValueOnce(new Error("network down"))
      .mockResolvedValueOnce(job())
      .mockResolvedValueOnce(job({ job_id: "bcj_000000000002", title: "겨울 할인" }));
    renderPage();
    await user.click(screen.getByRole("button", { name: "마케팅 알림 (인앱)" }));
    // The inbox notice is pushed as well.
    expect(screen.getByText(/푸시도 함께 보냅니다/)).toBeInTheDocument();
    await user.type(screen.getByLabelText(/제목/), "가을 할인");

    await confirmSend(user); // the answer is lost
    await confirmSend(user); // the operator sends again
    const [first, retry] = api.createBroadcast.mock.calls.map((c) => c[0].idempotency_key as string);
    expect(first).toBeTruthy();
    // The server answers the retry with the job the first request may have
    // queued, rather than queuing it twice.
    expect(retry).toBe(first);

    await user.type(screen.getByLabelText(/제목/), "겨울 할인");
    await confirmSend(user);
    expect(api.createBroadcast.mock.calls[2][0].idempotency_key).not.toBe(first);
  });

  it("an edit after a failed request is a new draft with a new key", async () => {
    const user = userEvent.setup();
    api.createBroadcast.mockRejectedValueOnce(new Error("network down")).mockResolvedValueOnce(job());
    renderPage();
    await user.type(screen.getByLabelText(/제목/), "가을 할인");
    await confirmSend(user);
    await user.type(screen.getByLabelText(/^본문/), "50%");
    await confirmSend(user);
    const [first, second] = api.createBroadcast.mock.calls.map((c) => c[0].idempotency_key as string);
    expect(second).not.toBe(first);
  });

  it("sends the campaign key only with inbox broadcasts", async () => {
    const user = userEvent.setup();
    api.createBroadcast.mockResolvedValueOnce(job({ kind: "announcement" }));
    renderPage();
    await user.click(screen.getByRole("button", { name: "서비스 공지 (인앱)" }));
    await user.type(screen.getByLabelText(/제목/), "점검 안내");
    await user.type(screen.getByLabelText(/^캠페인 키/), "maint-1223");
    await confirmSend(user);
    expect(api.createBroadcast).toHaveBeenCalledWith(
      expect.objectContaining({ kind: "announcement", dedup_key: "maint-1223", image_url: undefined }),
    );
  });
});

describe("following a job", () => {
  it("polls a running job until it completes, with its counts", async () => {
    const user = userEvent.setup();
    const created = job({ status: "queued" });
    api.createBroadcast.mockResolvedValueOnce(created);
    api.getBroadcast
      .mockResolvedValueOnce(job({ status: "running", processed_count: 200, sent_count: 180, skipped_count: 20 }))
      .mockResolvedValue(
        job({
          status: "completed",
          processed_count: 300,
          sent_count: 270,
          skipped_count: 28,
          failed_count: 2,
          inbox_created_count: 300,
          started_at: "2026-12-23T01:00:05Z",
          finished_at: "2026-12-23T01:02:00Z",
          outcomes: [
            { status: "sent", detail: null, count: 270 },
            { status: "skipped", detail: "quiet_hours", count: 28 },
            { status: "failed", detail: "1/1 devices; MessageRateExceeded", count: 2 },
          ],
        }),
      );
    renderPage();
    await user.type(screen.getByLabelText(/제목/), "가을 할인");
    await confirmSend(user);

    expect(await screen.findByText("대상 300명 중 200명 처리")).toBeInTheDocument();
    expect(screen.getByRole("progressbar", { name: "발송 진행률" })).toHaveAttribute("value", "200");
    expect(screen.getByRole("button", { name: "발송 취소" })).toBeInTheDocument();

    // Re-read while it runs, until it is done.
    expect(await screen.findByText("대상 300명 중 300명 처리", undefined, { timeout: 5000 })).toBeInTheDocument();
    expect(screen.getByText("건너뜀 · 방해 금지 시간대")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "발송 취소" })).toBeNull();
    // Two recipients failed: they can be sent again.
    expect(screen.getByRole("button", { name: "실패 대상 재발송" })).toBeInTheDocument();
  });

  it("cancels a running job and retries a failed one", async () => {
    const user = userEvent.setup();
    const running = job({ job_id: "bcj_run", status: "running", processed_count: 100 });
    const failed = job({
      job_id: "bcj_fail",
      status: "failed",
      last_error: "RuntimeError: provider down",
      attempts: 5,
    });
    api.listBroadcasts.mockResolvedValue({ items: [running, failed], total: 2 });
    api.getBroadcast.mockImplementation(async (jobId: string) => (jobId === "bcj_run" ? running : failed));
    api.cancelBroadcast.mockResolvedValueOnce({ ...running, status: "cancelled" } satisfies BroadcastJob);
    api.retryBroadcast.mockResolvedValueOnce({ ...failed, status: "queued" } satisfies BroadcastJob);
    renderPage();

    const history = (await screen.findByText("발송 내역")).closest(".hgadm-card") as HTMLElement;
    await waitFor(() => expect(within(history).getAllByRole("row")).toHaveLength(3));
    const rows = within(history).getAllByRole("row");
    expect(within(rows[1]).getByText("발송 중")).toBeInTheDocument();
    expect(within(rows[2]).getByText("실패")).toBeInTheDocument();

    await user.click(rows[1]);
    await user.click(await screen.findByRole("button", { name: "발송 취소" }));
    expect(api.cancelBroadcast).toHaveBeenCalledWith("bcj_run");
    expect(await screen.findByText("발송을 취소했어요. 이미 시작된 묶음까지만 발송됩니다.")).toBeInTheDocument();

    await user.click(rows[2]);
    expect(await screen.findByText("마지막 오류: RuntimeError: provider down")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "이어서 발송" }));
    expect(api.retryBroadcast).toHaveBeenCalledWith("bcj_fail");
  });
});

describe("field limits match the API (BroadcastJobCreate)", () => {
  const sendButton = () => screen.getByRole("button", { name: "발송하기" });
  const field = (name: RegExp) => screen.getByRole("textbox", { name });

  it("title, 200: a paste over it is kept and blocks sending; at it, sends whole", async () => {
    const user = userEvent.setup();
    api.createBroadcast.mockResolvedValue(job());
    renderPage();
    await user.click(screen.getByRole("button", { name: "마케팅 알림 (인앱)" }));
    await expectTextLimit(field(/^제목/), 200, { save: sendButton });
    await user.click(sendButton());
    await user.click(screen.getByRole("button", { name: "발송" }));
    await waitFor(() =>
      expect(api.createBroadcast).toHaveBeenLastCalledWith(expect.objectContaining({ title: "가".repeat(200) })),
    );
  });

  it.each([
    [/^본문/, 1000, "push"],
    [/^이동 링크/, 500, "push"],
    [/^이미지 URL/, 500, "push"],
    [/^캠페인 키/, 120, "notice"],
  ] as const)("%s, %i", async (name, limit, kind) => {
    const user = userEvent.setup();
    renderPage();
    if (kind === "notice") await user.click(screen.getByRole("button", { name: "마케팅 알림 (인앱)" }));
    await user.type(field(/^제목/), "가을 할인");
    await expectTextLimit(field(name), limit, { save: sendButton });
  });
});
