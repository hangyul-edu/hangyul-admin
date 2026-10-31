import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import type { ConnectionDetail } from "../../api";
import { ConnectionBox } from "./ConnectionBox";

function showResult(ok: boolean, message: string, details: ConnectionDetail[]) {
  render(
    <ConnectionBox
      last={null}
      result={{ ok, message, latency_ms: 12, details, used_unsaved_values: false, at: new Date() }}
      canTest
      dirty={false}
      loading={false}
      disabled={false}
      onTest={() => {}}
    />,
  );
}

describe("ConnectionBox", () => {
  it("says why a test failed when its details are plain facts", () => {
    // The LiveKit tester's failure: the reason is in the message, the address in the facts.
    showResult(false, "LiveKit 서버에 연결할 수 없습니다 (timeout).", [{ label: "주소", value: "wss://lk.example" }]);
    expect(screen.getByText("LiveKit 서버에 연결할 수 없습니다 (timeout).")).toBeInTheDocument();
    expect(screen.getByText("주소: wss://lk.example")).toBeInTheDocument();
  });

  it("does not repeat the summary of per-provider lines", () => {
    showResult(false, "openai: 키가 틀렸습니다", [{ provider: "openai", ok: false, message: "키가 틀렸습니다" }]);
    expect(screen.getByText(/openai: 키가 틀렸습니다/)).toHaveTextContent("✕ openai: 키가 틀렸습니다");
    expect(screen.getAllByText(/키가 틀렸습니다/)).toHaveLength(1);
  });

  it("shows the message of a test with no details", () => {
    showResult(true, "연결되었습니다.", []);
    expect(screen.getByText("연결되었습니다.")).toBeInTheDocument();
  });
});
