import { afterEach, describe, expect, it, vi } from "vitest";
import { useState } from "react";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Link, RouterProvider, createMemoryRouter, useLocation } from "react-router-dom";
import { useUnsavedChangesGuard } from "./useUnsavedChangesGuard";

/** A page with one field: dirty while it holds text, '저장' empties it. */
function EditorPage() {
  const [text, setText] = useState("");
  const guard = useUnsavedChangesGuard(text !== "");
  return (
    <div>
      <nav>
        <Link to="/users">사용자</Link>
      </nav>
      <label>
        이름
        <input value={text} onChange={(e) => setText(e.target.value)} />
      </label>
      <button type="button" onClick={() => setText("")}>
        저장
      </button>
      {guard.dialog}
    </div>
  );
}

function Where() {
  return <div data-testid="where">{useLocation().pathname}</div>;
}

function renderAt(entries = ["/edit"]) {
  const router = createMemoryRouter(
    [
      {
        path: "/edit",
        element: (
          <>
            <EditorPage />
            <Where />
          </>
        ),
      },
      {
        path: "/users",
        element: (
          <>
            <div>사용자 목록</div>
            <Where />
          </>
        ),
      },
    ],
    { initialEntries: entries, initialIndex: entries.length - 1 },
  );
  const view = render(<RouterProvider router={router} />);
  return { ...view, router };
}

const where = () => screen.getByTestId("where");
const field = () => screen.getByLabelText("이름");
const dialog = () => screen.findByRole("dialog");

describe("useUnsavedChangesGuard", () => {
  afterEach(() => vi.restoreAllMocks());

  it("holds a link navigation while dirty; '계속 편집' stays with the edits intact", async () => {
    renderAt();
    await userEvent.type(field(), "abc");
    await userEvent.click(screen.getByRole("link", { name: "사용자" }));
    const d = await dialog();
    expect(d).toHaveTextContent("저장하지 않은 변경이 있습니다");
    await userEvent.click(screen.getByRole("button", { name: "계속 편집" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(where()).toHaveTextContent("/edit");
    expect(field()).toHaveValue("abc");
  });

  it("'나가기' lets the held navigation go", async () => {
    renderAt();
    await userEvent.type(field(), "abc");
    await userEvent.click(screen.getByRole("link", { name: "사용자" }));
    await dialog();
    await userEvent.click(screen.getByRole("button", { name: "나가기" }));
    expect(await screen.findByText("사용자 목록")).toBeInTheDocument();
    expect(where()).toHaveTextContent("/users");
  });

  it("asks nothing when the form is clean", async () => {
    renderAt();
    await userEvent.click(screen.getByRole("link", { name: "사용자" }));
    expect(await screen.findByText("사용자 목록")).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("asks nothing once the edits were saved", async () => {
    renderAt();
    await userEvent.type(field(), "abc");
    await userEvent.click(screen.getByRole("button", { name: "저장" }));
    await userEvent.click(screen.getByRole("link", { name: "사용자" }));
    expect(await screen.findByText("사용자 목록")).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("holds the browser's back button and a programmatic navigate too", async () => {
    const { router } = renderAt(["/users", "/edit"]);
    await userEvent.type(field(), "abc");
    void router.navigate(-1);
    await dialog();
    await userEvent.click(screen.getByRole("button", { name: "계속 편집" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(where()).toHaveTextContent("/edit");

    void router.navigate("/users");
    await dialog();
    await userEvent.click(screen.getByRole("button", { name: "나가기" }));
    expect(await screen.findByText("사용자 목록")).toBeInTheDocument();
  });

  it("warns on tab close only while dirty, and lets go on unmount", async () => {
    const add = vi.spyOn(window, "addEventListener");
    const remove = vi.spyOn(window, "removeEventListener");
    const unloadCalls = (spy: typeof add) => spy.mock.calls.filter(([type]) => type === "beforeunload").length;

    const { unmount } = renderAt();
    expect(unloadCalls(add)).toBe(0);

    await userEvent.type(field(), "a");
    expect(unloadCalls(add)).toBe(1);
    expect(unloadCalls(remove)).toBe(0);

    await userEvent.clear(field());
    expect(unloadCalls(remove)).toBe(1);

    await userEvent.type(field(), "b");
    expect(unloadCalls(add)).toBe(2);
    unmount();
    expect(unloadCalls(remove)).toBe(2);
  });
});

/* ---------- useDirtyBaseline + useGuardedClose ---------- */

import { deepEqual, useDirtyBaseline, useGuardedClose } from "./useUnsavedChangesGuard";

interface Draft {
  title: string;
  tags: string[];
  /** Transient: where the preview is; never an edit. */
  cursor: number;
}

/** A modal-like editor: opens on a draft, closes to null; the save may fail. */
function ModalEditor({ record, onSave }: { record: Draft; onSave: (d: Draft) => Promise<void> }) {
  const [draft, setDraft] = useState<Draft | null>(null);
  const [error, setError] = useState<string | null>(null);
  const { dirty, reset } = useDirtyBaseline(draft, { normalise: ({ title, tags }) => ({ title, tags }) });
  const guard = useGuardedClose(dirty, () => setDraft(null));
  return (
    <div>
      <nav>
        <Link to="/users">사용자</Link>
      </nav>
      <button type="button" onClick={() => setDraft(record)}>
        열기
      </button>
      {draft && (
        <div role="dialog" aria-label="편집기">
          <label>
            제목
            <input value={draft.title} onChange={(e) => setDraft({ ...draft, title: e.target.value })} />
          </label>
          <button type="button" onClick={() => setDraft({ ...draft, cursor: draft.cursor + 1 })}>
            커서 이동
          </button>
          <output>{dirty ? "dirty" : "clean"}</output>
          {error && <div role="alert">{error}</div>}
          <button
            type="button"
            onClick={() =>
              onSave(draft).then(
                () => reset(),
                (e: Error) => setError(e.message),
              )
            }
          >
            저장
          </button>
          <button type="button" onClick={guard.requestClose}>
            닫기
          </button>
        </div>
      )}
      {guard.dialog}
    </div>
  );
}

function renderModal(onSave = vi.fn().mockResolvedValue(undefined)) {
  const router = createMemoryRouter(
    [
      {
        path: "/edit",
        element: (
          <>
            <ModalEditor record={{ title: "원본", tags: ["a"], cursor: 0 }} onSave={onSave} />
            <Where />
          </>
        ),
      },
      {
        path: "/users",
        element: (
          <>
            <div>사용자 목록</div>
            <Where />
          </>
        ),
      },
    ],
    { initialEntries: ["/edit"] },
  );
  render(<RouterProvider router={router} />);
  return router;
}

const editor = () => screen.queryByRole("dialog", { name: "편집기" });
const titleField = () => screen.getByLabelText("제목");
const prompts = () => screen.queryAllByText("저장하지 않은 변경이 있습니다");
const state = () => screen.getByRole("status");
const open = () => userEvent.click(screen.getByRole("button", { name: "열기" }));
const close = () => userEvent.click(screen.getByRole("button", { name: "닫기" }));

describe("deepEqual", () => {
  it("compares structure, not key order or identity", () => {
    expect(deepEqual({ a: 1, b: [1, { c: "x" }] }, { b: [1, { c: "x" }], a: 1 })).toBe(true);
    expect(deepEqual({ a: 1 }, { a: 1, b: undefined })).toBe(false);
    expect(deepEqual([1, 2], [2, 1])).toBe(false);
    expect(deepEqual(null, {})).toBe(false);
    expect(deepEqual(NaN, NaN)).toBe(true);
  });
});

describe("useDirtyBaseline", () => {
  it("is clean on open, dirty once the values differ, clean again when they match the baseline", async () => {
    renderModal();
    await open();
    expect(state()).toHaveTextContent("clean");
    await userEvent.type(titleField(), "!");
    expect(state()).toHaveTextContent("dirty");
    await userEvent.type(titleField(), "{Backspace}");
    expect(state()).toHaveTextContent("clean");
  });

  it("ignores the fields `normalise` leaves out", async () => {
    renderModal();
    await open();
    await userEvent.click(screen.getByRole("button", { name: "커서 이동" }));
    expect(state()).toHaveTextContent("clean");
  });

  it("reset() makes the current values the baseline; closing clears it", async () => {
    renderModal();
    await open();
    await userEvent.type(titleField(), "!");
    await userEvent.click(screen.getByRole("button", { name: "저장" }));
    await waitFor(() => expect(state()).toHaveTextContent("clean"));
    await userEvent.type(titleField(), "{Backspace}");
    expect(state()).toHaveTextContent("dirty");
    await close();
    await userEvent.click(screen.getByRole("button", { name: "나가기" }));
    await waitFor(() => expect(editor()).toBeNull());
    await open();
    expect(state()).toHaveTextContent("clean");
    expect(titleField()).toHaveValue("원본");
  });

  it("retakes the baseline when the key changes without closing", async () => {
    function Keyed() {
      const [id, setId] = useState("a");
      const values = { id, title: id === "a" ? "첫째" : "둘째" };
      const { dirty } = useDirtyBaseline(values, { key: id });
      return (
        <div>
          <output>{dirty ? "dirty" : "clean"}</output>
          <button type="button" onClick={() => setId("b")}>
            다음
          </button>
        </div>
      );
    }
    render(<Keyed />);
    expect(state()).toHaveTextContent("clean");
    await userEvent.click(screen.getByRole("button", { name: "다음" }));
    expect(state()).toHaveTextContent("clean");
  });
});

describe("useGuardedClose", () => {
  it("closes a clean editor at once", async () => {
    renderModal();
    await open();
    await close();
    expect(prompts()).toHaveLength(0);
    expect(editor()).toBeNull();
  });

  it("asks before closing a dirty editor: '계속 편집' keeps it, '나가기' closes and drops the edits", async () => {
    renderModal();
    await open();
    await userEvent.type(titleField(), "!");
    await close();
    expect(prompts()).toHaveLength(1);
    await userEvent.click(screen.getByRole("button", { name: "계속 편집" }));
    await waitFor(() => expect(prompts()).toHaveLength(0));
    expect(titleField()).toHaveValue("원본!");

    await close();
    await userEvent.click(screen.getByRole("button", { name: "나가기" }));
    await waitFor(() => expect(editor()).toBeNull());
    await open();
    expect(titleField()).toHaveValue("원본");
  });

  it("keeps the edits and the question after a failed save", async () => {
    renderModal(vi.fn().mockRejectedValue(new Error("실패")));
    await open();
    await userEvent.type(titleField(), "!");
    await userEvent.click(screen.getByRole("button", { name: "저장" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("실패");
    expect(titleField()).toHaveValue("원본!");
    await close();
    expect(prompts()).toHaveLength(1);
  });

  it("asks once for a route change while the editor is dirty, and '나가기' closes the editor with it", async () => {
    const router = renderModal();
    await open();
    await userEvent.type(titleField(), "!");
    void router.navigate("/users");
    await waitFor(() => expect(prompts()).toHaveLength(1));
    await userEvent.click(screen.getByRole("button", { name: "계속 편집" }));
    await waitFor(() => expect(prompts()).toHaveLength(0));
    expect(where()).toHaveTextContent("/edit");
    expect(titleField()).toHaveValue("원본!");

    void router.navigate("/users");
    await waitFor(() => expect(prompts()).toHaveLength(1));
    await userEvent.click(screen.getByRole("button", { name: "나가기" }));
    expect(await screen.findByText("사용자 목록")).toBeInTheDocument();
    expect(prompts()).toHaveLength(0);
  });

  it("drops the question when the edits are saved underneath it", async () => {
    renderModal();
    await open();
    await userEvent.type(titleField(), "!");
    await close();
    expect(prompts()).toHaveLength(1);
    // The dialog sits on top, but the editor's own 저장 is still in the tree.
    await userEvent.click(screen.getByRole("button", { name: "저장" }));
    await waitFor(() => expect(prompts()).toHaveLength(0));
    expect(editor()).toBeInTheDocument();
    expect(state()).toHaveTextContent("clean");
  });
});
