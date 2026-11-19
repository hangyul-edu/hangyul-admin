import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ToastProvider } from "../../../hooks/ToastProvider";
import { expectTextLimit } from "../../../test/expectTextLimit";
import { AiOpsPage } from "./AiOps";
import { learningApi } from "../../learningApi";

vi.mock("../../learningApi", async () => {
  const actual = await vi.importActual<typeof import("../../learningApi")>("../../learningApi");
  return {
    ...actual,
    learningApi: {
      ...actual.learningApi,
      aiFeatures: vi.fn(),
      updateAiFeature: vi.fn(),
      aiUsage: vi.fn(),
      tutorTurns: vi.fn(),
      tutorReliability: vi.fn(),
      reviewTutorTurn: vi.fn(),
    },
  };
});

let scopes: string[] = ["ai:read"];
vi.mock("../../auth", () => ({
  useAdminAuth: () => ({
    status: "signed-in",
    me: null,
    login: vi.fn(),
    logout: vi.fn(),
    can: (scope: string) => scopes.includes(scope),
  }),
}));

const api = vi.mocked(learningApi);

function renderPage() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <ToastProvider>
        <MemoryRouter initialEntries={["/learning/ai"]}>
          <AiOpsPage />
        </MemoryRouter>
      </ToastProvider>
    </QueryClientProvider>,
  );
}

const EMPTY_RATIO = {
  metric: "tutor_reliability@1",
  status: "no_eligible_data" as const,
  value: null,
  numerator: 0,
  denominator: 0,
};

describe("AiOpsPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    scopes = ["ai:read"];
    api.aiFeatures.mockResolvedValue({
      rate_card_version: "rc-2026-09-26",
      currency: "USD",
      features: [
        {
          feature: "customization.interpret",
          tier: "generation",
          enabled: true,
          disabled_reason: null,
          per_user_daily_cents: 20,
          monthly_cents: 0,
          timeout_seconds: 8,
          max_attempts: 2,
          overridden: false,
          month_to_date_usd_estimated: "1.504999999",
          month_to_date_calls_cent_rounded: 2,
        },
      ],
    });
    api.aiUsage.mockResolvedValue({
      window_days: 7,
      currency: "USD",
      rate_card_version: "rc-2026-09-26",
      cost_note: "Estimated from the rate card.",
      groups: [],
      legacy_unattributed: { calls: 0, cost_usd: "0.000000000", calls_cost_cent_rounded: 0, by_purpose: {} },
    });
    api.tutorReliability.mockResolvedValue({
      overall: { ...EMPTY_RATIO, leaks: 0, leak_rate: null },
      by_route: {},
      note: "",
    });
    api.tutorTurns.mockResolvedValue({ items: [], total: 0, page: 1, page_size: 25, transcripts_included: false });
  });

  it("hides the toggle without ai:write and says transcripts are restricted", async () => {
    renderPage();
    expect(await screen.findByText("맞춤 요청 해석")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "끄기" })).not.toBeInTheDocument();
    expect(await screen.findByText("대화 원문은 보이지 않아요")).toBeInTheDocument();
    // Empty reliability sample and empty tables say so, never 0%.
    expect((await screen.findAllByText("아직 데이터 없음")).length).toBeGreaterThan(0);
    expect(screen.queryByText("0.0%")).not.toBeInTheDocument();
  });

  it("shows exact spend rounded once for display, and limits in whole cents", async () => {
    api.aiUsage.mockResolvedValue({
      window_days: 7,
      currency: "USD",
      rate_card_version: "rc-2026-10-06",
      cost_note: "Estimated from the rate card.",
      groups: [
        {
          feature: "customization.interpret",
          model: "gemini-3.5-flash-lite",
          prompt_version: "v1",
          calls: 3,
          outcomes: { ok: 3 },
          retries: 0,
          input_tokens: 3600,
          output_tokens: 2700,
          cost_usd_estimated: "0.007830000",
          calls_cost_unavailable: 0,
          calls_cost_cent_rounded: 1,
          latency_ms_p50: 100,
          latency_ms_p95: 120,
          error_rate: 0,
        },
      ],
      legacy_unattributed: { calls: 4, cost_usd: "0.000465000", calls_cost_cent_rounded: 0, by_purpose: {} },
    });
    renderPage();
    // $1.504999999 is US$1.50 (half up at the cent), the 20¢ cap reads as cents.
    expect(await screen.findByText("US$1.50")).toBeInTheDocument();
    expect(screen.getByText("US$0.20")).toBeInTheDocument();
    expect(screen.getByText("예전 호출 2건은 1센트 올림")).toBeInTheDocument();
    // Three 0.261¢ calls are 0.783¢ summed exactly: US$0.01 half up (rounding
    // each call first would have read US$0.03).
    expect(await screen.findByText("US$0.01")).toBeInTheDocument();
    expect(screen.getByText("예전 호출 1건은 1센트 올림")).toBeInTheDocument();
    // Under half a cent: four places, never US$0.00.
    expect(screen.getByText(/US\$0\.0005 \(추정\)은 위 표에 포함되지 않아요/)).toBeInTheDocument();
  });

  it("turns a feature off with a reason when allowed", async () => {
    scopes = ["ai:read", "ai:write"];
    api.updateAiFeature.mockResolvedValue({ feature: "customization.interpret", enabled: false });
    renderPage();
    await userEvent.click(await screen.findByRole("button", { name: "끄기" }));
    await userEvent.type(screen.getByLabelText("사유"), "provider incident");
    await userEvent.click(screen.getByRole("button", { name: "적용" }));
    await waitFor(() =>
      expect(api.updateAiFeature).toHaveBeenCalledWith("customization.interpret", {
        enabled: false,
        reason: "provider incident",
      }),
    );
  });

  it("limits the reason to FeatureControlUpdate.reason, 300", async () => {
    scopes = ["ai:read", "ai:write"];
    renderPage();
    await userEvent.click(await screen.findByRole("button", { name: "끄기" }));
    await expectTextLimit(screen.getByLabelText("사유"), 300, {
      save: () => screen.getByRole("button", { name: "적용" }),
    });
  });

  it("counts the reason's minimum in code points, as the API does", async () => {
    scopes = ["ai:read", "ai:write"];
    renderPage();
    await userEvent.click(await screen.findByRole("button", { name: "끄기" }));
    await userEvent.click(screen.getByLabelText("사유"));
    await userEvent.paste("\u{1F600}\u{1F600}"); // four UTF-16 units, two characters
    expect(screen.getByRole("button", { name: "적용" })).toBeDisabled();
    await userEvent.paste("\u{1F600}");
    expect(screen.getByRole("button", { name: "적용" })).toBeEnabled();
  });

  it("limits the turn review memo to TurnReview.note, 2000", async () => {
    scopes = ["ai:read", "content:review"];
    api.tutorTurns.mockResolvedValue({
      items: [
        {
          turn_id: "turn_1",
          thread_id: "thread_1",
          turn_no: 1,
          mode: "explain",
          route: "grounded",
          leak_check: null,
          failure_code: null,
          suspected_content_error: false,
          issue_id: null,
          model: null,
          prompt_version: null,
          policy_version: "v1",
          latency_ms: null,
          source_refs: [],
          created_at: "2026-10-01T00:00:00Z",
          question: null,
        },
      ],
      total: 1,
      page: 1,
      page_size: 25,
      transcripts_included: false,
    } as never);
    renderPage();
    await userEvent.click(await screen.findByRole("button", { name: "검수" }));
    await expectTextLimit(screen.getByRole("textbox", { name: "메모" }), 2000, {
      save: () => screen.getByRole("button", { name: "저장" }),
    });
  });
});

describe("AiOpsPage feature switch", () => {
  it("does not carry a reason over from a cancelled switch", async () => {
    scopes = ["ai:read", "ai:write"];
    renderPage();
    await userEvent.click(await screen.findByRole("button", { name: "끄기" }));
    await userEvent.type(screen.getByLabelText("사유"), "written for another feature");
    await userEvent.click(screen.getByRole("button", { name: "취소" }));
    await userEvent.click(await screen.findByRole("button", { name: "끄기" }));
    expect(screen.getByLabelText("사유")).toHaveValue("");
    expect(screen.getByRole("button", { name: "적용" })).toBeDisabled();
  });
});
