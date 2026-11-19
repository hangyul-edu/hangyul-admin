/**
 * Catalogue text limits, in code points as the API counts them: the title per
 * entity (course and lesson 200, series 120) and the description, 2000.
 */
import { describe, expect, it, vi } from "vitest";
import { useState } from "react";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { RouterProvider, createMemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ToastProvider } from "../../hooks/ToastProvider";
import { expectTextLimit } from "../../test/expectTextLimit";
import { CourseEditor } from "../pages/courses/CourseEditor";
import { emptyCourseDraft, type CourseDraft } from "../pages/courses/useCourses";

function renderCourseEditor(onSave = vi.fn()) {
  function Harness() {
    const [draft, setDraft] = useState<CourseDraft | null>({
      ...emptyCourseDraft(),
      text: { en: { title: "Daily talk", description: "" }, ko: { title: "", description: "" } },
    });
    return <CourseEditor draft={draft} setDraft={setDraft} editing={false} saving={false} onSave={onSave} />;
  }
  render(
    <QueryClientProvider client={new QueryClient()}>
      <ToastProvider>
        <RouterProvider router={createMemoryRouter([{ path: "/", element: <Harness /> }])} />
      </ToastProvider>
    </QueryClientProvider>,
  );
  return onSave;
}

const save = () => screen.getByRole("button", { name: "저장" });

describe("catalogue language fields", () => {
  it.each([
    ["영어", /^코스 제목 · 영어/, 200],
    ["영어", /^설명 · 영어/, 2000],
    ["한국어", /^코스 제목 · 한국어/, 200],
    ["한국어", /^설명 · 한국어/, 2000],
  ] as const)("%s %s: kept whole over %i, save blocked; at it, saved whole", async (tab, name, limit) => {
    const onSave = renderCourseEditor();
    await userEvent.click(screen.getByRole("tab", { name: new RegExp(`^${tab}`) }));
    // An English title in Korean is flagged as a stand-in, so English is typed in Latin letters.
    const letters = tab === "영어" ? (["a", "b", "c"] as [string, string, string]) : undefined;
    // Titles and translations are sent trimmed; the English description as typed.
    const trimmed = String(name).includes("제목") || tab !== "영어";
    await expectTextLimit(screen.getByRole("textbox", { name }), limit, { save, letters, trimmed });
    await userEvent.click(save());
    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));
    const text = (onSave.mock.calls[0][0] as CourseDraft).text[tab === "영어" ? "en" : "ko"];
    expect(String(name).includes("제목") ? text.title : text.description).toBe((letters?.[0] ?? "가").repeat(limit));
  });

  it("marks the tab of a language that is over, so a hidden field is not a mystery", async () => {
    renderCourseEditor();
    await userEvent.click(screen.getByRole("tab", { name: /^한국어/ }));
    await userEvent.click(screen.getByRole("textbox", { name: /^코스 제목 · 한국어/ }));
    await userEvent.paste("가".repeat(201));
    await userEvent.click(screen.getByRole("tab", { name: /^영어/ }));
    expect(screen.getByRole("tab", { name: /^한국어/ })).toHaveTextContent("글자 수 초과");
    expect(save()).toBeDisabled();
  });
});
