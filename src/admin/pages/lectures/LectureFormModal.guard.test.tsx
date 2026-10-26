/**
 * The lecture's basic-information form keeps unsaved edits safe.
 *
 * Dirty = the draft differs from what the modal opened with. Dismissing a
 * dirty modal (취소, ✕, Escape, the backdrop) asks with the same wording as a
 * route change; a clean one just closes. A successful save hands the lecture
 * back (the caller closes the modal); a failed save keeps the edits and the
 * guard.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useState } from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Link, RouterProvider, createMemoryRouter, useLocation } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ToastProvider } from "../../../hooks/ToastProvider";
import { adminApi, type AdminCourse, type AdminLecture, type AdminSeries } from "../../api";
import { LectureFormModal } from "./LectureFormModal";

vi.mock("../../api", async () => {
  const actual = await vi.importActual<typeof import("../../api")>("../../api");
  return {
    ...actual,
    adminApi: { ...actual.adminApi, listCourses: vi.fn(), listSeries: vi.fn(), updateLecture: vi.fn() },
  };
});

const COURSE: AdminCourse = {
  course_id: "crs_topik",
  track_id: "track_topik",
  title: "TOPIK 읽기",
  description: "",
  cover_image_url: null,
  sequence: 1,
  lecture_count: 0,
  series_count: 1,
  translations: [],
};
const SERIES: AdminSeries = {
  series_id: "ser_read",
  course_id: "crs_topik",
  title: "읽기 시리즈 1",
  description: "",
  thumbnail_url: null,
  level: null,
  sequence: 1,
  lecture_count: 0,
  translations: [],
};
const LECTURE: AdminLecture = {
  lecture_id: "lec_1",
  track_id: "track_topik",
  course_id: "crs_topik",
  series_id: "ser_read",
  series_title: "읽기 시리즈 1",
  course_title: "TOPIK 읽기",
  title: "읽기 3강",
  kind: "video",
  duration_seconds: 300,
  thumbnail_url: null,
  access: "free",
  sequence: 1,
  topik_question_type: "reading_03",
  video_status: null,
  checkpoint_count: 0,
  description: "",
  translations: [],
};

function Where() {
  return <div data-testid="where">{useLocation().pathname}</div>;
}

/** The workspace's part: the modal is open while `editing`, and closes on close or save. */
function Host() {
  const [editing, setEditing] = useState(true);
  return (
    <>
      <nav aria-label="사이드바">
        <Link to="/users">사용자</Link>
      </nav>
      <button type="button" onClick={() => setEditing(true)}>
        수정
      </button>
      {editing && (
        <LectureFormModal lecture={LECTURE} onClose={() => setEditing(false)} onSaved={() => setEditing(false)} />
      )}
      <Where />
    </>
  );
}

// The data router (as in the app), with a link standing in for the sidebar.
function renderForm() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const router = createMemoryRouter(
    [
      { path: "/lectures/:lectureId", element: <Host /> },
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
    { initialEntries: ["/lectures/lec_1"] },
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

const editor = () => screen.queryByRole("dialog", { name: "기본 정보 수정" });
const prompts = () => screen.queryAllByText("저장하지 않은 변경이 있습니다");
const title = () => screen.getByLabelText(/제목/);
const stay = () => userEvent.click(screen.getByRole("button", { name: "계속 편집" }));
const leave = () => userEvent.click(screen.getByRole("button", { name: "나가기" }));

async function openEditor() {
  const router = renderForm();
  expect(editor()).toBeInTheDocument();
  await waitFor(() => expect(adminApi.listSeries).toHaveBeenCalled());
  return router;
}

/** The kit Select: open the trigger, pick the option. */
async function choose(trigger: HTMLElement, option: string) {
  await userEvent.click(trigger);
  await userEvent.click(await screen.findByRole("option", { name: option }));
}

beforeEach(() => {
  vi.mocked(adminApi.listCourses)
    .mockReset()
    .mockResolvedValue({ items: [COURSE] });
  vi.mocked(adminApi.listSeries)
    .mockReset()
    .mockResolvedValue({ items: [SERIES] });
  vi.mocked(adminApi.updateLecture).mockReset().mockResolvedValue(LECTURE);
});

describe("lecture form guard", () => {
  it("asks before dismissing a dirty form — 취소, ✕, Escape and the backdrop alike", async () => {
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

  it("'계속 편집' keeps the form open with the edit intact", async () => {
    await openEditor();
    await userEvent.type(title(), "!");
    await userEvent.keyboard("{Escape}");
    await stay();
    await waitFor(() => expect(prompts()).toHaveLength(0));
    expect(editor()).toBeInTheDocument();
    expect(title()).toHaveValue("읽기 3강!");
  });

  it("'나가기' closes the form and drops the edit", async () => {
    await openEditor();
    await userEvent.type(title(), "!");
    await userEvent.keyboard("{Escape}");
    await leave();
    await waitFor(() => expect(editor()).toBeNull());
    await userEvent.click(screen.getByRole("button", { name: "수정" }));
    expect(title()).toHaveValue("읽기 3강");
    expect(adminApi.updateLecture).not.toHaveBeenCalled();
  });

  it("closes a clean form at once — access changed and changed back counts as clean", async () => {
    await openEditor();
    await choose(screen.getByLabelText(/공개 범위/), "프리미엄");
    await choose(screen.getByLabelText(/공개 범위/), "무료");
    await userEvent.click(screen.getByRole("button", { name: "취소" }));
    expect(prompts()).toHaveLength(0);
    expect(editor()).toBeNull();
  });

  it("a successful save closes the form: nothing asks afterwards", async () => {
    const router = await openEditor();
    await userEvent.type(title(), "!");
    await userEvent.click(screen.getByRole("button", { name: "저장" }));
    await waitFor(() => expect(adminApi.updateLecture).toHaveBeenCalledTimes(1));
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
    vi.mocked(adminApi.updateLecture).mockRejectedValue(new Error("저장에 실패했어요 (테스트)"));
    await openEditor();
    await userEvent.type(title(), "!");
    await userEvent.click(screen.getByRole("button", { name: "저장" }));
    expect(await screen.findByText("저장에 실패했어요 (테스트)")).toBeInTheDocument();
    expect(editor()).toBeInTheDocument();
    expect(title()).toHaveValue("읽기 3강!");

    await userEvent.keyboard("{Escape}");
    expect(prompts()).toHaveLength(1);
    await stay();
    expect(title()).toHaveValue("읽기 3강!");
  });

  it("a route change while the form is dirty asks exactly once", async () => {
    const router = await openEditor();
    await userEvent.type(title(), "!");
    void router.navigate("/users");
    await waitFor(() => expect(prompts()).toHaveLength(1));
    await stay();
    await waitFor(() => expect(prompts()).toHaveLength(0));
    expect(screen.getByTestId("where")).toHaveTextContent("/lectures/lec_1");
    expect(title()).toHaveValue("읽기 3강!");

    void router.navigate("/users");
    await waitFor(() => expect(prompts()).toHaveLength(1));
    await leave();
    expect(await screen.findByText("사용자 목록")).toBeInTheDocument();
    expect(prompts()).toHaveLength(0);
  });
});
