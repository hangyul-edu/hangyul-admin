/**
 * A TOPIK checkpoint's listening question keeps — and can be given — its MP3.
 *
 * Copying a bank listening question (or editing a linked one) names the
 * question it came from, so the server copies its MP3 with it; the
 * checkpoint's own question takes an upload, a replacement or a removal; a
 * listening question with no file is flagged in the list; and the save waits
 * while an MP3 is going up.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { RouterProvider, createMemoryRouter } from "react-router-dom";
import { ToastProvider } from "../../../hooks/ToastProvider";
import { adminApi, type AdminCheckpoint, type AdminLecture, type AdminQuiz } from "../../api";
import { CheckpointEditor } from "./CheckpointEditor";

vi.mock("../../api", async () => {
  const actual = await vi.importActual<typeof import("../../api")>("../../api");
  return {
    ...actual,
    adminApi: {
      ...actual.adminApi,
      listCheckpoints: vi.fn(),
      previewLectureVideo: vi.fn(),
      createCheckpoint: vi.fn(),
      replaceCheckpoint: vi.fn(),
      listQuizzes: vi.fn(),
      uploadCheckpointAudio: vi.fn(),
      removeCheckpointAudio: vi.fn(),
    },
  };
});

const TOPIK: AdminLecture = {
  lecture_id: "lec_1",
  track_id: "track_topik",
  course_id: "crs_1",
  series_id: "ser_1",
  series_title: "시리즈 1",
  course_title: "코스 1",
  title: "TOPIK 듣기",
  kind: "video",
  duration_seconds: 300,
  thumbnail_url: null,
  access: "free",
  sequence: 1,
  topik_question_type: null,
  video_status: "ready",
  checkpoint_count: 1,
  description: "",
  translations: [],
};

const LISTENING: AdminQuiz = {
  quiz_id: "quz_bank_listen",
  answer_format: "single_choice",
  material_kind: "audio",
  topik_section: "listening",
  topik_question_type: null,
  is_ai_generated: false,
  image_url: null,
  prompt: "잘 듣고 알맞은 대답을 고르십시오.",
  prompt_translation: null,
  content_html: null,
  level: 2,
  correct_choice: "1",
  choices: [
    { key: "1", text: "네, 좋아요." },
    { key: "2", text: "아니요." },
  ],
  blanks: [],
  hint: null,
  explanation: null,
  has_listening_audio: true,
  audio_duration_ms: 3000,
  answer_max_length: null,
  answer_min_length: null,
  scoring_criteria: [],
  max_score: null,
};

const LINKED: AdminCheckpoint = {
  checkpoint_id: "cp_linked",
  lecture_id: "lec_1",
  interaction_type: "multiple_choice",
  at_second: 30,
  sentence_id: null,
  quiz_id: "quz_bank_listen",
  content_label: LISTENING.prompt,
  content_detail: null,
  content_archived: false,
  needs_review: false,
  out_of_range: false,
  content_owned: false,
  quiz: LISTENING,
  listening_audio: "uploaded",
};
/** A copy made before copies carried their MP3: the lecture's own question, no file. */
const SILENT: AdminCheckpoint = {
  ...LINKED,
  checkpoint_id: "cp_own",
  at_second: 60,
  quiz_id: "quz_own_listen",
  content_owned: true,
  quiz: { ...LISTENING, quiz_id: "quz_own_listen", audio_duration_ms: 0 },
  listening_audio: "missing",
};

function renderEditor() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const router = createMemoryRouter([{ path: "/", element: <CheckpointEditor lecture={TOPIK} canWrite /> }]);
  return render(
    <QueryClientProvider client={qc}>
      <ToastProvider>
        <RouterProvider router={router} />
      </ToastProvider>
    </QueryClientProvider>,
  );
}

function withItems(items: AdminCheckpoint[]) {
  vi.mocked(adminApi.listCheckpoints).mockResolvedValue({
    lecture_id: "lec_1",
    video_id: "vid_1",
    duration_seconds: 300,
    items,
  });
}

beforeEach(() => {
  vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {});
  vi.spyOn(HTMLMediaElement.prototype, "play").mockImplementation(() => Promise.resolve());
  vi.mocked(adminApi.listCheckpoints).mockReset();
  withItems([LINKED, SILENT]);
  vi.mocked(adminApi.previewLectureVideo).mockReset().mockResolvedValue({
    video_id: "vid_1",
    url: "http://127.0.0.1:8000/media/lecture-videos/v.mp4",
    duration_seconds: 300,
    expires_at: "2026-10-01T00:00:00Z",
  });
  vi.mocked(adminApi.listQuizzes)
    .mockReset()
    .mockResolvedValue({ items: [LISTENING], total: 1, limit: 8, offset: 0 } as never);
  vi.mocked(adminApi.createCheckpoint).mockReset().mockResolvedValue(LINKED);
  vi.mocked(adminApi.replaceCheckpoint).mockReset().mockResolvedValue(LINKED);
  vi.mocked(adminApi.uploadCheckpointAudio).mockReset();
  vi.mocked(adminApi.removeCheckpointAudio).mockReset();
});

const mp3 = () => new File(["ID3"], "passage.mp3", { type: "audio/mpeg" });

describe("CheckpointEditor listening audio", () => {
  it("flags a listening checkpoint with no MP3", async () => {
    renderEditor();
    expect(await screen.findByText("듣기 음원 없음 — MP3 필요")).toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent("듣기 음원이 없는 체크포인트가 1개");
  });

  it("copies a bank listening question with the question it came from, so its MP3 comes too", async () => {
    withItems([]);
    renderEditor();
    await userEvent.click(await screen.findByRole("button", { name: /TOPIK 문제 추가/ }));
    await userEvent.click(screen.getByText("기존 문제에서 불러오기"));
    await userEvent.click(await screen.findByRole("button", { name: /잘 듣고 알맞은 대답/ }));
    // Nothing to upload yet: the original's MP3 is copied on save.
    expect(screen.getByText(/저장하면 원본 문제의 듣기 음원도 이 강의 전용으로 복사돼요/)).toBeInTheDocument();
    expect(screen.getByLabelText("듣기 음원 (MP3)")).toBeDisabled();
    await userEvent.click(screen.getByRole("button", { name: "저장" }));

    await waitFor(() => expect(adminApi.createCheckpoint).toHaveBeenCalledTimes(1));
    const [, body] = vi.mocked(adminApi.createCheckpoint).mock.calls[0];
    expect(body.source_quiz_id).toBe("quz_bank_listen");
    expect(body.quiz).toMatchObject({ material_kind: "audio", prompt: LISTENING.prompt });
  });

  it("names the linked question as the source once it is edited into the lecture's own", async () => {
    renderEditor();
    const list = await screen.findByRole("list", { name: "체크포인트 목록" });
    await userEvent.click(within(list).getAllByRole("button", { name: /잘 듣고 알맞은 대답/ })[0]);
    expect(screen.getByText(/공용 문제의 음원이에요/)).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText("해설"), "고쳤어요");
    await userEvent.click(screen.getByRole("button", { name: "저장" }));

    await waitFor(() => expect(adminApi.replaceCheckpoint).toHaveBeenCalledTimes(1));
    const [, checkpointId, body] = vi.mocked(adminApi.replaceCheckpoint).mock.calls[0];
    expect(checkpointId).toBe("cp_linked");
    expect(body.quiz_id).toBeUndefined();
    expect(body.source_quiz_id).toBe("quz_bank_listen");
  });

  it("uploads the checkpoint question's MP3, holding the save until it is in", async () => {
    let finish: (cp: AdminCheckpoint) => void = () => {};
    vi.mocked(adminApi.uploadCheckpointAudio).mockReturnValue(new Promise((resolve) => (finish = resolve)));
    renderEditor();
    const list = await screen.findByRole("list", { name: "체크포인트 목록" });
    await userEvent.click(within(list).getAllByRole("button", { name: /잘 듣고 알맞은 대답/ })[1]);
    expect(screen.getByText("음원 파일이 없어요. 학습자에게 들려줄 MP3를 올려 주세요.")).toBeInTheDocument();

    const file = mp3();
    await userEvent.upload(screen.getByLabelText("듣기 음원 (MP3)"), file);
    expect(adminApi.uploadCheckpointAudio).toHaveBeenCalledWith("lec_1", "cp_own", file);
    expect(screen.getByRole("button", { name: "저장" })).toBeDisabled();

    vi.mocked(adminApi.listCheckpoints).mockClear();
    withItems([LINKED, { ...SILENT, listening_audio: "uploaded", quiz: { ...SILENT.quiz!, audio_duration_ms: 4200 } }]);
    finish({ ...SILENT, listening_audio: "uploaded", quiz: { ...SILENT.quiz!, audio_duration_ms: 4200 } });
    await waitFor(() => expect(screen.getByRole("button", { name: "저장" })).toBeEnabled());
    // The list (and its "no MP3" flag) is read again.
    await waitFor(() => expect(adminApi.listCheckpoints).toHaveBeenCalled());
    await waitFor(() =>
      expect(screen.queryByText("음원 파일이 없어요. 학습자에게 들려줄 MP3를 올려 주세요.")).toBeNull(),
    );
  });

  it("removes the checkpoint question's MP3", async () => {
    withItems([{ ...SILENT, listening_audio: "uploaded" }]);
    vi.mocked(adminApi.removeCheckpointAudio).mockResolvedValue({ ...SILENT, listening_audio: "missing" });
    renderEditor();
    const list = await screen.findByRole("list", { name: "체크포인트 목록" });
    await userEvent.click(within(list).getByRole("button", { name: /잘 듣고 알맞은 대답/ }));
    await userEvent.click(screen.getByRole("button", { name: "음원 지우기" }));
    await waitFor(() => expect(adminApi.removeCheckpointAudio).toHaveBeenCalledWith("lec_1", "cp_own"));
  });
});
