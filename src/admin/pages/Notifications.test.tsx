import { describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Link, RouterProvider, createMemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ToastProvider } from "../../hooks/ToastProvider";
import { NotificationsPage } from "./Notifications";
import { expectTextLimit } from "../../test/expectTextLimit";
import { adminApi } from "../api";

const { sendMarketingNotice } = vi.hoisted(() => ({ sendMarketingNotice: vi.fn() }));
vi.mock("../api", async () => {
  const actual = await vi.importActual<typeof import("../api")>("../api");
  return { ...actual, adminApi: { ...actual.adminApi, sendMarketingPush: vi.fn(), sendMarketingNotice } };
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

describe("inbox broadcast", () => {
  it("says it also pushes, and re-sends a failed broadcast under the same campaign key", async () => {
    const user = userEvent.setup();
    sendMarketingNotice
      .mockRejectedValueOnce(new Error("timeout"))
      .mockResolvedValueOnce({ created: 3 })
      .mockResolvedValueOnce({ created: 5 });
    renderPage();
    await user.click(screen.getByRole("button", { name: "마케팅 알림 (인앱)" }));
    // The inbox notice is pushed as well (it used to claim it was not).
    expect(screen.getByText(/푸시도 함께 보냅니다/)).toBeInTheDocument();

    await user.type(screen.getByLabelText(/제목/), "가을 할인");
    const send = async () => {
      await user.click(screen.getByRole("button", { name: "발송하기" }));
      await user.click(screen.getByRole("button", { name: "발송" }));
    };
    await send(); // fails partway
    await send(); // the operator retries
    expect(sendMarketingNotice).toHaveBeenCalledTimes(2);
    const [first, retry] = sendMarketingNotice.mock.calls.map((c) => c[0].dedup_key as string);
    expect(first).toBeTruthy();
    // Users the failed run already reached are skipped, not posted twice.
    expect(retry).toBe(first);

    // A new campaign after the success gets a new key.
    await user.type(screen.getByLabelText(/제목/), "겨울 할인");
    await send();
    expect(sendMarketingNotice.mock.calls[2][0].dedup_key).not.toBe(first);
  });
});

describe("marketing push", () => {
  it("does not report a send that reached no device as done: the draft stays, and a retry warns of duplicates", async () => {
    // The endpoint answers 200 with sent_count 0 when its fan-out failed (it
    // only logs the error), as well as when nobody is eligible.
    const sendMarketingPush = vi.mocked(adminApi.sendMarketingPush);
    sendMarketingPush.mockResolvedValueOnce({ sent_count: 0 }).mockResolvedValueOnce({ sent_count: 12 });
    const user = userEvent.setup();
    renderPage();
    await user.type(screen.getByLabelText(/제목/), "가을 할인");
    await user.click(screen.getByRole("button", { name: "발송하기" }));
    await user.click(screen.getByRole("button", { name: "발송" }));

    expect(await screen.findByText(/푸시를 받은 기기가 없어요/)).toBeInTheDocument();
    expect(screen.queryByText("발송이 완료되었어요.")).toBeNull();
    expect(screen.getByLabelText(/제목/)).toHaveValue("가을 할인");

    await user.click(screen.getByRole("button", { name: "발송하기" }));
    expect(await screen.findByText(/다시 보내면 중복으로 받게 됩니다/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "발송" }));
    expect(await screen.findByText("푸시를 12개 기기에 발송했어요.")).toBeInTheDocument();
    expect(screen.getByLabelText(/제목/)).toHaveValue("");
  });
});

describe("field limits match the API (MarketingPushRequest / BroadcastRequest)", () => {
  const sendButton = () => screen.getByRole("button", { name: "발송하기" });
  const field = (name: RegExp) => screen.getByRole("textbox", { name });

  it("title, 200: a paste over it is kept and blocks sending; at it, sends whole", async () => {
    const user = userEvent.setup();
    sendMarketingNotice.mockResolvedValue({ created: 1 });
    renderPage();
    await user.click(screen.getByRole("button", { name: "마케팅 알림 (인앱)" }));
    await expectTextLimit(field(/^제목/), 200, { save: sendButton });
    await user.click(sendButton());
    await user.click(screen.getByRole("button", { name: "발송" }));
    await waitFor(() =>
      expect(sendMarketingNotice).toHaveBeenLastCalledWith(expect.objectContaining({ title: "가".repeat(200) })),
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
