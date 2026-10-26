/**
 * The notice editor keeps unsaved edits safe.
 *
 * Dirty = the draft differs from what the modal opened with. Dismissing a
 * dirty modal (취소, ✕, Escape, the backdrop) asks with the same wording as a
 * route change; a clean one just closes. A successful save closes the editor
 * and resets the baseline; a failed save keeps the edits and the guard.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Link, RouterProvider, createMemoryRouter, useLocation } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ToastProvider } from "../../hooks/ToastProvider";
import type { AdminNotice } from "../api";

const listNotices = vi.fn();
const updateNotice = vi.fn();

vi.mock("../api", async () => {
  const actual = await vi.importActual<typeof import("../api")>("../api");
  return {
    ...actual,
    adminApi: {
      ...actual.adminApi,
      listNotices: () => listNotices(),
      updateNotice: (id: string, b: unknown) => updateNotice(id, b),
    },
  };
});
vi.mock("../auth", () => ({ useAdminAuth: () => ({ can: () => true }) }));

const { NoticesPage } = await import("./Notices");

const NOTICE: AdminNotice = {
  notice_id: "ntc_1",
  translations: [{ locale: "ko", title: "점검 안내", body: "한 시간 동안 점검합니다." }],
  pinned: false,
  display_order: 0,
  published: true,
  published_at: "2026-09-01T00:00:00Z",
};

function Where() {
  return <div data-testid="where">{useLocation().pathname}</div>;
}

// The data router (as in the app), with a link standing in for the sidebar.
function renderPage() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const router = createMemoryRouter(
    [
      {
        path: "/notices",
        element: (
          <>
            <nav aria-label="사이드바">
              <Link to="/users">사용자</Link>
            </nav>
            <NoticesPage />
            <Where />
          </>
        ),
      },
      {
        path: "/users",
        element: (
          <>
            <h1>사용자 목록</h1>
            <Where />
          </>
        ),
      },
    ],
    { initialEntries: ["/notices"] },
  );
  render(
    <QueryClientProvider client={qc}>
      <ToastProvider>
        <RouterProvider router={router} />
      </ToastProvider>
    </QueryClientProvider>,
  );
  return router;
}

const editor = () => screen.queryByRole("dialog", { name: /공지 수정/ });
const prompts = () => screen.queryAllByText("저장하지 않은 변경이 있습니다");
const title = () => screen.getByLabelText(/제목 \(한국어\)/);
const stay = () => userEvent.click(screen.getByRole("button", { name: "계속 편집" }));
const leave = () => userEvent.click(screen.getByRole("button", { name: "나가기" }));

async function openEditor() {
  const router = renderPage();
  await screen.findByText("점검 안내");
  await userEvent.click(screen.getByRole("button", { name: "수정" }));
  expect(editor()).toBeInTheDocument();
  return router;
}

beforeEach(() => {
  listNotices.mockReset().mockResolvedValue({ items: [NOTICE] });
  updateNotice.mockReset().mockResolvedValue(NOTICE);
});

describe("notice editor guard", () => {
  it("asks before dismissing a dirty editor — 취소, ✕, Escape and the backdrop alike", async () => {
    await openEditor();
    await userEvent.type(title(), "!");

    await userEvent.click(screen.getByRole("button", { name: "취소" }));
    expect(prompts()).toHaveLength(1);
    await stay();
    await waitFor(() => expect(prompts()).toHaveLength(0));

    await userEvent.click(screen.getByRole("button", { name: "닫기" }));
    expect(prompts()).toHaveLength(1);
    await stay();
    await waitFor(() => expect(prompts()).toHaveLength(0));

    await userEvent.keyboard("{Escape}");
    expect(prompts()).toHaveLength(1);
    await stay();
    await waitFor(() => expect(prompts()).toHaveLength(0));

    fireEvent.mouseDown(document.querySelector(".hgadm-modal-overlay")!);
    expect(prompts()).toHaveLength(1);
    expect(editor()).toBeInTheDocument();
  });

  it("'계속 편집' keeps the editor open with the edit intact", async () => {
    await openEditor();
    await userEvent.type(title(), "!");
    await userEvent.keyboard("{Escape}");
    await stay();
    await waitFor(() => expect(prompts()).toHaveLength(0));
    expect(editor()).toBeInTheDocument();
    expect(title()).toHaveValue("점검 안내!");
  });

  it("'나가기' closes the editor and drops the edit", async () => {
    await openEditor();
    await userEvent.type(title(), "!");
    await userEvent.keyboard("{Escape}");
    await leave();
    await waitFor(() => expect(editor()).toBeNull());
    // Reopened from the record, not from the dropped draft.
    await userEvent.click(screen.getByRole("button", { name: "수정" }));
    expect(title()).toHaveValue("점검 안내");
    expect(updateNotice).not.toHaveBeenCalled();
  });

  it("closes a clean editor at once — typing and undoing it counts as clean", async () => {
    await openEditor();
    await userEvent.type(title(), "x");
    await userEvent.type(title(), "{Backspace}");
    await userEvent.click(screen.getByRole("button", { name: "취소" }));
    expect(prompts()).toHaveLength(0);
    expect(editor()).toBeNull();
  });

  it("a successful save resets the baseline: nothing asks afterwards", async () => {
    const router = await openEditor();
    await userEvent.type(title(), "!");
    await userEvent.click(screen.getByRole("button", { name: "저장" }));
    await waitFor(() => expect(updateNotice).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(editor()).toBeNull());

    await userEvent.click(screen.getByRole("button", { name: "수정" }));
    await userEvent.click(screen.getByRole("button", { name: "취소" }));
    expect(prompts()).toHaveLength(0);
    expect(editor()).toBeNull();

    await userEvent.click(screen.getByRole("link", { name: "사용자" }));
    expect(await screen.findByText("사용자 목록")).toBeInTheDocument();
    expect(prompts()).toHaveLength(0);
    expect(router.state.location.pathname).toBe("/users");
  });

  it("a failed save keeps the edits and still asks", async () => {
    updateNotice.mockRejectedValue(new Error("저장에 실패했어요 (테스트)"));
    await openEditor();
    await userEvent.type(title(), "!");
    await userEvent.click(screen.getByRole("button", { name: "저장" }));
    expect(await screen.findByText("저장에 실패했어요 (테스트)")).toBeInTheDocument();
    expect(editor()).toBeInTheDocument();
    expect(title()).toHaveValue("점검 안내!");

    await userEvent.keyboard("{Escape}");
    expect(prompts()).toHaveLength(1);
    await stay();
    expect(title()).toHaveValue("점검 안내!");
  });

  it("a route change while the editor is dirty asks exactly once", async () => {
    const router = await openEditor();
    await userEvent.type(title(), "!");
    void router.navigate("/users");
    await waitFor(() => expect(prompts()).toHaveLength(1));
    await stay();
    await waitFor(() => expect(prompts()).toHaveLength(0));
    expect(screen.getByTestId("where")).toHaveTextContent("/notices");
    expect(title()).toHaveValue("점검 안내!");

    void router.navigate("/users");
    await waitFor(() => expect(prompts()).toHaveLength(1));
    await leave();
    expect(await screen.findByText("사용자 목록")).toBeInTheDocument();
    expect(prompts()).toHaveLength(0);
  });
});
