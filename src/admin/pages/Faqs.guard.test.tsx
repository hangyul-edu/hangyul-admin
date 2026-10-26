/**
 * The FAQ editor keeps unsaved edits safe.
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
import type { AdminFaq } from "../api";

const listFaqs = vi.fn();
const updateFaq = vi.fn();
const deleteFaqTranslation = vi.fn();

vi.mock("../api", async () => {
  const actual = await vi.importActual<typeof import("../api")>("../api");
  return {
    ...actual,
    adminApi: {
      ...actual.adminApi,
      listFaqs: () => listFaqs(),
      updateFaq: (id: string, b: unknown) => updateFaq(id, b),
      deleteFaqTranslation: (id: string, l: string) => deleteFaqTranslation(id, l),
    },
  };
});
vi.mock("../auth", () => ({ useAdminAuth: () => ({ can: () => true }) }));

const { FaqsPage } = await import("./Faqs");

const FAQ: AdminFaq = {
  faq_id: "faq_1",
  category: "getting_started",
  order: 1,
  published: true,
  translations: [
    { locale: "en", question: "How do I sign up?", answer: "With email or social login." },
    { locale: "ko", question: "가입은 어떻게 하나요?", answer: "이메일 또는 소셜 로그인." },
  ],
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
        path: "/faqs",
        element: (
          <>
            <nav aria-label="사이드바">
              <Link to="/users">사용자</Link>
            </nav>
            <FaqsPage />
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
    { initialEntries: ["/faqs"] },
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

const editor = () => screen.queryByRole("dialog", { name: "FAQ 수정" });
const prompts = () => screen.queryAllByText("저장하지 않은 변경이 있습니다");
const question = () => screen.getByLabelText(/질문 \(한국어\)/);
const stay = () => userEvent.click(screen.getByRole("button", { name: "계속 편집" }));
const leave = () => userEvent.click(screen.getByRole("button", { name: "나가기" }));

async function openEditor() {
  const router = renderPage();
  await screen.findByText("가입은 어떻게 하나요?");
  await userEvent.click(screen.getByRole("button", { name: "수정" }));
  expect(editor()).toBeInTheDocument();
  return router;
}

beforeEach(() => {
  listFaqs.mockReset().mockResolvedValue({ items: [FAQ] });
  updateFaq.mockReset().mockResolvedValue(FAQ);
  deleteFaqTranslation.mockReset().mockResolvedValue(FAQ);
});

describe("FAQ editor guard", () => {
  it("asks before dismissing a dirty editor — 취소, ✕, Escape and the backdrop alike", async () => {
    await openEditor();
    await userEvent.type(question(), "!");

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
    await userEvent.type(question(), "!");
    await userEvent.keyboard("{Escape}");
    await stay();
    await waitFor(() => expect(prompts()).toHaveLength(0));
    expect(editor()).toBeInTheDocument();
    expect(question()).toHaveValue("가입은 어떻게 하나요?!");
  });

  it("'나가기' closes the editor and drops the edit", async () => {
    await openEditor();
    await userEvent.type(question(), "!");
    await userEvent.keyboard("{Escape}");
    await leave();
    await waitFor(() => expect(editor()).toBeNull());
    await userEvent.click(screen.getByRole("button", { name: "수정" }));
    expect(question()).toHaveValue("가입은 어떻게 하나요?");
    expect(updateFaq).not.toHaveBeenCalled();
  });

  it("closes a clean editor at once — publishing toggled off and on again counts as clean", async () => {
    await openEditor();
    const published = screen.getByRole("checkbox", { name: "저장과 동시에 게시" });
    await userEvent.click(published);
    await userEvent.click(published);
    await userEvent.click(screen.getByRole("button", { name: "취소" }));
    expect(prompts()).toHaveLength(0);
    expect(editor()).toBeNull();
  });

  it("a successful save resets the baseline: nothing asks afterwards", async () => {
    const router = await openEditor();
    await userEvent.type(question(), "!");
    await userEvent.click(screen.getByRole("button", { name: "저장" }));
    await waitFor(() => expect(updateFaq).toHaveBeenCalledTimes(1));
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
    updateFaq.mockRejectedValue(new Error("저장에 실패했어요 (테스트)"));
    await openEditor();
    await userEvent.type(question(), "!");
    await userEvent.click(screen.getByRole("button", { name: "저장" }));
    expect(await screen.findByText("저장에 실패했어요 (테스트)")).toBeInTheDocument();
    expect(editor()).toBeInTheDocument();
    expect(question()).toHaveValue("가입은 어떻게 하나요?!");

    await userEvent.keyboard("{Escape}");
    expect(prompts()).toHaveLength(1);
    await stay();
    expect(question()).toHaveValue("가입은 어떻게 하나요?!");
  });

  it("a route change while the editor is dirty asks exactly once", async () => {
    const router = await openEditor();
    await userEvent.type(question(), "!");
    void router.navigate("/users");
    await waitFor(() => expect(prompts()).toHaveLength(1));
    await stay();
    await waitFor(() => expect(prompts()).toHaveLength(0));
    expect(screen.getByTestId("where")).toHaveTextContent("/faqs");
    expect(question()).toHaveValue("가입은 어떻게 하나요?!");

    void router.navigate("/users");
    await waitFor(() => expect(prompts()).toHaveLength(1));
    await leave();
    expect(await screen.findByText("사용자 목록")).toBeInTheDocument();
    expect(prompts()).toHaveLength(0);
  });
});
