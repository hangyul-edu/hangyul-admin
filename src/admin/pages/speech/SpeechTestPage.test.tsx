import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, render, renderHook, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { SpeechTestPage } from "./SpeechTestPage";
import { useRealtimeTest } from "./useRealtimeTest";
import { speechApi } from "../../speechApi";
import type { GradeResult, SpeechSession, SpeechStatus } from "../../speechApi";
import { ApiError } from "../../../lib/http";

vi.mock("../../speechApi", () => ({
  speechApi: {
    status: vi.fn(),
    openSession: vi.fn(),
    endSession: vi.fn(),
    sessionTranscripts: vi.fn(),
    transcribe: vi.fn(),
    grade: vi.fn(),
  },
}));

let scopes: string[] = ["settings:read", "settings:write"];
vi.mock("../../auth", () => ({
  useAdminAuth: () => ({
    status: "signed-in",
    me: null,
    login: vi.fn(),
    logout: vi.fn(),
    can: (scope: string) => scopes.includes(scope),
  }),
}));

/** A LiveKit room under the test's control: `on` records the handlers the hook registers. */
const lk = vi.hoisted(() => ({
  handlers: {} as Record<string, (...args: unknown[]) => void>,
  connect: vi.fn(),
  disconnect: vi.fn(),
  switchActiveDevice: vi.fn(),
  setMicrophoneEnabled: vi.fn(),
  publishData: vi.fn(),
  getLocalDevices: vi.fn(),
}));

vi.mock("livekit-client", () => {
  class Room {
    localParticipant = { setMicrophoneEnabled: lk.setMicrophoneEnabled, publishData: lk.publishData };
    connect = lk.connect;
    disconnect = lk.disconnect;
    switchActiveDevice = lk.switchActiveDevice;
    on(event: string, fn: (...args: unknown[]) => void) {
      lk.handlers[event] = fn;
      return this;
    }
    static getLocalDevices = lk.getLocalDevices;
  }
  return {
    Room,
    RoomEvent: {
      DataReceived: "dataReceived",
      Disconnected: "disconnected",
      MediaDevicesError: "mediaDevicesError",
      Reconnecting: "reconnecting",
    },
  };
});

const api = vi.mocked(speechApi);

function status(over: Partial<SpeechStatus> = {}): SpeechStatus {
  return {
    stt: {
      provider: "whisper_local",
      requested: "auto",
      reason: "auto_no_external_key",
      is_fallback: false,
      model: "large-v3-turbo",
      device: "cpu",
      compute_type: "int8",
      loaded: true,
      load_seconds: 3.4,
      load_error: null,
      beam_size: 1,
      max_concurrency: 1,
    },
    pronunciation: { provider: "mock", azure_configured: false },
    livekit: { configured: true, url: "ws://localhost:7880", reachable: true, latency_ms: 11, error: null, rooms: 0 },
    agent: {
      online: true,
      workers: [
        {
          worker_id: "host-123",
          provider: "whisper_local",
          model: "large-v3-turbo",
          model_loaded: true,
          started_at: "2026-10-19T13:36:29+00:00",
          last_seen_at: "2026-10-19T13:40:00+00:00",
          version: "1.0.0",
          hostname: "host",
          rooms_active: 0,
          protocol: 2,
        },
      ],
      shared_secret_configured: true,
    },
    recent: {
      window_minutes: 60,
      transcripts: 3,
      recognised: 3,
      no_speech: 0,
      failed: 0,
      avg_latency_ms: 4046,
      last_error: null,
      last_transcript_at: "2026-10-19T13:39:00+00:00",
    },
    checked_at: "2026-10-19T13:40:10+00:00",
    ...over,
  };
}

function session(): SpeechSession {
  return {
    session_id: "spch_abc",
    room: "speech-spch_abc",
    url: "ws://localhost:7880",
    token: "jwt-token",
    identity: "user_admin",
    data_topic: "hangyul.speech",
    expires_at: "2026-10-19T14:40:10+00:00",
    provider: {
      provider: "whisper_local",
      model: "large-v3-turbo",
      requested: "auto",
      reason: "auto_no_external_key",
      is_fallback: false,
      loaded: true,
      device: "cpu",
      compute_type: "int8",
    },
    agent_online: true,
    protocol: 2,
    agents: [],
  };
}

function gradeResult(over: Partial<GradeResult> = {}): GradeResult {
  return {
    mode: "reading",
    correct: true,
    verdict: "correct",
    similarity: 0.97,
    pronunciation_score: null,
    normalized_transcript: ["안녕하세요"],
    normalized_expected: ["안녕하세요"],
    explanation: "기대 답안과 일치합니다.",
    ...over,
  };
}

/** What the page published to the agent, in order. */
function published(): Record<string, unknown>[] {
  return lk.publishData.mock.calls.map(
    (call) => JSON.parse(new TextDecoder().decode((call as unknown as [Uint8Array])[0])) as Record<string, unknown>,
  );
}

/** The take the page started last. */
function lastTake(): unknown {
  const starts = published().filter((m) => m.type === "start");
  return starts[starts.length - 1]?.take_id;
}

/** What the agent would publish on the room's data topic, about the page's take (unless it names another). */
function agentMessage(msg: Record<string, unknown>, topic = "hangyul.speech") {
  const body = { take_id: lastTake(), ...msg };
  act(() => {
    lk.handlers.dataReceived(new TextEncoder().encode(JSON.stringify(body)), undefined, undefined, topic);
  });
}

function renderPage() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={["/speech-test"]}>
        <SpeechTestPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  scopes = ["settings:read", "settings:write"];
  for (const fn of Object.values(api)) fn.mockReset();
  for (const fn of [lk.connect, lk.disconnect, lk.switchActiveDevice, lk.setMicrophoneEnabled, lk.getLocalDevices])
    fn.mockReset();
  for (const key of Object.keys(lk.handlers)) delete lk.handlers[key];
  api.status.mockResolvedValue(status());
  api.sessionTranscripts.mockResolvedValue({ session_id: "spch_abc", transcripts: [], last_seq: 0 });
  api.endSession.mockResolvedValue(undefined);
  lk.getLocalDevices.mockResolvedValue([{ deviceId: "mic-1", label: "내장 마이크", kind: "audioinput", groupId: "g" }]);
  lk.connect.mockResolvedValue(undefined);
  lk.disconnect.mockResolvedValue(undefined);
  lk.setMicrophoneEnabled.mockResolvedValue(undefined);
  lk.switchActiveDevice.mockResolvedValue(true);
  // jsdom has no media devices; the page only needs to know capture exists.
  Object.defineProperty(navigator, "mediaDevices", {
    configurable: true,
    value: { getUserMedia: vi.fn(), addEventListener: vi.fn(), removeEventListener: vi.fn() },
  });
});

describe("파이프라인 상태", () => {
  it("says how the pronunciation score is made without Azure", async () => {
    renderPage();
    expect(await screen.findByText("인식 결과 비교")).toBeInTheDocument();
    expect(screen.getByText(/발음 점수는 인식 결과와 기대 문장의 유사도로 계산합니다/)).toBeInTheDocument();
    expect(screen.getByText("Azure 미설정")).toBeInTheDocument();
  });

  it("does not credit Azure for a score it does not make", async () => {
    // Keys saved but the provider left on the transcript path: Azure is not used.
    api.status.mockResolvedValue(status({ pronunciation: { provider: "mock", azure_configured: true } }));
    renderPage();
    expect(await screen.findByText("Azure 꺼짐")).toBeInTheDocument();
    expect(screen.queryByText(/Azure 결과를 사용합니다/)).not.toBeInTheDocument();
  });

  it("shows the active recogniser, LiveKit, the agent and the last hour", async () => {
    renderPage();
    expect((await screen.findAllByText("로컬 Whisper")).length).toBeGreaterThan(0);
    expect(screen.getAllByText("large-v3-turbo").length).toBeGreaterThan(0);
    expect(screen.getByText(/외부 서비스 키가 없어 로컬 Whisper를 사용합니다/)).toBeInTheDocument();
    expect(screen.getByText("cpu · int8")).toBeInTheDocument();
    expect(screen.getByText("ws://localhost:7880")).toBeInTheDocument();
    expect(screen.getByText("연결 가능")).toBeInTheDocument();
    expect(screen.getByText("11 ms")).toBeInTheDocument();
    expect(screen.getByText("온라인")).toBeInTheDocument();
    expect(screen.getByText("host")).toBeInTheDocument();
    expect(screen.getByText("모델 로드 완료")).toBeInTheDocument();
    // Internal identifiers stay off the page.
    expect(screen.queryByText("host-123")).not.toBeInTheDocument();
    expect(screen.queryByText("auto")).not.toBeInTheDocument();
    expect(screen.getByText("4,046 ms")).toBeInTheDocument();
    expect(screen.queryByText(/모의 인식기: 실제 음성을 인식하지 않습니다/)).not.toBeInTheDocument();
  });

  it("warns in red when the mock recogniser is active", async () => {
    api.status.mockResolvedValue(
      status({
        stt: { provider: "mock", requested: "mock", reason: "mock_allowed", is_fallback: false, model: null },
      }),
    );
    renderPage();
    const warning = await screen.findByText("모의 인식기: 실제 음성을 인식하지 않습니다");
    expect(warning.closest(".hgins-notice")).toHaveClass("hgins-notice--danger");
  });
});

describe("STT 에이전트 상태", () => {
  it("does not call the agent online when only an older-protocol worker is connected", async () => {
    const base = status();
    api.status.mockResolvedValue(
      status({ agent: { ...base.agent, workers: base.agent.workers.map((w) => ({ ...w, protocol: 1 })) } }),
    );
    renderPage();
    expect(await screen.findByText("STT 에이전트가 오프라인입니다")).toBeInTheDocument();
    expect(screen.getByText(/이전 프로토콜 v1 · 앱에 제공 안 됨/)).toBeInTheDocument();
    expect(screen.getByText(/연결된 워커가 모두 이전 버전이라/)).toBeInTheDocument();
  });
});

describe("실시간 마이크 테스트", () => {
  it("opens a session, joins the room and logs a transcript with its grade", async () => {
    const user = userEvent.setup();
    api.openSession.mockResolvedValue(session());
    api.grade.mockResolvedValue(gradeResult());
    renderPage();
    await screen.findAllByText("로컬 Whisper");

    await user.type(screen.getByLabelText("기대 답안"), "안녕하세요");
    await user.click(screen.getByRole("button", { name: "시작" }));

    await waitFor(() => expect(api.openSession).toHaveBeenCalled());
    await waitFor(() => expect(lk.connect).toHaveBeenCalledWith("ws://localhost:7880", "jwt-token"));
    await waitFor(() => expect(lk.setMicrophoneEnabled).toHaveBeenCalledWith(true));
    expect(await screen.findByText("듣는 중")).toBeInTheDocument();
    // The session is summarised by what matters (recogniser, agent, expiry); its ids are not shown.
    const info = screen.getByRole("group", { name: "세션 정보" });
    expect(within(info).getByText("로컬 Whisper")).toBeInTheDocument();
    expect(within(info).getByText("large-v3-turbo")).toBeInTheDocument();
    expect(within(info).getByText("온라인")).toBeInTheDocument();
    expect(screen.queryByText("spch_abc")).not.toBeInTheDocument();
    expect(screen.queryByText("speech-spch_abc")).not.toBeInTheDocument();
    expect(screen.queryByText("hangyul.speech")).not.toBeInTheDocument();
    expect(lk.handlers.dataReceived).toBeTypeOf("function");

    agentMessage({ type: "vad", state: "speaking" });
    expect(screen.getByText("말하는 중")).toBeInTheDocument();
    agentMessage({ type: "vad_level", probability: 0.8, speaking: true });
    expect(screen.getByLabelText("음성 확률")).toHaveValue(0.8);
    agentMessage({ type: "vad", state: "silence", speech_ms: 928 });
    agentMessage({ type: "transcribing", utterance_id: "utt-1", audio_duration_ms: 1804 });
    expect(screen.getByText("인식 중")).toBeInTheDocument();
    agentMessage({
      type: "transcript",
      utterance_id: "utt-1",
      transcript_id: "trn_1",
      seq: 1,
      delivered: true,
      text: "안녕하세요.",
      status: "ok",
      error: null,
      provider: "whisper_local",
      model: "large-v3-turbo",
      confidence: 0.83,
      latency_ms: 4256,
      audio_duration_ms: 1804,
      speech_ms: 928,
    });

    const row = (await screen.findByText("안녕하세요.")).closest("tr")!;
    expect(within(row).getByText("4,256 ms")).toBeInTheDocument();
    expect(within(row).getByText("83%")).toBeInTheDocument();
    expect(within(row).queryByText("trn_1")).not.toBeInTheDocument();
    expect(within(row).getByText("저장됨")).toBeInTheDocument();
    expect(within(row).getByText("인식됨")).toBeInTheDocument();
    expect(await within(row).findByText("정답")).toBeInTheDocument();
    expect(api.grade).toHaveBeenCalledWith({
      transcript: "안녕하세요.",
      expected: "안녕하세요",
      accepted: [],
      mode: "reading",
    });
    // The browser-measured end-to-end latency is a number of milliseconds, not a dash.
    expect(within(row).getByText(/^종단 [\d,]+ ms$/)).toBeInTheDocument();
    expect(screen.getByText("듣는 중")).toBeInTheDocument();

    // A message on another topic is not the agent's.
    agentMessage({ type: "transcript", utterance_id: "x", text: "무시" }, "other.topic");
    expect(screen.queryByText("무시")).not.toBeInTheDocument();
    // Nor is one about another take (a replay from an earlier test recording).
    agentMessage({
      take_id: "take_earlier",
      type: "transcript",
      utterance_id: "y",
      transcript_id: "trn_y",
      text: "지난 녹음",
      status: "ok",
    });
    expect(screen.queryByText("지난 녹음")).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "중지" }));
    // The agent is told the take is over before the microphone is muted, and
    // the room is left only once it confirms nothing is still being transcribed.
    await waitFor(() => expect(lk.publishData).toHaveBeenCalledTimes(2));
    const take = lastTake();
    expect(take).toEqual(expect.stringMatching(/^take_/));
    // 시작 announced the take before the microphone opened; 중지 ends that take.
    expect(published()).toEqual([
      { type: "start", take_id: take },
      { type: "stop", take_id: take },
    ]);
    expect(lk.publishData.mock.calls[1][1]).toEqual({ reliable: true, topic: "hangyul.speech" });
    await waitFor(() => expect(lk.setMicrophoneEnabled).toHaveBeenCalledWith(false));
    expect(lk.disconnect).not.toHaveBeenCalled();
    agentMessage({ type: "stopped", in_flight: 0 });
    await waitFor(() => expect(lk.disconnect).toHaveBeenCalled());
    await waitFor(() => expect(api.endSession).toHaveBeenCalledWith("spch_abc"));
    expect(await screen.findByText("대기")).toBeInTheDocument();
  });

  it("keeps 중지 and 시작 disabled while the stop waits for the agent", async () => {
    const user = userEvent.setup();
    api.openSession.mockResolvedValue(session());
    renderPage();
    await screen.findAllByText("로컬 Whisper");
    await user.click(screen.getByRole("button", { name: "시작" }));
    await screen.findByText("듣는 중");

    await user.click(screen.getByRole("button", { name: "중지" }));
    await waitFor(() => expect(lk.setMicrophoneEnabled).toHaveBeenCalledWith(false));
    expect(screen.getByText("중지하는 중")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "중지" })).toBeDisabled();
    expect(screen.queryByRole("button", { name: "시작" })).not.toBeInTheDocument();
    // A late speaking signal from the agent does not bring 중지 back.
    agentMessage({ type: "vad", state: "speaking" });
    expect(screen.getByText("중지하는 중")).toBeInTheDocument();

    agentMessage({ type: "stopped", in_flight: 0 });
    expect(await screen.findByText("대기")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "시작" })).toBeEnabled();
    expect(lk.disconnect).toHaveBeenCalledTimes(1);
    expect(api.endSession).toHaveBeenCalledWith("spch_abc");
  });

  it("does not reset a newer session when an earlier stop settles late", async () => {
    api.openSession.mockResolvedValueOnce(session()).mockResolvedValueOnce({ ...session(), session_id: "spch_def" });
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const { result } = renderHook(() => useRealtimeTest(), {
      wrapper: ({ children }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>,
    });
    // Let the mount-time device listing load the (mocked) livekit-client first.
    await waitFor(() => expect(lk.getLocalDevices).toHaveBeenCalled());
    await act(async () => {
      await result.current.start();
    });
    expect(result.current.phase).toBe("listening");
    const firstRoomHandler = lk.handlers.dataReceived;
    const firstTake = lastTake();

    let firstStop!: Promise<void>;
    act(() => {
      firstStop = result.current.stop();
    });
    expect(result.current.phase).toBe("stopping");
    await act(async () => {
      await result.current.start();
    });
    expect(result.current.phase).toBe("listening");

    // The first room's agent confirms its stop only now.
    await act(async () => {
      firstRoomHandler(
        new TextEncoder().encode(JSON.stringify({ type: "stopped", take_id: firstTake, in_flight: 0 })),
        undefined,
        undefined,
        "hangyul.speech",
      );
      await firstStop;
    });
    expect(api.endSession).toHaveBeenCalledWith("spch_abc");
    expect(api.endSession).not.toHaveBeenCalledWith("spch_def");
    expect(result.current.phase).toBe("listening");
  });

  /** Opens the page and reaches 듣는 중. */
  async function listening() {
    const user = userEvent.setup();
    api.openSession.mockResolvedValue(session());
    renderPage();
    await screen.findAllByText("로컬 Whisper");
    await user.click(screen.getByRole("button", { name: "시작" }));
    await screen.findByText("듣는 중");
    return user;
  }

  it("does not wait for an answer to a take the agent already ended", async () => {
    const user = await listening();
    // Nobody pressed 중지 for 30 s: the agent stopped the take itself, and
    // ignores a later stop for it (docs/stt.md: a replayed stop changes nothing).
    agentMessage({ type: "stopped", in_flight: 0, reason: "timeout" });
    expect(screen.getByText("테이크가 너무 길어 에이전트가 중지했습니다.")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "중지" }));
    expect(await screen.findByText("대기")).toBeInTheDocument();
    expect(lk.disconnect).toHaveBeenCalledTimes(1);
  });

  it("stops at once when the agent never knew the take", async () => {
    const user = await listening();
    await user.click(screen.getByRole("button", { name: "중지" }));
    await waitFor(() => expect(lk.setMicrophoneEnabled).toHaveBeenCalledWith(false));
    agentMessage({ type: "error", code: "unknown_take" });
    expect(await screen.findByText("대기")).toBeInTheDocument();
    expect(screen.getByText(/unknown_take/)).toBeInTheDocument();
  });

  it("ends the session when the room cannot be joined, and 시작 opens a new one", async () => {
    const user = userEvent.setup();
    api.openSession.mockResolvedValueOnce(session()).mockResolvedValueOnce({ ...session(), session_id: "spch_def" });
    lk.connect.mockRejectedValueOnce(new Error("could not establish signal connection"));
    renderPage();
    await screen.findAllByText("로컬 Whisper");
    await user.click(screen.getByRole("button", { name: "시작" }));
    expect(await screen.findByText(/LiveKit 연결 또는 마이크 시작에 실패했습니다/)).toBeInTheDocument();
    expect(api.endSession).toHaveBeenCalledWith("spch_abc");

    await user.click(screen.getByRole("button", { name: "시작" }));
    await screen.findByText("듣는 중");
    expect(api.openSession).toHaveBeenCalledTimes(2);
    expect(api.endSession).toHaveBeenCalledTimes(1);
  });

  it("ends the session when the room drops, and 시작 opens a new one", async () => {
    const user = await listening();
    act(() => lk.handlers.disconnected(2));
    expect(screen.getByText("오류")).toBeInTheDocument();
    expect(screen.getByText(/LiveKit 연결이 끊어졌습니다 \(코드 2\)/)).toBeInTheDocument();
    expect(api.endSession).toHaveBeenCalledWith("spch_abc");

    await user.click(screen.getByRole("button", { name: "시작" }));
    await screen.findByText("듣는 중");
    expect(api.openSession).toHaveBeenCalledTimes(2);
  });

  it("goes back to the default microphone when 기본 마이크 is chosen again", async () => {
    const user = await listening();
    await user.click(screen.getByLabelText("마이크"));
    await user.click(await screen.findByRole("option", { name: "내장 마이크" }));
    expect(lk.switchActiveDevice).toHaveBeenLastCalledWith("audioinput", "mic-1", true);
    await user.click(screen.getByLabelText("마이크"));
    await user.click(await screen.findByRole("option", { name: "기본 마이크" }));
    expect(lk.switchActiveDevice).toHaveBeenLastCalledWith("audioinput", "default", false);
  });

  it("logs an undelivered or failed transcript as an error", async () => {
    const user = userEvent.setup();
    api.openSession.mockResolvedValue(session());
    renderPage();
    await screen.findAllByText("로컬 Whisper");
    await user.click(screen.getByRole("button", { name: "시작" }));
    await screen.findByText("듣는 중");
    expect(screen.queryByText(/^오류 \(\d+\)$/)).not.toBeInTheDocument();

    agentMessage({
      type: "transcript",
      utterance_id: "utt-9",
      transcript_id: null,
      seq: null,
      delivered: false,
      text: "",
      status: "failed",
      error: "model crashed",
      provider: "whisper_local",
      model: "large-v3-turbo",
      confidence: null,
      latency_ms: null,
      audio_duration_ms: 500,
      speech_ms: 300,
    });
    expect(screen.getByText("저장 실패")).toBeInTheDocument();
    expect(screen.getByText("오류 (2)")).toBeInTheDocument();
    expect(screen.getByText(/인식 결과를 API에 저장하지 못했습니다/)).toBeInTheDocument();
    expect(screen.getByText("인식 실패: model crashed")).toBeInTheDocument();
    expect(screen.queryByText(/utt-9/)).not.toBeInTheDocument();
    expect(api.grade).not.toHaveBeenCalled();
  });

  it("offers the upload test when realtime speech is unavailable", async () => {
    const user = userEvent.setup();
    api.openSession.mockRejectedValue(new ApiError(503, "speech.realtime_unavailable", "LiveKit is not configured"));
    renderPage();
    await screen.findAllByText("로컬 Whisper");
    await user.click(screen.getByRole("button", { name: "시작" }));

    expect(await screen.findByText("실시간 음성 서버를 쓸 수 없습니다")).toBeInTheDocument();
    expect(screen.getByText(/아래 녹음 업로드 테스트로 인식기만 따로 확인할 수 있습니다/)).toBeInTheDocument();
    expect(screen.getByText(/LiveKit 실시간 음성 서버에 연결할 수 없어요/)).toBeInTheDocument();
    expect(lk.connect).not.toHaveBeenCalled();
    expect(screen.getByText("오류")).toBeInTheDocument();
  });
});

describe("녹음 업로드 테스트", () => {
  it("explains why it is off without settings:write", async () => {
    scopes = ["settings:read"];
    renderPage();
    await screen.findAllByText("로컬 Whisper");
    expect(screen.getByRole("button", { name: "녹음 시작" })).toBeDisabled();
    expect(screen.getByText(/settings:write 권한이 필요합니다/)).toBeInTheDocument();
  });

  /** A browser that can record: MediaRecorder exists, and getUserMedia is under the test's control. */
  function withRecorder(construct: () => void = () => {}, recorded: Blob[] = []) {
    class FakeRecorder {
      static isTypeSupported = () => true;
      state = "inactive";
      mimeType = "audio/webm";
      ondataavailable: unknown = null;
      onerror: unknown = null;
      onstop: unknown = null;
      constructor() {
        construct();
      }
      start() {
        this.state = "recording";
      }
      stop() {
        this.state = "inactive";
        // What a real recorder does on stop: hand over the data, then end.
        for (const data of recorded) (this.ondataavailable as (e: { data: Blob }) => void)?.({ data });
        (this.onstop as () => void)?.();
      }
    }
    vi.stubGlobal("MediaRecorder", FakeRecorder);
    const track = { stop: vi.fn() };
    let grant!: () => void;
    const getUserMedia = vi.fn(
      () => new Promise<MediaStream>((resolve) => (grant = () => resolve({ getTracks: () => [track] } as never))),
    );
    Object.defineProperty(navigator, "mediaDevices", {
      configurable: true,
      value: { getUserMedia, addEventListener: vi.fn(), removeEventListener: vi.fn() },
    });
    return { getUserMedia, track, grant: () => grant() };
  }

  it("opens one microphone however often 녹음 시작 is clicked while it opens", async () => {
    const mic = withRecorder();
    try {
      const user = userEvent.setup();
      renderPage();
      await screen.findAllByText("로컬 Whisper");
      const start = screen.getByRole("button", { name: "녹음 시작" });
      await user.click(start);
      expect(start).toBeDisabled();
      await user.click(start);
      expect(mic.getUserMedia).toHaveBeenCalledTimes(1);

      await act(async () => mic.grant());
      expect(await screen.findByRole("button", { name: /녹음 중지/ })).toBeInTheDocument();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  /** Record, then stop: the clip goes to /admin/speech/transcribe unless it is refused first. */
  async function recordAndStop(mic: ReturnType<typeof withRecorder>) {
    const user = userEvent.setup();
    renderPage();
    await screen.findAllByText("로컬 Whisper");
    await user.click(screen.getByRole("button", { name: "녹음 시작" }));
    await act(async () => mic.grant());
    await user.click(await screen.findByRole("button", { name: /녹음 중지/ }));
  }
  // MAX_SPEECH_BYTES in the API's src/common/audio/speech_audio.py.
  const MAX_SPEECH_BYTES = 2 * 1024 * 1024;

  it("does not send a recording over the server's 2 MB", async () => {
    const mic = withRecorder(undefined, [new Blob([new Uint8Array(MAX_SPEECH_BYTES + 1)], { type: "audio/webm" })]);
    try {
      await recordAndStop(mic);
      expect(await screen.findByText(/녹음은 2MB까지 올릴 수 있어요/)).toBeInTheDocument();
      expect(api.transcribe).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("sends a recording of exactly 2 MB, and shows the server's refusal", async () => {
    api.transcribe.mockRejectedValue(
      new ApiError(422, "validation_error", "audio is empty or exceeds the 2 MB limit.", {
        reason: "audio_too_large",
      }),
    );
    const mic = withRecorder(undefined, [new Blob([new Uint8Array(MAX_SPEECH_BYTES)], { type: "audio/webm" })]);
    try {
      await recordAndStop(mic);
      expect(await screen.findByText("녹음을 읽을 수 없거나 너무 커요. 다시 녹음해 주세요.")).toBeInTheDocument();
      expect(api.transcribe).toHaveBeenCalledTimes(1);
      expect((api.transcribe.mock.calls[0][0] as Blob).size).toBe(MAX_SPEECH_BYTES);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("keeps a recorder failure on screen and sends nothing", async () => {
    let recorder!: { onerror: () => void; ondataavailable: (e: { data: Blob }) => void; onstop: (() => void) | null };
    const mic = withRecorder();
    const Recorder = globalThis.MediaRecorder as unknown as new () => object;
    vi.stubGlobal(
      "MediaRecorder",
      class extends Recorder {
        constructor() {
          super();
          recorder = this as unknown as typeof recorder;
        }
      },
    );
    try {
      const user = userEvent.setup();
      renderPage();
      await screen.findAllByText("로컬 Whisper");
      await user.click(screen.getByRole("button", { name: "녹음 시작" }));
      await act(async () => mic.grant());
      await screen.findByRole("button", { name: /녹음 중지/ });

      // What the spec has a failing recorder do: error, the data so far, stop.
      act(() => {
        recorder.onerror();
        recorder.ondataavailable({ data: new Blob(["partial"], { type: "audio/webm" }) });
        recorder.onstop?.();
      });
      expect(screen.getByText("녹음 중 오류가 발생했습니다.")).toBeInTheDocument();
      expect(api.transcribe).not.toHaveBeenCalled();
      expect(mic.track.stop).toHaveBeenCalled();

      // And the next take can start, even from a browser that never fires `stop`.
      await user.click(screen.getByRole("button", { name: "녹음 시작" }));
      expect(mic.getUserMedia).toHaveBeenCalledTimes(2);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("releases the microphone when the recorder cannot start", async () => {
    const mic = withRecorder(() => {
      throw new Error("unsupported mimeType");
    });
    try {
      const user = userEvent.setup();
      renderPage();
      await screen.findAllByText("로컬 Whisper");
      await user.click(screen.getByRole("button", { name: "녹음 시작" }));
      await act(async () => mic.grant());
      expect(await screen.findByText(/녹음을 시작하지 못했습니다: unsupported mimeType/)).toBeInTheDocument();
      expect(mic.track.stop).toHaveBeenCalled();
      expect(screen.getByRole("button", { name: "녹음 시작" })).toBeEnabled();
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe("채점 미리보기", () => {
  it("renders the verdict, similarity and normalized forms", async () => {
    const user = userEvent.setup();
    api.grade.mockResolvedValue(
      gradeResult({
        correct: false,
        verdict: "missed_words",
        similarity: 0.62,
        normalized_transcript: ["안녕하세요"],
        normalized_expected: ["안녕하세요", "반갑습니다"],
        explanation: "기대 답안의 일부 단어가 빠졌습니다.",
      }),
    );
    renderPage();
    await screen.findAllByText("로컬 Whisper");

    await user.type(screen.getByLabelText("인식된 문장"), "안녕하세요");
    await user.type(screen.getByLabelText("기대 답안 문장"), "안녕하세요 반갑습니다");
    await user.click(screen.getByRole("radio", { name: "정확히 (exact)" }));
    await user.click(screen.getByRole("button", { name: "채점" }));

    expect(await screen.findByText("단어 누락")).toBeInTheDocument();
    expect(api.grade).toHaveBeenCalledWith({
      transcript: "안녕하세요",
      expected: "안녕하세요 반갑습니다",
      accepted: [],
      mode: "exact",
    });
    expect(screen.getByText("기대 답안의 일부 단어가 빠졌습니다.")).toBeInTheDocument();
    expect(screen.getByText("62%")).toBeInTheDocument();
    expect(screen.getByText("반갑습니다")).toBeInTheDocument();
    expect(screen.getByText("오답 처리")).toBeInTheDocument();
    // The result shows the mode it was graded in as a label, not the raw code.
    expect(screen.getByText("읽기 (reading)", { selector: "span" })).toBeInTheDocument();
    expect(screen.queryByText("missed_words")).not.toBeInTheDocument();
  });
  it("clears a result once its inputs change, so it never sits beside other inputs", async () => {
    const user = userEvent.setup();
    api.grade.mockResolvedValue(gradeResult({ correct: true, verdict: "correct" }));
    renderPage();
    await screen.findAllByText("로컬 Whisper");
    await user.type(screen.getByLabelText("인식된 문장"), "안녕하세요");
    await user.type(screen.getByLabelText("기대 답안 문장"), "안녕하세요");
    await user.click(screen.getByRole("button", { name: "채점" }));
    expect(await screen.findByText("정답 처리")).toBeInTheDocument();

    await user.click(screen.getByRole("radio", { name: "정확히 (exact)" }));
    expect(screen.queryByText("정답 처리")).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "채점" }));
    expect(await screen.findByText("정답 처리")).toBeInTheDocument();
    await user.type(screen.getByLabelText("기대 답안 문장"), "!");
    expect(screen.queryByText("정답 처리")).not.toBeInTheDocument();
  });
});
