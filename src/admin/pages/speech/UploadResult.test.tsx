/** The upload test's result facts, as POST /admin/speech/transcribe answers them. */
import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import type { TranscribeResult } from "../../speechApi";
import { UploadResult } from "./UploadTest";

function result(over: Partial<TranscribeResult> = {}): TranscribeResult {
  return {
    text: "안녕하세요",
    provider: "whisper",
    model: "",
    confidence: 0.9,
    language: "ko",
    latency_ms: 420,
    audio_duration_ms: 2000,
    source_container: "webm",
    voice_activity: null,
    no_speech: false,
    ...over,
  };
}

describe("UploadResult", () => {
  it("shows the detected language", () => {
    render(<UploadResult result={result()} bytes={2048} />);
    expect(screen.getByText("언어")).toBeInTheDocument();
    expect(screen.getByText("ko")).toBeInTheDocument();
  });

  it("leaves the language row out when none was detected (the API sends an empty string)", () => {
    render(<UploadResult result={result({ language: "" })} bytes={2048} />);
    expect(screen.queryByText("언어")).not.toBeInTheDocument();
  });
});
