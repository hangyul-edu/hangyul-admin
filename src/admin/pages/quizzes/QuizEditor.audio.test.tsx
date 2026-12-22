/**
 * A bank question's listening MP3 in the question editor.
 *
 * The server takes a file only for a question stored as a listening question,
 * so the upload is offered only then: a question switched to 듣기 but not yet
 * saved says to save first (instead of an upload the server refuses), and a
 * new listening question stays open once created so its MP3 can go up. While
 * an MP3 is going up the save waits, so it never sends the length from before.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useState } from "react";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { RouterProvider, createMemoryRouter } from "react-router-dom";
import { ToastProvider } from "../../../hooks/ToastProvider";
import { QuizzesPage } from "../Quizzes";
import { QuizEditor } from "./QuizEditor";
import { draftFromQuiz, type QuizDraft } from "./draft";
import { adminApi, type AdminQuiz } from "../../api";

vi.mock("../../api", async () => {
  const actual = await vi.importActual<typeof import("../../api")>("../../api");
  return {
    ...actual,
    adminApi: { ...actual.adminApi, listQuizzes: vi.fn(), createQuiz: vi.fn(), uploadQuizAudio: vi.fn() },
  };
});
vi.mock("../../auth", () => ({
  useAdminAuth: () => ({ status: "signed-in", can: () => true, login: vi.fn(), logout: vi.fn() }),
}));

const STORED: AdminQuiz = {
  quiz_id: "quz_1",
  answer_format: "single_choice",
  material_kind: "text",
  topik_section: null,
  topik_question_type: null,
  is_ai_generated: false,
  image_url: null,
  prompt: "알맞은 것을 고르십시오.",
  prompt_translation: null,
  content_html: null,
  level: 2,
  correct_choice: "1",
  choices: [
    { key: "1", text: "가" },
    { key: "2", text: "나" },
  ],
  blanks: [],
  hint: null,
  explanation: null,
  has_listening_audio: false,
  audio_duration_ms: 0,
  answer_max_length: null,
  answer_min_length: null,
  scoring_criteria: [],
  max_score: null,
};

function wrap(element: React.ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <ToastProvider>
        <RouterProvider router={createMemoryRouter([{ path: "/", element }])} />
      </ToastProvider>
    </QueryClientProvider>,
  );
}

function renderEditor(stored: AdminQuiz, onSave = vi.fn()) {
  function Harness() {
    const [draft, setDraft] = useState<QuizDraft | null>(draftFromQuiz(stored));
    return (
      <QuizEditor
        draft={draft}
        setDraft={setDraft}
        editingId={stored.quiz_id}
        savedKind={stored.material_kind}
        canWrite
        saving={false}
        onSave={onSave}
        onAudioUploaded={() => {}}
      />
    );
  }
  wrap(<Harness />);
  return onSave;
}

/** The kit Select for 자료 유형: open it, pick 듣기. */
async function chooseListening() {
  const trigger = screen.getByText("텍스트", { selector: ".hgadm-select-trigger__value" }).closest("button");
  await userEvent.click(trigger as HTMLElement);
  await userEvent.click(await screen.findByRole("option", { name: "듣기" }));
}

beforeEach(() => {
  vi.mocked(adminApi.listQuizzes).mockReset().mockResolvedValue({ items: [], total: 0, limit: 25, offset: 0 });
  vi.mocked(adminApi.createQuiz).mockReset();
  vi.mocked(adminApi.uploadQuizAudio).mockReset();
});

describe("QuizEditor listening audio", () => {
  it("asks to save a question switched to 듣기 before its MP3 goes up", async () => {
    renderEditor(STORED);
    await chooseListening();
    expect(screen.getByText("듣기 자료로 저장한 뒤 MP3를 올릴 수 있어요.")).toBeInTheDocument();
    expect(screen.getByLabelText("듣기 음원 (MP3)")).toBeDisabled();
  });

  it("holds the save while an MP3 is going up, then saves the measured length", async () => {
    let finish: (quiz: AdminQuiz) => void = () => {};
    vi.mocked(adminApi.uploadQuizAudio).mockReturnValue(new Promise((resolve) => (finish = resolve)));
    const onSave = renderEditor({ ...STORED, material_kind: "audio", has_listening_audio: true });
    await userEvent.upload(
      screen.getByLabelText("듣기 음원 (MP3)"),
      new File(["ID3"], "p.mp3", { type: "audio/mpeg" }),
    );
    expect(adminApi.uploadQuizAudio).toHaveBeenCalledWith("quz_1", expect.any(File));
    expect(screen.getByRole("button", { name: "저장" })).toBeDisabled();

    finish({ ...STORED, material_kind: "audio", audio_duration_ms: 41500 });
    await waitFor(() => expect(screen.getByRole("button", { name: "저장" })).toBeEnabled());
    await userEvent.click(screen.getByRole("button", { name: "저장" }));
    expect(onSave.mock.calls[0][0].audio_duration_ms).toBe("41500");
  });

  it("keeps a new listening question open once created, ready for its MP3", async () => {
    vi.mocked(adminApi.createQuiz).mockResolvedValue({
      ...STORED,
      quiz_id: "quz_new",
      material_kind: "audio",
      has_listening_audio: true,
    });
    wrap(<QuizzesPage />);
    await userEvent.click(await screen.findByRole("button", { name: "+ 문제 추가" }));
    await chooseListening();
    expect(screen.getByText("듣기 문제로 저장하면 이 창에서 바로 MP3를 올릴 수 있어요.")).toBeInTheDocument();
    expect(screen.getByLabelText("듣기 음원 (MP3)")).toBeDisabled();
    await userEvent.type(screen.getByLabelText(/문제 지문/), STORED.prompt);
    await userEvent.click(screen.getByRole("button", { name: "저장" }));

    await waitFor(() => expect(screen.getByRole("dialog", { name: "문제 수정" })).toBeInTheDocument());
    expect(screen.getByLabelText("듣기 음원 (MP3)")).toBeEnabled();
    const file = new File(["ID3"], "p.mp3", { type: "audio/mpeg" });
    vi.mocked(adminApi.uploadQuizAudio).mockResolvedValue({ ...STORED, audio_duration_ms: 3000 });
    await userEvent.upload(screen.getByLabelText("듣기 음원 (MP3)"), file);
    expect(adminApi.uploadQuizAudio).toHaveBeenCalledWith("quz_new", file);
  });
});
