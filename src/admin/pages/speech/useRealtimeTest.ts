// The realtime microphone test: opens a speech session, joins its LiveKit
// room, publishes the microphone and turns the STT agent's data messages into
// a transcript log. Polls the session's stored transcripts as a fallback so a
// missed data message still shows up. One 시작 → 중지 is one session with one
// take: the agent only transcribes speech inside a take the app started
// (`{type:"start", take_id}`), and stamps every message with its id.
import { useCallback, useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import type { Room } from "livekit-client";
import { speechApi } from "../../speechApi";
import type { AgentMessage, GradeVerdict, SpeechSession, TranscriptStatus, TranscriptView } from "../../speechApi";
import { ApiError, errorMessage } from "../../../lib/http";
import { useLatest } from "../../hooks/useLatest";

type Phase = "idle" | "opening" | "connecting" | "listening" | "speaking" | "transcribing" | "stopping" | "error";

/**
 * After 중지, how long to wait for the agent to close the utterance in flight
 * and deliver its transcript before leaving the room.
 */
const STOP_WAIT_MS = 8_000;

export const PHASE_TEXT: Record<Phase, string> = {
  idle: "대기",
  opening: "세션 여는 중",
  connecting: "연결 중",
  listening: "듣는 중",
  speaking: "말하는 중",
  transcribing: "인식 중",
  stopping: "중지하는 중",
  error: "오류",
};

export interface TranscriptRow {
  key: string;
  at: string;
  utteranceId: string;
  transcriptId: string | null;
  seq: number | null;
  text: string;
  status: TranscriptStatus;
  error: string | null;
  provider: string;
  model: string | null;
  confidence: number | null;
  latencyMs: number | null;
  /** Browser-measured: from the agent's `vad silence` to its `transcript` message. */
  endToEndMs: number | null;
  delivered: boolean;
  /** Where the row came from: the room's data channel, or the API poll. */
  source: "data" | "poll";
  grade:
    | { state: "pending" }
    | { state: "done"; verdict: GradeVerdict; explanation: string }
    | { state: "failed"; message: string }
    | null;
}

interface ErrorEntry {
  at: string;
  message: string;
}

/** The 503 the session endpoint answers when LiveKit is unconfigured or unreachable. */
function isRealtimeUnavailable(error: unknown): boolean {
  return error instanceof ApiError && error.code === "speech.realtime_unavailable";
}

/**
 * The take messages: `start` before the microphone opens (no subject — a test
 * recording answers nothing), and `stop` — the take is over, the agent closes
 * the utterance in flight now instead of waiting for silence.
 */
function takeMessage(type: "start" | "stop", takeId: string): Uint8Array<ArrayBuffer> {
  return new Uint8Array(new TextEncoder().encode(JSON.stringify({ type, take_id: takeId })));
}

function newTakeId(): string {
  const c = globalThis.crypto;
  const random =
    c && typeof c.randomUUID === "function"
      ? c.randomUUID()
      : `${Date.now().toString(36)}${Math.random().toString(36).slice(2)}`;
  return `take_${random}`;
}

/**
 * livekit-client is the portal's largest dependency and only this test uses
 * it, so it is fetched on first use here (listing microphones, joining a
 * room) rather than shipped with every page of the portal.
 */
function loadLiveKit() {
  return import("livekit-client");
}

function parseMessage(payload: Uint8Array): AgentMessage | null {
  try {
    const parsed = JSON.parse(new TextDecoder().decode(payload));
    return parsed && typeof parsed.type === "string" ? (parsed as AgentMessage) : null;
  } catch {
    return null;
  }
}

export function useRealtimeTest() {
  const [phase, setPhase] = useState<Phase>("idle");
  const [session, setSession] = useState<SpeechSession | null>(null);
  const [vad, setVad] = useState({ level: 0, speaking: false });
  const [rows, setRows] = useState<TranscriptRow[]>([]);
  const [errors, setErrors] = useState<ErrorEntry[]>([]);
  const [realtimeUnavailable, setRealtimeUnavailable] = useState(false);
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [deviceId, setDeviceId] = useState("");
  const [expected, setExpected] = useState("");

  const roomRef = useRef<Room | null>(null);
  const sessionIdRef = useRef<string | null>(null);
  const dataTopicRef = useRef<string | null>(null);
  /** The take of this 시작 → 중지 (its room's only one). */
  const takeRef = useRef<string | null>(null);
  /** A 중지 in progress: resolved once the agent is done with its take and nothing is being transcribed. */
  const stopWait = useRef<{ takeId: string | null; resolve: () => void } | null>(null);
  /** The last take the agent ended; a `stop` for it would get no answer. */
  const endedTake = useRef<string | null>(null);
  const expectedRef = useLatest(expected);
  const silenceTimes = useRef<number[]>([]);
  const utteranceStarted = useRef<Map<string, number>>(new Map());
  const pendingTranscriptions = useRef(0);
  const polledSeq = useRef(0);
  const seenKeys = useRef<Map<string, string>>(new Map());
  const mounted = useRef(true);
  /**
   * Bumped by every 시작, so a 중지 that is still waiting for the agent does
   * not reset the phase of a session opened after it.
   */
  const attempt = useRef(0);

  const connected = phase === "listening" || phase === "speaking" || phase === "transcribing";

  const logError = useCallback((message: string) => {
    if (!mounted.current) return;
    setErrors((prev) => [{ at: new Date().toISOString(), message }, ...prev].slice(0, 50));
  }, []);

  const refreshDevices = useCallback(async () => {
    try {
      const { Room } = await loadLiveKit();
      // Never asks for permission: 시작 does, and only then does the list carry labels.
      const list = await Room.getLocalDevices("audioinput", false);
      if (mounted.current) setDevices(list ?? []);
    } catch (e) {
      logError(`마이크 목록을 가져오지 못했습니다: ${errorMessage(e)}`);
    }
  }, [logError]);

  useEffect(() => {
    mounted.current = true;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- async: it sets state only after awaiting LiveKit's device list, never synchronously in the effect.
    void refreshDevices();
    const media = typeof navigator !== "undefined" ? navigator.mediaDevices : undefined;
    const onChange = () => void refreshDevices();
    media?.addEventListener?.("devicechange", onChange);
    return () => {
      mounted.current = false;
      media?.removeEventListener?.("devicechange", onChange);
      // Unmount while connected: release the microphone and end the session
      // without touching state.
      const room = roomRef.current;
      const sessionId = sessionIdRef.current;
      roomRef.current = null;
      sessionIdRef.current = null;
      if (room) void room.disconnect().catch(() => undefined);
      if (sessionId) void speechApi.endSession(sessionId).catch(() => undefined);
    };
  }, [refreshDevices]);

  /** Grade a recognised line against 기대 답안, when one is set. */
  const gradeRow = useCallback(
    (key: string, text: string, status: TranscriptStatus) => {
      const expectedText = expectedRef.current.trim();
      if (!expectedText) return;
      const update = (grade: TranscriptRow["grade"]) => {
        if (!mounted.current) return;
        setRows((prev) => prev.map((r) => (r.key === key ? { ...r, grade } : r)));
      };
      if (status !== "ok" || !text.trim()) {
        update({ state: "done", verdict: "no_speech", explanation: "인식된 음성이 없어 채점하지 않았습니다." });
        return;
      }
      update({ state: "pending" });
      speechApi
        .grade({ transcript: text, expected: expectedText, accepted: [], mode: "reading" })
        .then((result) => update({ state: "done", verdict: result.verdict, explanation: result.explanation }))
        .catch((e) => update({ state: "failed", message: errorMessage(e) }));
    },
    [expectedRef],
  );

  const addRow = useCallback(
    (row: TranscriptRow) => {
      if (!mounted.current) return;
      const seen = seenKeys.current;
      const existingKey =
        (row.transcriptId ? seen.get(`t:${row.transcriptId}`) : undefined) ??
        (row.utteranceId ? seen.get(`u:${row.utteranceId}`) : undefined);
      if (existingKey !== undefined) {
        // Already shown (the data message beat the poll, or the other way
        // round); only fill in what the first copy lacked.
        if (row.transcriptId) seen.set(`t:${row.transcriptId}`, existingKey);
        setRows((prev) =>
          prev.map((r) =>
            r.key === existingKey
              ? {
                  ...r,
                  transcriptId: r.transcriptId ?? row.transcriptId,
                  seq: r.seq ?? row.seq,
                  endToEndMs: r.endToEndMs ?? row.endToEndMs,
                  delivered: r.delivered || row.delivered,
                }
              : r,
          ),
        );
        return;
      }
      if (row.transcriptId) seen.set(`t:${row.transcriptId}`, row.key);
      if (row.utteranceId) seen.set(`u:${row.utteranceId}`, row.key);
      setRows((prev) => [row, ...prev]);
      gradeRow(row.key, row.text, row.status);
    },
    [gradeRow],
  );

  const settleStop = useCallback(() => {
    const wait = stopWait.current;
    if (wait && wait.takeId === endedTake.current && pendingTranscriptions.current === 0) {
      stopWait.current = null;
      wait.resolve();
    }
  }, []);

  /** The agent's speaking/transcribing signals, which must not undo a 중지 in progress. */
  const setLivePhase = useCallback((next: Phase) => setPhase((p) => (p === "stopping" ? p : next)), []);

  const onMessage = useCallback(
    (payload: Uint8Array, topic: string | undefined, dataTopic: string, takeId: string) => {
      if (topic !== dataTopic) return;
      const msg = parseMessage(payload);
      if (!msg || !mounted.current) return;
      // Only this room's take: anything else is not what this test recorded.
      if (!("take_id" in msg) || msg.take_id !== takeId) return;
      const now = performance.now();
      switch (msg.type) {
        case "error":
        case "cancelled":
          logError(`에이전트가 테이크를 받지 못했습니다 (${msg.type === "error" ? msg.code : "cancelled"}).`);
          endedTake.current = takeId;
          settleStop();
          break;
        case "stopped":
          if (msg.reason === "timeout") logError("테이크가 너무 길어 에이전트가 중지했습니다.");
          // Everything heard before the stop has been announced; an utterance
          // it cut short is already being transcribed (`transcribing` came first).
          endedTake.current = takeId;
          settleStop();
          break;
        case "vad_level":
          setVad({ level: Math.max(0, Math.min(1, msg.probability)), speaking: msg.speaking });
          break;
        case "vad":
          if (msg.state === "speaking") {
            setVad((v) => ({ ...v, speaking: true }));
            setLivePhase("speaking");
          } else {
            silenceTimes.current.push(now);
            setVad((v) => ({ ...v, speaking: false }));
            setLivePhase(pendingTranscriptions.current > 0 ? "transcribing" : "listening");
          }
          break;
        case "transcribing": {
          pendingTranscriptions.current += 1;
          const started = silenceTimes.current.shift();
          if (started !== undefined) utteranceStarted.current.set(msg.utterance_id, started);
          setLivePhase("transcribing");
          break;
        }
        case "transcript": {
          pendingTranscriptions.current = Math.max(0, pendingTranscriptions.current - 1);
          let started = utteranceStarted.current.get(msg.utterance_id);
          utteranceStarted.current.delete(msg.utterance_id);
          if (started === undefined) started = silenceTimes.current.shift();
          const endToEndMs = started !== undefined ? Math.round(now - started) : null;
          const row: TranscriptRow = {
            key: msg.transcript_id ?? `utt:${msg.utterance_id}`,
            at: new Date().toISOString(),
            utteranceId: msg.utterance_id,
            transcriptId: msg.transcript_id,
            seq: msg.seq,
            text: msg.text,
            status: msg.status,
            error: msg.error,
            provider: msg.provider,
            model: msg.model,
            confidence: msg.confidence,
            latencyMs: msg.latency_ms,
            endToEndMs,
            delivered: msg.delivered,
            source: "data",
            grade: null,
          };
          addRow(row);
          if (!msg.delivered || msg.transcript_id === null) {
            logError(
              msg.text
                ? `인식 결과를 API에 저장하지 못했습니다: "${msg.text}"`
                : "인식 결과를 API에 저장하지 못했습니다.",
            );
          }
          if (msg.status === "failed") {
            logError(`인식 실패: ${msg.error ?? "원인 불명"}`);
          }
          setPhase((p) => (p === "transcribing" && pendingTranscriptions.current === 0 ? "listening" : p));
          settleStop();
          break;
        }
      }
    },
    [addRow, logError, settleStop, setLivePhase],
  );

  /** The room dropped or never came up: end its session, so 시작 opens a new one. */
  const abandonRoom = useCallback((room: Room) => {
    if (roomRef.current !== room) return;
    const sessionId = sessionIdRef.current;
    roomRef.current = null;
    sessionIdRef.current = null;
    dataTopicRef.current = null;
    takeRef.current = null;
    setVad({ level: 0, speaking: false });
    setPhase("error");
    void room.disconnect().catch(() => undefined);
    if (sessionId) void speechApi.endSession(sessionId).catch(() => undefined);
  }, []);

  const start = useCallback(async () => {
    if (roomRef.current) return;
    attempt.current += 1;
    setPhase("opening");
    setRealtimeUnavailable(false);
    setRows([]);
    setVad({ level: 0, speaking: false });
    silenceTimes.current = [];
    utteranceStarted.current.clear();
    pendingTranscriptions.current = 0;
    polledSeq.current = 0;
    seenKeys.current.clear();

    let opened: SpeechSession;
    let livekit: Awaited<ReturnType<typeof loadLiveKit>>;
    try {
      [opened, livekit] = await Promise.all([speechApi.openSession(), loadLiveKit()]);
    } catch (e) {
      if (!mounted.current) return;
      if (isRealtimeUnavailable(e)) setRealtimeUnavailable(true);
      logError(`세션을 열지 못했습니다: ${errorMessage(e)}`);
      setPhase("error");
      return;
    }
    if (!mounted.current) {
      void speechApi.endSession(opened.session_id).catch(() => undefined);
      return;
    }
    setSession(opened);
    sessionIdRef.current = opened.session_id;
    dataTopicRef.current = opened.data_topic;
    if (!opened.agent_online)
      logError("STT 에이전트가 오프라인입니다. 마이크는 연결되지만 인식 결과가 오지 않을 수 있습니다.");
    setPhase("connecting");

    const { Room, RoomEvent } = livekit;
    const room = new Room();
    roomRef.current = room;
    const takeId = newTakeId();
    takeRef.current = takeId;
    room.on(RoomEvent.DataReceived, (payload, _participant, _kind, topic) =>
      onMessage(payload, topic, opened.data_topic, takeId),
    );
    room.on(RoomEvent.Disconnected, (reason) => {
      if (roomRef.current !== room || !mounted.current) return;
      logError(`LiveKit 연결이 끊어졌습니다${reason !== undefined ? ` (코드 ${reason})` : ""}.`);
      abandonRoom(room);
    });
    room.on(RoomEvent.MediaDevicesError, (e) => logError(`마이크 오류: ${e.message}`));
    room.on(RoomEvent.Reconnecting, () => logError("LiveKit에 다시 연결하는 중입니다."));

    try {
      await room.connect(opened.url, opened.token);
      // The agent hears speech only inside a take: announce it before the microphone opens.
      await room.localParticipant.publishData(takeMessage("start", takeId), {
        reliable: true,
        topic: opened.data_topic,
      });
      await room.localParticipant.setMicrophoneEnabled(true);
      if (deviceId) await room.switchActiveDevice("audioinput", deviceId);
    } catch (e) {
      if (!mounted.current) return;
      logError(`LiveKit 연결 또는 마이크 시작에 실패했습니다: ${e instanceof Error ? e.message : String(e)}`);
      abandonRoom(room);
      return;
    }
    if (!mounted.current || roomRef.current !== room) return;
    setPhase("listening");
    // Permission is granted now, so the list carries labels.
    void refreshDevices();
  }, [abandonRoom, deviceId, logError, onMessage, refreshDevices]);

  const stop = useCallback(async () => {
    const room = roomRef.current;
    const sessionId = sessionIdRef.current;
    const dataTopic = dataTopicRef.current;
    const takeId = takeRef.current;
    takeRef.current = null;
    roomRef.current = null;
    sessionIdRef.current = null;
    dataTopicRef.current = null;
    const mine = attempt.current;
    // The wait below can take seconds; show it, and keep 중지 from being
    // pressed again (a second press would find nothing to stop and bring
    // back 시작 while this one is still leaving the room).
    if (room || sessionId) setPhase("stopping");
    if (room) {
      // 중지 is final: tell the agent so it closes the utterance in flight
      // now (no 1.1 s pause), mute, and leave the room only once that
      // utterance's transcript is in — bounded, so a silent agent never
      // leaves the page hanging.
      const settled = new Promise<void>((resolve) => {
        stopWait.current = { takeId, resolve };
      });
      // The agent may have ended the take already (its 30 s limit): it will not answer this stop.
      settleStop();
      try {
        if (takeId)
          await room.localParticipant.publishData(takeMessage("stop", takeId), {
            reliable: true,
            topic: dataTopic ?? undefined,
          });
      } catch {
        // The room is gone; the bound below ends the wait.
      }
      try {
        await room.localParticipant.setMicrophoneEnabled(false);
      } catch {
        // The track may already be gone; disconnecting below releases it anyway.
      }
      await Promise.race([settled, new Promise<void>((resolve) => setTimeout(resolve, STOP_WAIT_MS))]);
      stopWait.current = null;
      await room.disconnect().catch(() => undefined);
    }
    if (sessionId) {
      try {
        await speechApi.endSession(sessionId);
      } catch (e) {
        logError(`세션을 닫지 못했습니다: ${errorMessage(e)}`);
      }
    }
    if (!mounted.current || attempt.current !== mine) return;
    setVad({ level: 0, speaking: false });
    setPhase("idle");
  }, [logError, settleStop]);

  const changeDevice = useCallback(
    async (id: string) => {
      setDeviceId(id);
      const room = roomRef.current;
      if (room) {
        try {
          // 기본 마이크 has no id: "default" as a preference, since not every browser lists one.
          await room.switchActiveDevice("audioinput", id || "default", id !== "");
        } catch (e) {
          logError(`마이크를 바꾸지 못했습니다: ${e instanceof Error ? e.message : String(e)}`);
        }
      }
    },
    [logError],
  );

  // Fallback: the stored transcripts, merged by transcript_id.
  const sessionId = session?.session_id ?? null;
  const poll = useQuery({
    queryKey: ["admin", "speech", "session", sessionId, "transcripts"],
    queryFn: () => speechApi.sessionTranscripts(sessionId!, polledSeq.current),
    // Kept up while 중지 waits for the agent's last transcript, in case its data message is lost.
    enabled: (connected || phase === "stopping") && sessionId !== null,
    refetchInterval: 3_000,
    refetchIntervalInBackground: true,
  });
  const polled = poll.data;
  useEffect(() => {
    if (!polled?.transcripts) return;
    for (const t of polled.transcripts) addRow(fromView(t));
    if (typeof polled.last_seq === "number") polledSeq.current = Math.max(polledSeq.current, polled.last_seq);
  }, [polled, addRow]);

  return {
    phase,
    connected,
    session,
    vad,
    rows,
    errors,
    realtimeUnavailable,
    devices,
    deviceId,
    expected,
    setExpected,
    start,
    stop,
    changeDevice,
    refreshDevices,
    clearErrors: () => setErrors([]),
  };
}

function fromView(t: TranscriptView): TranscriptRow {
  return {
    key: t.transcript_id,
    at: t.created_at,
    utteranceId: t.utterance_id,
    transcriptId: t.transcript_id,
    seq: t.seq,
    text: t.text,
    status: t.status,
    error: t.error,
    provider: t.provider,
    model: t.model,
    confidence: t.confidence,
    latencyMs: t.latency_ms,
    endToEndMs: null,
    delivered: true,
    source: "poll",
    grade: null,
  };
}
