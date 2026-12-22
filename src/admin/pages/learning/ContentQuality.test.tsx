import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ToastProvider } from "../../../hooks/ToastProvider";
import { expectTextLimit } from "../../../test/expectTextLimit";
import { ContentQualityPage } from "./ContentQuality";
import { ApiError } from "../../../lib/http";
import { learningApi } from "../../learningApi";
import type { ContentVersionDetail } from "../../learningApi";

vi.mock("../../learningApi", async () => {
  const actual = await vi.importActual<typeof import("../../learningApi")>("../../learningApi");
  return {
    ...actual,
    learningApi: {
      ...actual.learningApi,
      coverage: vi.fn(),
      content: vi.fn(),
      versions: vi.fn(),
      version: vi.fn(),
      submitVersion: vi.fn(),
      publishVersion: vi.fn(),
      reviewVersion: vi.fn(),
      retireVersion: vi.fn(),
      blindView: vi.fn(),
      blindSolve: vi.fn(),
      metricDefinitions: vi.fn(),
    },
  };
});

let scopes: string[] = ["content:read"];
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

function renderAt(path: string) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <ToastProvider>
        <MemoryRouter initialEntries={[path]}>
          <ContentQualityPage />
        </MemoryRouter>
      </ToastProvider>
    </QueryClientProvider>,
  );
}

const SUMMARY = {
  version_id: "cv_1",
  item_key: "quiz:q1",
  item_kind: "quiz",
  version_no: 1,
  lifecycle: "in_review",
  review_status: "pending",
  track: "topik",
  band: 2,
  task_type: "reading_01",
  topic_id: null,
  is_scored_objective: true,
  validation_passed: true,
  preview: "( ) 비가 와서 집에 있었어요.",
  created_at: "2026-09-26T00:00:00Z",
  revision: 4,
};

const DETAIL: ContentVersionDetail = {
  ...SUMMARY,
  public_payload: { prompt: "빈칸", choices: ["어제", "내일"], choice_keys: ["1", "2"] },
  answer_key: { correct_answer: "1" },
  explanations: [],
  skills: [],
  validation: [],
  reviews: [],
  actions: [],
  issues: [],
  provenance: {},
  authoring_method: "human",
  source_use: "original",
  difficulty_estimate: 0.2,
  difficulty_method: "editorial_level_v1",
  retirement_reason: null,
  retirement_severity: null,
  publication_check: { policy: "pub-v1", allowed: false, blockers: ["blind_solve_missing"] },
  item_published_version_no: null,
  latest_version_no: 1,
};

describe("ContentQualityPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    scopes = ["content:read"];
    api.metricDefinitions.mockResolvedValue({ reporting_timezone: "Asia/Seoul", metrics: [] });
    api.versions.mockResolvedValue({ items: [SUMMARY], total: 1, page: 1, page_size: 25 });
    api.version.mockResolvedValue(DETAIL);
  });

  it("renders shortage badges from coverage", async () => {
    api.coverage.mockResolvedValue({
      model_version: "coverage-v1",
      assumptions: {
        new_items_per_session: 6,
        sessions_per_week: 5,
        variation_weeks: 4,
        customization_headroom: 1.5,
        required_new_items: 180,
      },
      bands: [
        {
          track: "topik",
          band: 3,
          eligible: 12,
          approved: 0,
          legacy_unreviewed: 12,
          auto_published: 0,
          required_new_items: 180,
          shortage: 168,
          status: "short",
        },
        {
          track: "topik",
          band: 4,
          eligible: 200,
          approved: 10,
          legacy_unreviewed: 120,
          auto_published: 70,
          required_new_items: 180,
          shortage: 0,
          status: "ok",
        },
      ],
      skills: [],
      topics: [],
      modalities: [],
      lifecycle: [],
      eligible_without_skill_link: 3,
    });
    renderAt("/learning/content");
    expect(await screen.findByText("부족")).toBeInTheDocument();
    expect(screen.getByText("충분")).toBeInTheDocument();
    expect(screen.getByText("168")).toBeInTheDocument();
    // Content the automated checks published is counted on its own.
    expect(screen.getByRole("columnheader", { name: "자동 게시" })).toBeInTheDocument();
    expect(screen.getByText("70")).toBeInTheDocument();
  });

  it("shows 아직 데이터 없음 for a ratio with no eligible data", async () => {
    api.content.mockResolvedValue({
      items: [
        {
          version_id: "cv_1",
          item_key: "quiz:q1",
          preview: "다음을 읽고 알맞은 것을 고르십시오.",
          version_no: 1,
          track: "topik",
          band: 2,
          task_type: "reading_01",
          review_status: "legacy_unreviewed",
          lifecycle: "published",
          exposures: 2,
          first_attempts: 0,
          independent_accuracy: {
            metric: "independent_accuracy@1",
            status: "no_eligible_data",
            value: null,
            numerator: 0,
            denominator: 0,
          },
          independent_accuracy_by_learner_band: {},
          assisted_first_attempts: 0,
          editorial_difficulty: 0.2,
          observed_difficulty: null,
          choice_distribution: {},
          correct_choice: "1",
          issues: {},
        },
      ],
      total: 1,
      page: 1,
      page_size: 25,
      review_backlog: {},
      open_issues: 0,
    });
    renderAt("/learning/content?tab=diagnostics");
    expect(await screen.findByText("아직 데이터 없음")).toBeInTheDocument();
    expect(screen.queryByText("0.0%")).not.toBeInTheDocument();
    // The item reads as what it says, never as its key or version id.
    expect(screen.getByText("다음을 읽고 알맞은 것을 고르십시오.")).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/quiz:q1|cv_1/);
  });

  it("names the version's skills and never shows its ids", async () => {
    api.version.mockResolvedValue({
      ...DETAIL,
      skills: [
        {
          skill_id: "grammar.euni_kka",
          name_ko: "-(으)니까",
          role: "primary",
          dimension: "production",
          source: "author",
        },
      ],
    });
    renderAt("/learning/content?tab=queue");
    await userEvent.click(await screen.findByText(SUMMARY.preview));
    expect(await screen.findByText("-(으)니까 (주/산출)")).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/grammar\.euni_kka|quiz:q1|cv_1/);
  });

  it("hides publish without content:publish", async () => {
    renderAt("/learning/content?tab=queue");
    await userEvent.click(await screen.findByText(SUMMARY.preview));
    expect(await screen.findByText("블라인드 풀이 없음")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "게시" })).not.toBeInTheDocument();
  });

  async function openPublishable() {
    scopes = ["content:read", "content:publish", "content:review"];
    api.version.mockResolvedValue({
      ...DETAIL,
      publication_check: { policy: "pub-v1", allowed: true, blockers: [] },
    });
    renderAt("/learning/content?tab=queue");
    await userEvent.click(await screen.findByText(SUMMARY.preview));
  }

  describe("field limits match the API", () => {
    it("publish reason: ReasonRequest.reason, 300", async () => {
      await openPublishable();
      await userEvent.click(await screen.findByRole("button", { name: "게시" }));
      const dialog = screen.getByRole("dialog", { name: "버전 게시" });
      await expectTextLimit(within(dialog).getByLabelText("게시 사유"), 300, {
        save: () => within(dialog).getByRole("button", { name: "게시" }),
        trimmed: true, // publishVersion sends it trimmed
      });
    });

    it("review memo on the page: ReviewRequest.note, 2000", async () => {
      await openPublishable();
      await screen.findByRole("button", { name: "반려" });
      await expectTextLimit(screen.getByRole("textbox", { name: "메모" }), 2000, {
        save: () => screen.getByRole("button", { name: "반려" }),
      });
      expect(screen.getByRole("button", { name: "승인" })).toBeEnabled();
    });

    it("review memo in the confirmation: ReviewRequest.note, 2000", async () => {
      await openPublishable();
      await userEvent.click(await screen.findByRole("button", { name: "반려" }));
      const dialog = screen.getByRole("dialog", { name: "버전 반려" });
      await expectTextLimit(within(dialog).getByLabelText("반려 사유"), 2000, {
        save: () => within(dialog).getByRole("button", { name: "반려" }),
      });
    });

    async function openRetire() {
      scopes = ["content:read", "content:publish"];
      api.version.mockResolvedValue({ ...DETAIL, lifecycle: "published" });
      renderAt("/learning/content?tab=queue");
      await userEvent.click(await screen.findByText(SUMMARY.preview));
      await userEvent.click(await screen.findByRole("button", { name: "회수" }));
      return screen.getByRole("dialog", { name: "버전 회수" });
    }

    it("retire reason: RetireRequest.reason, 200", async () => {
      const dialog = await openRetire();
      await expectTextLimit(within(dialog).getByLabelText("회수 사유"), 200, {
        save: () => within(dialog).getByRole("button", { name: "회수" }),
      });
    });

    it("counts the retire reason's minimum in code points, as the API does", async () => {
      api.retireVersion.mockResolvedValue({ ...DETAIL, lifecycle: "retired" });
      const dialog = await openRetire();
      await userEvent.click(within(dialog).getByLabelText("회수 사유"));
      await userEvent.paste("\u{1F600}\u{1F600}"); // four UTF-16 units, two characters
      await userEvent.click(within(dialog).getByRole("button", { name: "회수" }));
      expect(api.retireVersion).not.toHaveBeenCalled();
      await userEvent.click(within(dialog).getByLabelText("회수 사유"));
      await userEvent.paste("\u{1F600}");
      await userEvent.click(within(dialog).getByRole("button", { name: "회수" }));
      await waitFor(() => expect(api.retireVersion).toHaveBeenCalledTimes(1));
    });

    it("blind answer: BlindSolveRequest.answer, 200", async () => {
      scopes = ["content:read", "content:review"];
      api.blindView.mockResolvedValue({
        version_id: "cv_1",
        item_kind: "quiz",
        task_type: "reading_01",
        band: 2,
        public_payload: { prompt: "빈칸", choices: ["어제", "내일"], choice_keys: ["1", "2"] },
        answer_format_hint: "choice key, e.g. 2",
      });
      renderAt("/learning/content?tab=queue");
      await userEvent.click(await screen.findByRole("button", { name: "블라인드 풀이" }));
      await expectTextLimit(await screen.findByLabelText("내 답"), 200, {
        save: () => screen.getByRole("button", { name: "제출" }),
      });
    });
  });

  it("asks before publishing, naming the version and what follows", async () => {
    await openPublishable();
    await userEvent.click(await screen.findByRole("button", { name: "게시" }));
    const dialog = screen.getByRole("dialog", { name: "버전 게시" });
    expect(dialog).toHaveTextContent(`“${SUMMARY.preview}” v1`);
    expect(dialog).toHaveTextContent("학습자에게 바로 나오고");
    expect(api.publishVersion).not.toHaveBeenCalled();
  });

  it("publishes nothing when the confirmation is cancelled", async () => {
    await openPublishable();
    await userEvent.click(await screen.findByRole("button", { name: "게시" }));
    await userEvent.click(
      within(screen.getByRole("dialog", { name: "버전 게시" })).getByRole("button", { name: "취소" }),
    );
    expect(screen.queryByRole("dialog", { name: "버전 게시" })).not.toBeInTheDocument();
    expect(api.publishVersion).not.toHaveBeenCalled();
  });

  it("publishes once on confirm, with the reason, however often confirm is clicked", async () => {
    let finish!: (v: ContentVersionDetail) => void;
    api.publishVersion.mockImplementation(() => new Promise((r) => (finish = r)));
    await openPublishable();
    await userEvent.click(await screen.findByRole("button", { name: "게시" }));
    const dialog = screen.getByRole("dialog", { name: "버전 게시" });
    await userEvent.type(within(dialog).getByLabelText("게시 사유"), "검수 완료");
    const confirm = within(dialog).getByRole("button", { name: "게시" });
    await userEvent.click(confirm);
    await userEvent.click(confirm);
    expect(confirm).toBeDisabled();
    expect(api.publishVersion).toHaveBeenCalledTimes(1);
    expect(api.publishVersion).toHaveBeenCalledWith("cv_1", 4, "검수 완료");
    finish({ ...DETAIL, lifecycle: "published" });
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "버전 게시" })).not.toBeInTheDocument());
    expect(api.publishVersion).toHaveBeenCalledTimes(1);
  });

  it("asks before rejecting, keeps the reason in the dialog, and cancel records nothing", async () => {
    await openPublishable();
    await userEvent.click(await screen.findByRole("button", { name: "반려" }));
    const dialog = screen.getByRole("dialog", { name: "버전 반려" });
    expect(dialog).toHaveTextContent(`“${SUMMARY.preview}” v1`);
    expect(dialog).toHaveTextContent("다시 검수하거나 게시할 수 없어요");
    expect(within(dialog).getByLabelText("반려 사유")).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole("button", { name: "취소" }));
    expect(api.reviewVersion).not.toHaveBeenCalled();
  });

  it("records one rejection, with its reason, on confirm", async () => {
    let finish!: (v: ContentVersionDetail) => void;
    api.reviewVersion.mockImplementation(() => new Promise((r) => (finish = r)));
    await openPublishable();
    await userEvent.click(await screen.findByRole("button", { name: "반려" }));
    const dialog = screen.getByRole("dialog", { name: "버전 반려" });
    await userEvent.type(within(dialog).getByLabelText("반려 사유"), "정답이 둘이에요");
    const confirm = within(dialog).getByRole("button", { name: "반려" });
    await userEvent.click(confirm);
    await userEvent.click(confirm);
    expect(api.reviewVersion).toHaveBeenCalledTimes(1);
    expect(api.reviewVersion).toHaveBeenCalledWith("cv_1", {
      decision: "rejected",
      checklist: {},
      note: "정답이 둘이에요",
      expected_revision: 4,
    });
    finish({ ...DETAIL, lifecycle: "rejected" });
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "버전 반려" })).not.toBeInTheDocument());
  });

  it("asks before approving or requesting changes too", async () => {
    api.reviewVersion.mockResolvedValue({ ...DETAIL, review_status: "approved" });
    await openPublishable();
    await userEvent.click(await screen.findByRole("button", { name: "수정 요청" }));
    expect(screen.getByRole("dialog", { name: "수정 요청" })).toHaveTextContent("초안으로 돌아가고");
    await userEvent.click(
      within(screen.getByRole("dialog", { name: "수정 요청" })).getByRole("button", { name: "취소" }),
    );
    await userEvent.click(screen.getByRole("button", { name: "승인" }));
    const dialog = screen.getByRole("dialog", { name: "검수 승인" });
    expect(api.reviewVersion).not.toHaveBeenCalled();
    await userEvent.click(within(dialog).getByRole("button", { name: "승인" }));
    await waitFor(() => expect(api.reviewVersion).toHaveBeenCalledTimes(1));
    expect(api.reviewVersion.mock.calls[0][1]).toMatchObject({ decision: "approved" });
  });

  it("does not offer to publish a version the publication check blocks", async () => {
    // The server answers 409 content.publication_blocked; the reasons are
    // already listed, so the button is simply unavailable.
    scopes = ["content:read", "content:publish"];
    renderAt("/learning/content?tab=queue");
    await userEvent.click(await screen.findByText(SUMMARY.preview));
    expect(await screen.findByText("블라인드 풀이 없음")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "게시" })).toBeDisabled();
  });

  it("blind solve never loads the version detail (with its key)", async () => {
    scopes = ["content:read", "content:review"];
    api.blindView.mockResolvedValue({
      version_id: "cv_1",
      item_kind: "quiz",
      task_type: "reading_01",
      band: 2,
      public_payload: { prompt: "빈칸", choices: ["어제", "내일"], choice_keys: ["1", "2"] },
      answer_format_hint: "choice key, e.g. 2",
    });
    api.blindSolve.mockResolvedValue({ review_id: "crv_1", agrees_with_key: true });
    renderAt("/learning/content?tab=queue");
    await userEvent.click(await screen.findByRole("button", { name: "블라인드 풀이" }));
    await userEvent.type(await screen.findByLabelText("내 답"), "1");
    const listReads = () => api.versions.mock.calls.filter(([params]) => params.page === 1).length;
    expect(listReads()).toBe(1);
    await userEvent.click(screen.getByRole("button", { name: "제출" }));
    await waitFor(() => expect(api.blindSolve).toHaveBeenCalledWith("cv_1", { answer: "1" }));
    expect(api.version).not.toHaveBeenCalled();
    // A solve can open an issue, so the queue is re-read rather than left stale.
    await waitFor(() => expect(listReads()).toBe(2));
  });
});

describe("ContentQualityPage review conflicts and learner exposure", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    scopes = ["content:read", "content:write", "content:publish", "content:review"];
    api.metricDefinitions.mockResolvedValue({ reporting_timezone: "Asia/Seoul", metrics: [] });
    api.versions.mockResolvedValue({ items: [SUMMARY], total: 1, page: 1, page_size: 25 });
    api.version.mockResolvedValue(DETAIL);
  });

  it("sends the revision on screen when asking for review", async () => {
    api.version.mockResolvedValue({ ...DETAIL, lifecycle: "draft", revision: 7 });
    api.submitVersion.mockResolvedValue({ ...DETAIL, lifecycle: "in_review", revision: 8 });
    renderAt("/learning/content?tab=queue");
    await userEvent.click(await screen.findByText(SUMMARY.preview));
    await userEvent.click(await screen.findByRole("button", { name: "검수 요청" }));
    await waitFor(() => expect(api.submitVersion).toHaveBeenCalledWith("cv_1", 7));
  });

  it("reloads the version and says why when another reviewer changed it first", async () => {
    api.version.mockResolvedValue({
      ...DETAIL,
      publication_check: { policy: "pub-v1", allowed: true, blockers: [] },
    });
    api.publishVersion.mockRejectedValue(
      new ApiError(409, "content.version_stale", "changed", { current_revision: 6, lifecycle: "draft" }),
    );
    renderAt("/learning/content?tab=queue");
    await userEvent.click(await screen.findByText(SUMMARY.preview));
    await userEvent.click(await screen.findByRole("button", { name: "게시" }));
    const dialog = screen.getByRole("dialog", { name: "버전 게시" });
    expect(api.version).toHaveBeenCalledTimes(1);
    await userEvent.click(within(dialog).getByRole("button", { name: "게시" }));
    expect(await screen.findByText(/다른 검수자가 이 버전을 바꿨어요/)).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "버전 게시" })).not.toBeInTheDocument());
    await waitFor(() => expect(api.version).toHaveBeenCalledTimes(2));
  });

  it("says whether learners see the item, and points to a newer version", async () => {
    api.version.mockResolvedValue({ ...DETAIL, item_published_version_no: null, latest_version_no: 3 });
    renderAt("/learning/content?tab=queue");
    await userEvent.click(await screen.findByText(SUMMARY.preview));
    expect(await screen.findByText("게시된 버전이 없어 학습자에게 보이지 않아요")).toBeInTheDocument();
    expect(screen.getByText("더 새로운 버전 v3이 있어요")).toBeInTheDocument();
  });

  it("names the version learners get when it is another one", async () => {
    api.version.mockResolvedValue({ ...DETAIL, version_no: 2, item_published_version_no: 1, latest_version_no: 2 });
    renderAt("/learning/content?tab=queue");
    await userEvent.click(await screen.findByText(SUMMARY.preview));
    expect(await screen.findByText("학습자에게는 v1이 보여요")).toBeInTheDocument();
    expect(screen.queryByText(/더 새로운 버전/)).not.toBeInTheDocument();
  });

  it("counts what waits for a reviewer and filters to it", async () => {
    api.versions.mockImplementation(async (params) => {
      if (params.page_size === 1 && params.lifecycle === "in_review")
        return { items: [], total: 12, page: 1, page_size: 1 };
      if (params.page_size === 1 && params.lifecycle === "draft") return { items: [], total: 5, page: 1, page_size: 1 };
      return { items: [SUMMARY], total: 1, page: 1, page_size: 25 };
    });
    renderAt("/learning/content?tab=queue");
    expect(await screen.findByRole("button", { name: "검수 중 12건" })).toBeInTheDocument();
    await userEvent.click(await screen.findByRole("button", { name: "검수 요청 전 초안 5건" }));
    await waitFor(() =>
      expect(api.versions).toHaveBeenCalledWith(
        expect.objectContaining({ lifecycle: "draft", review_status: "pending", page_size: 25 }),
      ),
    );
  });
});

describe("ContentQualityPage labels", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    scopes = ["content:read"];
    api.metricDefinitions.mockResolvedValue({ reporting_timezone: "Asia/Seoul", metrics: [] });
    api.versions.mockResolvedValue({ items: [SUMMARY], total: 1, page: 1, page_size: 25 });
  });

  it("says why a version whose catalogue row was deleted cannot be published", async () => {
    api.version.mockResolvedValue({
      ...DETAIL,
      publication_check: { policy: "pub-v1", allowed: false, blockers: ["catalogue_row_deleted"] },
    });
    renderAt("/learning/content?tab=queue");
    await userEvent.click(await screen.findByText(SUMMARY.preview));
    expect(await screen.findByText("원본 콘텐츠가 삭제됨")).toBeInTheDocument();
    expect(document.body.textContent).not.toContain("catalogue_row_deleted");
  });

  it("names reported problems by status in words", async () => {
    api.content.mockResolvedValue({
      items: [
        {
          version_id: "cv_1",
          item_key: "quiz:q1",
          preview: "문항",
          version_no: 1,
          track: "topik",
          band: 2,
          task_type: "reading_01",
          review_status: "approved",
          lifecycle: "published",
          exposures: 2,
          first_attempts: 0,
          independent_accuracy: {
            metric: "independent_accuracy@1",
            status: "no_eligible_data",
            value: null,
            numerator: 0,
            denominator: 0,
          },
          independent_accuracy_by_learner_band: {},
          assisted_first_attempts: 0,
          editorial_difficulty: 0.2,
          observed_difficulty: null,
          choice_distribution: {},
          correct_choice: "1",
          issues: { open: 2, resolved: 1 },
        },
      ],
      total: 1,
      page: 1,
      page_size: 25,
      review_backlog: {},
      open_issues: 2,
    });
    renderAt("/learning/content?tab=diagnostics");
    expect(await screen.findByText("접수 2, 해결됨 1")).toBeInTheDocument();
  });
});
