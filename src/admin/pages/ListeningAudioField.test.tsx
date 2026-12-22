import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ToastProvider } from "../../hooks/ToastProvider";
import { ListeningAudioField } from "./quizzes/ListeningAudioField";
import { adminApi } from "../api";
import type { AdminQuiz } from "../api";
import { ApiError } from "../../lib/http";

vi.mock("../api", async () => {
  const actual = await vi.importActual<typeof import("../api")>("../api");
  return { ...actual, adminApi: { ...actual.adminApi, uploadQuizAudio: vi.fn() } };
});

function renderField(quizId: string | null, onUploaded = vi.fn(), extra: Record<string, unknown> = {}) {
  const qc = new QueryClient();
  render(
    <QueryClientProvider client={qc}>
      <ToastProvider>
        <ListeningAudioField
          upload={quizId ? (file) => adminApi.uploadQuizAudio(quizId, file) : null}
          canWrite
          onUploaded={onUploaded}
          {...extra}
        />
      </ToastProvider>
    </QueryClientProvider>,
  );
  return onUploaded;
}

/** An MP3 of `bytes` without allocating it: only `size` is read before sending. */
function mp3(bytes: number) {
  const f = new File(["ID3"], "passage.mp3", { type: "audio/mpeg" });
  Object.defineProperty(f, "size", { value: bytes });
  return f;
}
// _LISTENING_AUDIO_MAX_BYTES in the API's quizzes admin router.
const MAX_AUDIO_BYTES = 20 * 1024 * 1024;

// Braces: a function returned from beforeEach would run as its teardown.
beforeEach(() => {
  vi.mocked(adminApi.uploadQuizAudio).mockReset();
});

describe("ListeningAudioField", () => {
  it("asks to save a new question before its audio goes up", () => {
    renderField(null);
    expect(screen.getByText("저장한 뒤 MP3를 올릴 수 있어요.")).toBeInTheDocument();
    expect(screen.getByLabelText(/듣기 음원/)).toBeDisabled();
  });

  it("uploads the MP3 and takes the length the server measured", async () => {
    vi.mocked(adminApi.uploadQuizAudio).mockResolvedValue({ audio_duration_ms: 41500 } as AdminQuiz);
    const onUploaded = renderField("quz_1");
    const file = new File(["ID3"], "passage.mp3", { type: "audio/mpeg" });
    await userEvent.upload(screen.getByLabelText("듣기 음원 (MP3)"), file);
    await waitFor(() => expect(onUploaded).toHaveBeenCalledWith(41500));
    expect(adminApi.uploadQuizAudio).toHaveBeenCalledWith("quz_1", file);
  });

  it("shows the server's reason when the file is rejected", async () => {
    vi.mocked(adminApi.uploadQuizAudio).mockRejectedValue(
      new ApiError(422, "validation_error", "MP3 파일이 중간에 잘려 있어요", {
        reason: "audio_file_invalid",
        problem: "MP3 파일이 중간에 잘려 있어요",
      }),
    );
    const onUploaded = renderField("quz_1");
    await userEvent.upload(
      screen.getByLabelText("듣기 음원 (MP3)"),
      new File(["x"], "cut.mp3", { type: "audio/mpeg" }),
    );
    expect(await screen.findByText(/중간에 잘려 있어요/)).toBeInTheDocument();
    expect(onUploaded).not.toHaveBeenCalled();
  });

  it("refuses an MP3 over the server's 20 MB before sending it", async () => {
    renderField("quz_1");
    await userEvent.upload(screen.getByLabelText("듣기 음원 (MP3)"), mp3(MAX_AUDIO_BYTES + 1));
    expect(await screen.findByText(/듣기 음원은 20MB까지 올릴 수 있어요/)).toBeInTheDocument();
    expect(adminApi.uploadQuizAudio).not.toHaveBeenCalled();
  });

  it("sends an MP3 of exactly 20 MB", async () => {
    vi.mocked(adminApi.uploadQuizAudio).mockResolvedValue({ audio_duration_ms: 1000 } as AdminQuiz);
    const onUploaded = renderField("quz_1");
    const file = mp3(MAX_AUDIO_BYTES);
    await userEvent.upload(screen.getByLabelText("듣기 음원 (MP3)"), file);
    await waitFor(() => expect(onUploaded).toHaveBeenCalledWith(1000));
    expect(adminApi.uploadQuizAudio).toHaveBeenCalledTimes(1);
    expect(adminApi.uploadQuizAudio).toHaveBeenCalledWith("quz_1", file);
  });

  it("still shows the server's listening_audio_too_large refusal", async () => {
    vi.mocked(adminApi.uploadQuizAudio).mockRejectedValue(
      new ApiError(422, "validation_error", "듣기 음원은 20MB까지 올릴 수 있어요.", {
        reason: "listening_audio_too_large",
        max_mb: 20,
      }),
    );
    renderField("quz_1");
    await userEvent.upload(screen.getByLabelText("듣기 음원 (MP3)"), mp3(1000));
    expect(await screen.findByText("듣기 음원은 20MB까지 올릴 수 있어요.")).toBeInTheDocument();
  });

  it("reports while a file is going up, so the editor can hold its save", async () => {
    let finish: (quiz: AdminQuiz) => void = () => {};
    vi.mocked(adminApi.uploadQuizAudio).mockReturnValue(new Promise((resolve) => (finish = resolve)));
    const onBusyChange = vi.fn();
    renderField("quz_1", vi.fn(), { onBusyChange });
    await userEvent.upload(screen.getByLabelText("듣기 음원 (MP3)"), mp3(1000));
    await waitFor(() => expect(onBusyChange).toHaveBeenLastCalledWith(true));
    expect(screen.getByText(/다 올라간 뒤 저장할 수 있어요/)).toBeInTheDocument();
    finish({ audio_duration_ms: 1000 } as AdminQuiz);
    await waitFor(() => expect(onBusyChange).toHaveBeenLastCalledWith(false));
  });

  it("says why a question cannot take a file yet", () => {
    renderField(null, vi.fn(), { notReady: "듣기 자료로 저장한 뒤 MP3를 올릴 수 있어요." });
    expect(screen.getByText("듣기 자료로 저장한 뒤 MP3를 올릴 수 있어요.")).toBeInTheDocument();
    expect(screen.getByLabelText(/듣기 음원/)).toBeDisabled();
  });

  it("warns when the question has no file, with nothing to remove", () => {
    renderField("quz_1", vi.fn(), { missing: true, remove: vi.fn() });
    expect(screen.getByRole("alert")).toHaveTextContent("음원 파일이 없어요");
    expect(screen.queryByRole("button", { name: "음원 지우기" })).toBeNull();
  });

  it("removes the stored file", async () => {
    const remove = vi.fn().mockResolvedValue({});
    const onRemoved = vi.fn();
    renderField("quz_1", vi.fn(), { remove, onRemoved });
    await userEvent.click(screen.getByRole("button", { name: "음원 지우기" }));
    await waitFor(() => expect(onRemoved).toHaveBeenCalled());
    expect(remove).toHaveBeenCalledTimes(1);
  });
});
