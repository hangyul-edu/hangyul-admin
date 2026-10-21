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
      { path: "/edit", element: <><EditorPage /><Where /></> },
      { path: "/users", element: <><div>사용자 목록</div><Where /></> },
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
