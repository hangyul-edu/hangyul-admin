import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { learningApi } from "../../learningApi";
import type { ContentDiagnosticRow, ContentVersionDetail, ContentVersionSummary } from "../../learningApi";
import { RatioView } from "../../components/learning";
import { DIMENSION_LABEL, TRACK_LABEL, pct } from "../../lib/learning";
import {
  Badge,
  Button,
  ConfirmDialog,
  DataTable,
  Dl,
  ErrorState,
  Field,
  Input,
  LoadingState,
  Modal,
  Pagination,
  Select,
  Textarea,
  Timestamp,
} from "../../components/kit";
import type { BadgeTone, Column } from "../../components/kit";
import { ListChecks } from "lucide-react";
import { Notice, PageHero, Panel } from "../../components/insights";
import { useUrlFilters } from "../../lib/urlFilters";
import { useAdminAuth } from "../../auth";
import { useToast, useToastError } from "../../../hooks/toast";
import { formatDateTime } from "../../lib/format";
import { topikTypeLabel } from "../../lib/topik";
import { overLimit } from "../../lib/textLimit";
import { ApiError } from "../../../lib/http";

/** The API's limits, in code points (ReasonRequest, ReviewRequest, RetireRequest, BlindSolveRequest). */
const LIMIT = { answer: 200, note: 2000, publishReason: 300, retireReason: 200 } as const;
import {
  AUTHORING_METHOD_LABEL,
  CONTENT_ACTION_LABEL,
  EXPLANATION_KIND_LABEL,
  REVIEW_DECISION_LABEL,
  SENTENCE_TASK_LABEL,
  SEVERITY_LABEL,
  SOURCE_USE_LABEL,
  codeLabel,
} from "../../lib/codeLabels";

type Tab = "coverage" | "diagnostics" | "queue";

/** A version's task type: a sentence task, or the quiz's TOPIK question type. */
const taskTypeLabel = (code: string) => SENTENCE_TASK_LABEL[code] ?? topikTypeLabel(code);

const LIFECYCLE_LABEL: Record<string, string> = {
  draft: "초안",
  in_review: "검수 중",
  published: "게시됨",
  superseded: "대체됨",
  retired: "회수됨",
  rejected: "반려됨",
};

/** Published reads as live, the open states as waiting on someone, the closed ones as done. */
const LIFECYCLE_TONE: Record<string, BadgeTone> = {
  draft: "warning",
  in_review: "warning",
  published: "success",
  superseded: "neutral",
  retired: "neutral",
  rejected: "neutral",
};

const REVIEW_STATUS_LABEL: Record<string, string> = {
  legacy_unreviewed: "기존 콘텐츠(미검수)",
  auto_published: "자동 게시(미검수)",
  pending: "검수 대기",
  approved: "승인됨",
  changes_requested: "수정 요청",
  rejected: "반려됨",
};

const BLOCKER_LABEL: Record<string, string> = {
  validation_failed: "자동 검증 실패",
  media_not_ready: "필수 미디어 없음",
  catalogue_row_deleted: "원본 콘텐츠가 삭제됨",
  educational_approval_missing: "교육 검수 승인 없음",
  self_approval_only: "작성자 본인 승인만 있음",
  blind_solve_missing: "블라인드 풀이 없음",
  blind_solve_disagreement_unresolved: "블라인드 풀이 불일치 미해결",
};

/** `IssueStatus`: how far a reported problem has been handled. */
const ISSUE_STATUS_LABEL: Record<string, string> = {
  open: "접수",
  triaged: "분류됨",
  confirmed: "확인됨",
  dismissed: "기각",
  resolved: "해결됨",
};

const CHECKLIST: [string, string][] = [
  ["natural_korean", "자연스러운 한국어"],
  ["grammar_accurate", "문법 정확성"],
  ["level_fit", "수준 적합성"],
  ["coherent", "맥락 일관성"],
  ["answerable", "풀이 가능성"],
  ["distractors_plausible", "오답 선택지 타당성"],
  ["translation_accurate", "번역 정확성"],
  ["not_ambiguous", "모호하지 않음"],
];

export function ContentQualityPage() {
  const f = useUrlFilters();
  const tab = (f.value("tab", "coverage") as Tab) || "coverage";
  return (
    <div>
      <PageHero
        icon={ListChecks}
        eyebrow="학습 인사이트"
        title="콘텐츠 품질"
        description="학습에 쓸 콘텐츠가 레벨마다 충분한지, 회원이 실제로 풀어 본 결과 이상한 문항은 없는지, 검수를 기다리는 콘텐츠는 무엇인지 확인해요."
      />
      <div className="hgins-tabs" role="tablist" aria-label="콘텐츠 품질 보기">
        {(
          [
            ["coverage", "콘텐츠 재고"],
            ["diagnostics", "문항별 학습 결과"],
            ["queue", "검수할 콘텐츠"],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            role="tab"
            aria-selected={tab === key}
            className={`hgins-tab${tab === key ? " is-active" : ""}`}
            onClick={() => f.patch({ tab: key, page: null })}
          >
            {label}
          </button>
        ))}
      </div>
      {tab === "coverage" && <CoverageTab />}
      {tab === "diagnostics" && <DiagnosticsTab />}
      {tab === "queue" && <QueueTab />}
    </div>
  );
}

/* ---------- Coverage ---------- */

function CoverageTab() {
  const q = useQuery({ queryKey: ["admin", "learning", "coverage"], queryFn: () => learningApi.coverage({}) });
  if (q.isLoading) return <LoadingState />;
  if (q.isError || !q.data)
    return <ErrorState message="커버리지를 불러오지 못했습니다." onRetry={() => void q.refetch()} />;
  const c = q.data;
  const weakest = c.skills.slice(0, 15);
  const shortBands = c.bands.filter((b) => b.status === "short");
  const eligible = c.bands.reduce((sum, b) => sum + b.eligible, 0);
  const approved = c.bands.reduce((sum, b) => sum + b.approved, 0);
  return (
    <>
      <div className="hgins-facts hgadm-mb-16">
        <div className={`hgins-fact ${shortBands.length ? "hgins-fact--bad" : "hgins-fact--good"}`}>
          <div className="hgins-fact__label">콘텐츠가 부족한 레벨</div>
          <div className="hgins-fact__value">{shortBands.length ? `${shortBands.length}개` : "없음"}</div>
          <div className="hgins-fact__hint">
            {shortBands.length
              ? shortBands.map((b) => `${TRACK_LABEL[b.track] ?? b.track} ${b.band}`).join(", ")
              : "모든 레벨이 4주 분량 이상이에요"}
          </div>
        </div>
        <div className="hgins-fact">
          <div className="hgins-fact__label">학습에 쓸 수 있는 콘텐츠</div>
          <div className="hgins-fact__value">{eligible.toLocaleString()}개</div>
          <div className="hgins-fact__hint">그중 검수 승인 {approved.toLocaleString()}개</div>
        </div>
        <div className={`hgins-fact${c.eligible_without_skill_link ? " hgins-fact--bad" : ""}`}>
          <div className="hgins-fact__label">학습 기술이 연결 안 된 콘텐츠</div>
          <div className="hgins-fact__value">{c.eligible_without_skill_link.toLocaleString()}개</div>
          <div className="hgins-fact__hint">연결되기 전까지 학습에 나오지 않아요</div>
        </div>
      </div>
      <Panel
        title="레벨별 콘텐츠 재고"
        description={
          <>
            필요량은 한 회원이 {c.assumptions.variation_weeks}주 동안 새 문항을 겹치지 않게 공부하는 데 드는 양이에요
            (학습 1회 새 문항 {c.assumptions.new_items_per_session}개 × 주 {c.assumptions.sessions_per_week}회 ×{" "}
            {c.assumptions.variation_weeks}주 × 맞춤 여유 {c.assumptions.customization_headroom} ={" "}
            {c.assumptions.required_new_items}개). 복습은 새 문항이 아니라서 빼고 계산해요.
          </>
        }
      >
        <DataTable
          rows={c.bands}
          rowKey={(b) => `${b.track}-${b.band}`}
          columns={[
            { key: "track", header: "과정", render: (b) => TRACK_LABEL[b.track] ?? b.track },
            { key: "band", header: "레벨", numeric: true, render: (b) => b.band },
            { key: "eligible", header: "학습에 쓸 수 있음", numeric: true, render: (b) => b.eligible.toLocaleString() },
            { key: "approved", header: "검수 승인", numeric: true, render: (b) => b.approved.toLocaleString() },
            {
              key: "legacy",
              header: "기존(미검수)",
              numeric: true,
              render: (b) => b.legacy_unreviewed.toLocaleString(),
            },
            { key: "auto", header: "자동 게시", numeric: true, render: (b) => b.auto_published.toLocaleString() },
            { key: "required", header: "필요량", numeric: true, render: (b) => b.required_new_items.toLocaleString() },
            {
              key: "shortage",
              header: "모자란 양",
              numeric: true,
              render: (b) =>
                b.shortage ? <strong className="hgadm-text-danger">{b.shortage.toLocaleString()}</strong> : "—",
            },
            {
              key: "status",
              header: "상태",
              render: (b) => (
                <Badge tone={b.status === "short" ? "danger" : "success"}>
                  {b.status === "short" ? "부족" : "충분"}
                </Badge>
              ),
            },
          ]}
        />
      </Panel>
      <div className="hgins-grid">
        <Panel
          title="문항이 적은 학습 기술"
          description="공개된 문항이 가장 적은 기술부터 보여 줘요. 새 콘텐츠를 만들 때 우선순위로 쓰세요."
        >
          <DataTable
            rows={weakest}
            rowKey={(s) => s.skill_id}
            empty="아직 데이터 없음"
            columns={[
              { key: "name", header: "학습 기술", render: (s) => s.name_ko },
              { key: "n", header: "공개된 문항", numeric: true, render: (s) => s.published_versions },
            ]}
          />
        </Panel>
        <Panel title="검수 상태별 콘텐츠" description="콘텐츠 버전이 어떤 단계에 몇 개 있는지예요.">
          <Dl
            items={c.lifecycle.map(
              (l) =>
                [
                  `${LIFECYCLE_LABEL[l.lifecycle] ?? l.lifecycle} · ${REVIEW_STATUS_LABEL[l.review_status] ?? l.review_status}`,
                  `${l.count.toLocaleString()}개`,
                ] as [string, string],
            )}
          />
        </Panel>
      </div>
    </>
  );
}

/* ---------- Diagnostics ---------- */

function DiagnosticsTab() {
  const f = useUrlFilters();
  // Only values `GET .../content` accepts: anything else in the URL reads as the
  // default instead of a 422 that leaves the tab on an error.
  const track = f.oneOf("track", ["conversation", "topik"]);
  const minExposures = Math.min(Math.max(1, Math.floor(f.number("min_exposures", 1))), 10_000);
  const sort = f.oneOf("sort", ["exposures", "band"], "exposures");
  const page = f.number("page", 1);
  const q = useQuery({
    queryKey: ["admin", "learning", "content", { track, minExposures, sort, page }],
    queryFn: () =>
      learningApi.content({ track: track || undefined, min_exposures: minExposures, sort, page, page_size: 25 }),
  });
  const columns: Column<ContentDiagnosticRow>[] = [
    {
      key: "item",
      header: "문항",
      render: (r) => (
        <div className="hgadm-cell-text hgadm-cell-text--narrow">
          <div className="hgadm-cell-main hgadm-ellipsis">{r.preview || "(내용 없음)"}</div>
          <div className="hgadm-cell-sub">
            v{r.version_no} · {TRACK_LABEL[r.track] ?? r.track} {r.band} · {taskTypeLabel(r.task_type)} ·{" "}
            {REVIEW_STATUS_LABEL[r.review_status] ?? r.review_status}
          </div>
        </div>
      ),
    },
    { key: "exp", header: "출제 횟수", numeric: true, render: (r) => r.exposures.toLocaleString() },
    { key: "acc", header: "스스로 맞힌 비율", render: (r) => <RatioView ratio={r.independent_accuracy} /> },
    { key: "assist", header: "도움 받은 첫 시도", numeric: true, render: (r) => r.assisted_first_attempts },
    {
      key: "diff",
      header: "난이도 (예상 / 실제)",
      render: (r) => `${pct(r.editorial_difficulty, 0)} / ${pct(r.observed_difficulty, 0)}`,
    },
    {
      key: "choices",
      header: "고른 답 (✓ 정답)",
      render: (r) =>
        Object.keys(r.choice_distribution).length === 0 ? (
          <span className="hgadm-cell-sub">—</span>
        ) : (
          <span className="hgadm-cell-mono">
            {Object.entries(r.choice_distribution)
              .sort(([a], [b]) => a.localeCompare(b))
              .map(([k, n]) => `${k === r.correct_choice ? `${k}✓` : k}:${n}`)
              .join(" ")}
          </span>
        ),
    },
    {
      key: "issues",
      header: "신고",
      render: (r) =>
        Object.keys(r.issues).length === 0
          ? "—"
          : Object.entries(r.issues)
              .map(([s, n]) => `${codeLabel(ISSUE_STATUS_LABEL, s)} ${n}`)
              .join(", "),
    },
  ];
  return (
    <Panel
      title="문항별 학습 결과"
      description="회원이 실제로 풀어 본 결과예요. 예상보다 훨씬 어렵거나, 한 오답에 답이 몰리는 문항은 내용을 다시 확인해 보세요. 예상 난이도는 작성자가 정한 값, 실제 난이도는 스스로 틀린 비율이에요."
    >
      <div className="hgadm-toolbar">
        <Select value={track} aria-label="트랙" onChange={(e) => f.patch({ track: e.target.value, page: null })}>
          <option value="">전체 과정</option>
          <option value="conversation">회화</option>
          <option value="topik">TOPIK</option>
        </Select>
        <Select
          value={String(minExposures)}
          aria-label="최소 노출"
          onChange={(e) => f.patch({ min_exposures: e.target.value, page: null })}
        >
          <option value="1">1번 이상 출제된 문항</option>
          <option value="10">10번 이상 출제된 문항</option>
          <option value="30">30번 이상 출제된 문항</option>
        </Select>
        <Select value={sort} aria-label="정렬" onChange={(e) => f.patch({ sort: e.target.value, page: null })}>
          <option value="exposures">많이 출제된 순</option>
          <option value="band">레벨 순</option>
        </Select>
      </div>
      {q.isLoading ? (
        <LoadingState />
      ) : q.isError || !q.data ? (
        <ErrorState message="문항별 결과를 불러오지 못했습니다." onRetry={() => void q.refetch()} />
      ) : (
        <>
          <div className="hgadm-cell-sub hgadm-mb-8">
            처리 안 된 신고 {q.data.open_issues.toLocaleString()}건
            {Object.keys(q.data.review_backlog).length > 0 &&
              ` · ${Object.entries(q.data.review_backlog)
                .map(([k, n]) => `${REVIEW_STATUS_LABEL[k] ?? k} ${n.toLocaleString()}`)
                .join(", ")}`}
          </div>
          <DataTable
            rows={q.data.items}
            rowKey={(r) => r.version_id}
            columns={columns}
            empty="아직 회원이 푼 문항이 없어요"
          />
          <Pagination
            page={page}
            pageSize={25}
            total={q.data.total}
            onPageChange={(p) => f.patch({ page: String(p) })}
          />
        </>
      )}
    </Panel>
  );
}

/* ---------- Review queue ---------- */

function QueueTab() {
  const f = useUrlFilters();
  const { can } = useAdminAuth();
  const lifecycle = f.value("lifecycle", "in_review");
  const reviewStatus = f.value("review_status");
  const track = f.oneOf("track", ["conversation", "topik"]);
  const page = f.number("page", 1);
  const [detailId, setDetailId] = useState<string | null>(null);
  const [blindId, setBlindId] = useState<string | null>(null);
  const q = useQuery({
    queryKey: ["admin", "learning", "versions", { lifecycle, reviewStatus, track, page }],
    queryFn: () =>
      learningApi.versions({
        lifecycle: lifecycle === "all" ? undefined : lifecycle,
        review_status: reviewStatus || undefined,
        track: track || undefined,
        page,
        page_size: 25,
      }),
  });
  // What is waiting for a person: versions in review, and drafts the automated
  // checks held back (or every new draft, when auto-publishing is off).
  // Neither reaches a learner until it is published.
  const inReview = useQuery({
    queryKey: ["admin", "learning", "versions", "waiting", "in_review"],
    queryFn: () => learningApi.versions({ lifecycle: "in_review", page_size: 1 }),
  });
  const heldDrafts = useQuery({
    queryKey: ["admin", "learning", "versions", "waiting", "draft"],
    queryFn: () => learningApi.versions({ lifecycle: "draft", review_status: "pending", page_size: 1 }),
  });
  const columns: Column<ContentVersionSummary>[] = [
    {
      key: "preview",
      header: "내용",
      render: (v) => (
        <div className="hgadm-cell-text">
          <div className="hgadm-cell-main hgadm-ellipsis">{v.preview}</div>
          <div className="hgadm-cell-sub">v{v.version_no}</div>
        </div>
      ),
    },
    { key: "track", header: "과정·레벨", render: (v) => `${TRACK_LABEL[v.track] ?? v.track} ${v.band}` },
    {
      key: "life",
      header: "단계",
      render: (v) => (
        <Badge tone={LIFECYCLE_TONE[v.lifecycle] ?? "neutral"}>{LIFECYCLE_LABEL[v.lifecycle] ?? v.lifecycle}</Badge>
      ),
    },
    { key: "review", header: "검수", render: (v) => REVIEW_STATUS_LABEL[v.review_status] ?? v.review_status },
    {
      key: "valid",
      header: "자동 검사",
      render: (v) =>
        v.validation_passed === null ? (
          "—"
        ) : (
          <Badge tone={v.validation_passed ? "success" : "danger"}>{v.validation_passed ? "통과" : "실패"}</Badge>
        ),
    },
    { key: "created", header: "생성", render: (v) => <Timestamp at={v.created_at} /> },
    {
      key: "blind",
      header: "",
      render: (v) =>
        can("content:review") && v.is_scored_objective ? (
          <Button
            size="sm"
            variant="ghost"
            onClick={(e) => {
              e.stopPropagation();
              setBlindId(v.version_id);
            }}
          >
            블라인드 풀이
          </Button>
        ) : null,
    },
  ];
  return (
    <Panel
      title="검수할 콘텐츠"
      description="공개 전에 사람이 확인해야 하는 콘텐츠예요. 행을 누르면 내용·정답·검수 기록을 보고 승인하거나 게시할 수 있어요."
    >
      <div className="hgadm-toolbar hgadm-mb-8" aria-label="검수 대기">
        <Button
          size="sm"
          variant="ghost"
          onClick={() => f.patch({ lifecycle: "in_review", review_status: null, page: null })}
        >
          검수 중 {inReview.data ? `${inReview.data.total.toLocaleString()}건` : "…"}
        </Button>
        <Button
          size="sm"
          variant="ghost"
          onClick={() => f.patch({ lifecycle: "draft", review_status: "pending", page: null })}
        >
          검수 요청 전 초안 {heldDrafts.data ? `${heldDrafts.data.total.toLocaleString()}건` : "…"}
        </Button>
        <span className="hgadm-cell-sub">게시되기 전에는 학습자에게 보이지 않아요.</span>
      </div>
      <Notice tone="info" title="채점형 문항은 정답을 보기 전에 먼저 풀어 보세요">
        상세를 열면 정답이 보여요. &quot;블라인드 풀이&quot;로 먼저 풀어 정답 키가 맞는지 확인하면 게시 조건이 채워져요.
      </Notice>
      <div className="hgadm-toolbar">
        <Select
          value={lifecycle}
          aria-label="상태"
          onChange={(e) => f.patch({ lifecycle: e.target.value, page: null })}
        >
          <option value="in_review">검수 중</option>
          <option value="draft">초안</option>
          <option value="published">게시됨</option>
          <option value="retired">회수됨</option>
          <option value="all">전체</option>
        </Select>
        <Select
          value={reviewStatus}
          aria-label="검수 상태"
          onChange={(e) => f.patch({ review_status: e.target.value, page: null })}
        >
          <option value="">검수 상태 전체</option>
          <option value="legacy_unreviewed">기존 콘텐츠(미검수)</option>
          <option value="auto_published">자동 게시(미검수)</option>
          <option value="pending">검수 대기</option>
          <option value="approved">승인됨</option>
          <option value="changes_requested">수정 요청</option>
          <option value="rejected">반려됨</option>
        </Select>
        <Select value={track} aria-label="트랙" onChange={(e) => f.patch({ track: e.target.value, page: null })}>
          <option value="">전체 과정</option>
          <option value="conversation">회화</option>
          <option value="topik">TOPIK</option>
        </Select>
      </div>
      {q.isLoading ? (
        <LoadingState />
      ) : q.isError || !q.data ? (
        <ErrorState message="검수할 콘텐츠를 불러오지 못했습니다." onRetry={() => void q.refetch()} />
      ) : (
        <>
          <DataTable
            rows={q.data.items}
            rowKey={(v) => v.version_id}
            columns={columns}
            onRowClick={(v) => setDetailId(v.version_id)}
            empty="이 조건에 해당하는 콘텐츠가 없어요"
          />
          <Pagination
            page={page}
            pageSize={25}
            total={q.data.total}
            onPageChange={(p) => f.patch({ page: String(p) })}
          />
        </>
      )}
      {detailId && <VersionModal versionId={detailId} onClose={() => setDetailId(null)} />}
      {blindId && <BlindSolveModal versionId={blindId} onClose={() => setBlindId(null)} />}
    </Panel>
  );
}

function renderPayload(p: Record<string, unknown>) {
  const choices = (p.choices as string[] | undefined) ?? [];
  const keys = (p.choice_keys as string[] | undefined) ?? choices.map((_, i) => String(i + 1));
  return (
    <div>
      {typeof p.prompt === "string" && <div className="hgadm-fw-600">{p.prompt}</div>}
      {typeof p.display_text === "string" && <div className="hgadm-fw-600">{p.display_text}</div>}
      {typeof p.translation === "string" && <div className="hgadm-cell-sub">{p.translation}</div>}
      {typeof p.content_html === "string" && (
        <div className="hgadm-cell-sub">{p.content_html.replace(/<[^>]+>/g, " ")}</div>
      )}
      {choices.length > 0 && (
        <ol className="hgadm-bullets hgadm-mt-8">
          {choices.map((c, i) => (
            <li key={i}>
              <span className="hgadm-cell-mono">{keys[i]}</span> {c}
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

function BlindSolveModal({ versionId, onClose }: { versionId: string; onClose: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const toastError = useToastError();
  const [answer, setAnswer] = useState("");
  const view = useQuery({
    queryKey: ["admin", "learning", "blind", versionId],
    queryFn: () => learningApi.blindView(versionId),
  });
  const solve = useMutation({
    mutationFn: () => learningApi.blindSolve(versionId, { answer }),
    onSuccess: (r) => {
      toast.success(r.agrees_with_key ? "정답 키와 일치합니다." : "정답 키와 달라 검토 이슈가 열렸습니다.");
      // A disagreeing solve opens an issue, which changes the open-issue count
      // and the version's publication check.
      void qc.invalidateQueries({ queryKey: ["admin", "learning"] });
      onClose();
    },
    onError: toastError,
  });
  return (
    <Modal
      open
      title="블라인드 풀이"
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            취소
          </Button>
          <Button
            variant="primary"
            disabled={!answer.trim() || overLimit(answer, LIMIT.answer)}
            loading={solve.isPending}
            onClick={() => solve.mutate()}
          >
            제출
          </Button>
        </>
      }
    >
      {view.isLoading ? (
        <LoadingState />
      ) : view.isError || !view.data ? (
        <ErrorState message="문항을 불러오지 못했습니다." />
      ) : (
        <>
          <div className="hgadm-cell-sub hgadm-mb-8">정답과 해설은 표시되지 않습니다. 스스로 푼 답을 입력하세요.</div>
          {renderPayload(view.data.public_payload)}
          <Field label="내 답" hint={view.data.answer_format_hint}>
            <Input value={answer} limit={LIMIT.answer} onChange={(e) => setAnswer(e.target.value)} aria-label="내 답" />
          </Field>
        </>
      )}
    </Modal>
  );
}

type ReviewDecision = "approved" | "changes_requested" | "rejected";

/** What each review decision does to the version, said before it is recorded. */
const DECISION_CONFIRM: Record<ReviewDecision, { title: string; consequence: string; noteLabel: string }> = {
  approved: {
    title: "검수 승인",
    consequence: "승인을 기록할까요? 게시 조건을 채우면 게시할 수 있어요.",
    noteLabel: "검수 메모",
  },
  changes_requested: {
    title: "수정 요청",
    consequence: "수정을 요청할까요? 버전이 초안으로 돌아가고, 고친 뒤 다시 검수를 요청해야 해요.",
    noteLabel: "수정할 내용",
  },
  rejected: {
    title: "버전 반려",
    consequence: "반려할까요? 이 버전은 닫히고, 다시 검수하거나 게시할 수 없어요.",
    noteLabel: "반려 사유",
  },
};

/** Whether learners see this item, and which version of it. */
function learnerExposure(v: ContentVersionDetail): string {
  if (v.item_published_version_no === null) return "게시된 버전이 없어 학습자에게 보이지 않아요";
  if (v.item_published_version_no === v.version_no) return "이 버전이 학습자에게 보여요";
  return `학습자에게는 v${v.item_published_version_no}이 보여요`;
}

/** The version as the confirmations name it: its text (shortened) and number. */
function versionName(v: ContentVersionDetail): string {
  const text = v.preview?.trim() || "(내용 없음)";
  return `“${text.length > 40 ? `${text.slice(0, 40)}…` : text}” v${v.version_no}`;
}

function VersionModal({ versionId, onClose }: { versionId: string; onClose: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const toastError = useToastError();
  const { can } = useAdminAuth();
  const [checklist, setChecklist] = useState<Record<string, boolean>>({});
  const [note, setNote] = useState("");
  const noteOver = overLimit(note, LIMIT.note);
  const [retireOpen, setRetireOpen] = useState(false);
  const [retireReason, setRetireReason] = useState("");
  const [severity, setSeverity] = useState<"normal" | "critical">("normal");
  // Publishing and a review decision change the version for good (a
  // rejection closes it), so each waits for a confirmation that names it.
  const [publishOpen, setPublishOpen] = useState(false);
  const [publishReason, setPublishReason] = useState("");
  const [decision, setDecision] = useState<ReviewDecision | null>(null);
  const q = useQuery({
    queryKey: ["admin", "learning", "version", versionId],
    queryFn: () => learningApi.version(versionId),
  });

  function done(message: string) {
    toast.success(message);
    void qc.invalidateQueries({ queryKey: ["admin", "learning"] });
  }
  // Every action carries the revision on screen. A 409 means the version is
  // no longer what the reviewer is looking at (another reviewer acted, a newer
  // version was opened or published): close the dialog, reload, and say why.
  const revision = () => q.data?.revision ?? 1;
  function failed(error: unknown) {
    if (error instanceof ApiError && error.status === 409) {
      setPublishOpen(false);
      setDecision(null);
      setRetireOpen(false);
      void qc.invalidateQueries({ queryKey: ["admin", "learning"] });
    }
    toastError(error);
  }
  const submit = useMutation({
    mutationFn: () => learningApi.submitVersion(versionId, revision()),
    onSuccess: () => done("검수를 요청했습니다."),
    onError: failed,
  });
  const review = useMutation({
    mutationFn: (decision: ReviewDecision) =>
      learningApi.reviewVersion(versionId, {
        decision,
        checklist,
        note: note || undefined,
        expected_revision: revision(),
      }),
    onSuccess: () => {
      setDecision(null);
      done("검수 결과를 기록했습니다.");
    },
    onError: failed,
  });
  const publish = useMutation({
    mutationFn: () => learningApi.publishVersion(versionId, revision(), publishReason.trim() || undefined),
    onSuccess: () => {
      setPublishOpen(false);
      setPublishReason("");
      done("게시했습니다.");
    },
    onError: failed,
  });
  const retire = useMutation({
    mutationFn: () =>
      learningApi.retireVersion(versionId, { reason: retireReason, severity, expected_revision: revision() }),
    onSuccess: () => {
      setRetireOpen(false);
      done("회수했습니다.");
    },
    onError: failed,
  });

  const v: ContentVersionDetail | undefined = q.data;
  return (
    <Modal open title="콘텐츠 상세" size="xl" onClose={onClose}>
      {q.isLoading ? (
        <LoadingState />
      ) : q.isError || !v ? (
        <ErrorState message="버전을 불러오지 못했습니다." onRetry={() => void q.refetch()} />
      ) : (
        <div>
          <Dl
            items={[
              ["내용", v.preview || "(내용 없음)"],
              ["버전", `v${v.version_no}`],
              [
                "상태",
                `${LIFECYCLE_LABEL[v.lifecycle] ?? v.lifecycle} · ${REVIEW_STATUS_LABEL[v.review_status] ?? v.review_status}`,
              ],
              ["학습자 노출", learnerExposure(v)],
              ["트랙·수준·유형", `${TRACK_LABEL[v.track] ?? v.track} ${v.band} · ${taskTypeLabel(v.task_type)}`],
              [
                "작성 방식·출처",
                `${codeLabel(AUTHORING_METHOD_LABEL, v.authoring_method)} · ${codeLabel(SOURCE_USE_LABEL, v.source_use)}`,
              ],
              ["편집 난이도", `${pct(v.difficulty_estimate, 0)} (${v.difficulty_method})`],
              [
                "회수 사유",
                v.retirement_reason
                  ? `${v.retirement_reason} (${codeLabel(SEVERITY_LABEL, v.retirement_severity)})`
                  : "—",
              ],
            ]}
          />
          {v.latest_version_no > v.version_no && (
            <Notice tone="warn" title={`더 새로운 버전 v${v.latest_version_no}이 있어요`}>
              이 항목의 최신 내용은 v{v.latest_version_no}에 있어요. 이전 버전은 게시할 수 없으니 최신 버전을 검수해
              주세요.
            </Notice>
          )}
          <h3>학습자에게 보이는 내용</h3>
          {renderPayload(v.public_payload)}
          <h3>정답</h3>
          <pre className="hgadm-cell-mono hgadm-pre-wrap">{JSON.stringify(v.answer_key, null, 2)}</pre>
          <h3>해설·힌트</h3>
          {v.explanations.length === 0 ? (
            <div className="hgadm-cell-sub">없음</div>
          ) : (
            <ul>
              {v.explanations.map((e, i) => (
                <li key={i}>
                  <Badge tone="neutral">
                    {codeLabel(EXPLANATION_KIND_LABEL, e.kind)}
                    {e.choice_key ? ` ${e.choice_key}` : ""}
                  </Badge>{" "}
                  {e.body}
                </li>
              ))}
            </ul>
          )}
          <h3>연결된 학습 기술</h3>
          <div>
            {v.skills.length === 0
              ? "없음 (연결되기 전까지 학습에 나오지 않아요)"
              : v.skills
                  .map(
                    (s) =>
                      `${s.name_ko ?? "(이름 없는 기술)"} (${s.role === "primary" ? "주" : "보조"}/${DIMENSION_LABEL[s.dimension] ?? s.dimension})`,
                  )
                  .join(", ")}
          </div>
          <h3>자동 검사</h3>
          {v.validation.slice(0, 1).map((r, i) => (
            <div key={i}>
              <Badge tone={r.passed ? "success" : "danger"}>{r.passed ? "통과" : "실패"}</Badge> {r.validator} ·{" "}
              {formatDateTime(r.ran_at)}
              <ul>
                {r.findings.map((fd, j) => (
                  <li key={j}>
                    [{codeLabel(SEVERITY_LABEL, fd.severity)}] {fd.message}
                  </li>
                ))}
              </ul>
            </div>
          ))}
          <h3>검수 기록</h3>
          {v.reviews.length === 0 ? (
            <div className="hgadm-cell-sub">없음</div>
          ) : (
            <ul>
              {v.reviews.map((r) => (
                <li key={r.review_id}>
                  {r.kind === "blind_solve" ? "블라인드 풀이" : "교육 검수"} ·{" "}
                  {codeLabel(REVIEW_DECISION_LABEL, r.decision)}
                  {r.agrees_with_key !== null ? ` · 키 일치: ${r.agrees_with_key ? "예" : "아니요"}` : ""} ·{" "}
                  {formatDateTime(r.reviewed_at)}
                  {r.note ? ` — ${r.note}` : ""}
                </li>
              ))}
            </ul>
          )}
          <h3>변경 이력</h3>
          <ul>
            {v.actions.map((a, i) => (
              <li key={i}>
                {formatDateTime(a.acted_at)} · {codeLabel(CONTENT_ACTION_LABEL, a.action)}:{" "}
                {a.from_state ? codeLabel(LIFECYCLE_LABEL, a.from_state) : "—"} →{" "}
                {codeLabel(LIFECYCLE_LABEL, a.to_state)}
                {a.reason ? ` (${a.reason})` : ""}
              </li>
            ))}
          </ul>
          <h3>게시 조건</h3>
          {v.publication_check.allowed ? (
            <Badge tone="success">게시 가능</Badge>
          ) : (
            <ul aria-label="게시 차단 사유">
              {v.publication_check.blockers.map((b) => (
                <li key={b}>{BLOCKER_LABEL[b] ?? b}</li>
              ))}
            </ul>
          )}

          <div className="hgadm-toolbar hgadm-row--wrap hgadm-mt-16">
            {can("content:write") && v.lifecycle === "draft" && (
              <Button loading={submit.isPending} onClick={() => submit.mutate()}>
                검수 요청
              </Button>
            )}
            {can("content:publish") && v.lifecycle === "in_review" && (
              // The server refuses a blocked publish (409); the reasons are listed above.
              <Button
                variant="primary"
                loading={publish.isPending}
                disabled={!v.publication_check.allowed}
                onClick={() => setPublishOpen(true)}
              >
                게시
              </Button>
            )}
            {can("content:publish") && (v.lifecycle === "published" || v.lifecycle === "superseded") && (
              <Button variant="danger-soft" onClick={() => setRetireOpen(true)}>
                회수
              </Button>
            )}
          </div>

          {can("content:review") && v.lifecycle === "in_review" && (
            <div className="hgadm-card hgadm-mt-12">
              <h3>교육 검수</h3>
              <div className="hgadm-check-grid">
                {CHECKLIST.map(([key, label]) => (
                  <label key={key}>
                    <input
                      type="checkbox"
                      checked={Boolean(checklist[key])}
                      onChange={(e) => setChecklist({ ...checklist, [key]: e.target.checked })}
                    />{" "}
                    {label}
                  </label>
                ))}
              </div>
              <Field label="메모">
                <Textarea value={note} limit={LIMIT.note} onChange={(e) => setNote(e.target.value)} rows={3} />
              </Field>
              <div className="hgadm-toolbar">
                <Button
                  variant="primary"
                  loading={review.isPending}
                  disabled={noteOver}
                  onClick={() => setDecision("approved")}
                >
                  승인
                </Button>
                <Button loading={review.isPending} disabled={noteOver} onClick={() => setDecision("changes_requested")}>
                  수정 요청
                </Button>
                <Button
                  variant="danger-soft"
                  loading={review.isPending}
                  disabled={noteOver}
                  onClick={() => setDecision("rejected")}
                >
                  반려
                </Button>
              </div>
            </div>
          )}

          <ConfirmDialog
            open={publishOpen}
            title="버전 게시"
            confirmLabel="게시"
            loading={publish.isPending}
            confirmDisabled={overLimit(publishReason, LIMIT.publishReason, { trimmed: true })}
            onCancel={() => {
              setPublishOpen(false);
              setPublishReason("");
            }}
            onConfirm={() => {
              if (!publish.isPending) publish.mutate();
            }}
            message={
              <div>
                <p>
                  <strong>{versionName(v)}</strong>을(를) 게시할까요? 학습자에게 바로 나오고, 지금 게시된 이전 버전은
                  대체돼요. 내리려면 회수해야 해요.
                </p>
                <Field label="게시 사유" hint="선택 · 변경 이력에 남아요.">
                  <Input
                    value={publishReason}
                    limit={LIMIT.publishReason}
                    limitTrimmed
                    onChange={(e) => setPublishReason(e.target.value)}
                    aria-label="게시 사유"
                  />
                </Field>
              </div>
            }
          />

          <ConfirmDialog
            open={decision !== null}
            title={decision ? DECISION_CONFIRM[decision].title : ""}
            danger={decision === "rejected"}
            confirmLabel={decision ? REVIEW_DECISION_LABEL[decision] : "확인"}
            loading={review.isPending}
            confirmDisabled={noteOver}
            onCancel={() => setDecision(null)}
            onConfirm={() => {
              if (decision && !review.isPending) review.mutate(decision);
            }}
            message={
              decision && (
                <div>
                  <p>
                    <strong>{versionName(v)}</strong>: {DECISION_CONFIRM[decision].consequence}
                  </p>
                  <Field label={DECISION_CONFIRM[decision].noteLabel} hint="선택 · 검수 기록에 남아요.">
                    <Textarea
                      value={note}
                      rows={3}
                      limit={LIMIT.note}
                      onChange={(e) => setNote(e.target.value)}
                      aria-label={DECISION_CONFIRM[decision].noteLabel}
                    />
                  </Field>
                </div>
              )
            }
          />

          <ConfirmDialog
            open={retireOpen}
            title="버전 회수"
            danger
            confirmLabel="회수"
            loading={retire.isPending}
            confirmDisabled={overLimit(retireReason, LIMIT.retireReason)}
            onCancel={() => setRetireOpen(false)}
            onConfirm={() => {
              // Code points, as the API counts: `.length` would pass two emoji.
              if (Array.from(retireReason.trim()).length < 3) {
                toast.error("회수 사유를 3자 이상 입력하세요.");
                return;
              }
              retire.mutate();
            }}
            message={
              <div>
                <Field label="사유" required>
                  <Input
                    value={retireReason}
                    limit={LIMIT.retireReason}
                    onChange={(e) => setRetireReason(e.target.value)}
                    aria-label="회수 사유"
                  />
                </Field>
                <Field
                  label="심각도"
                  hint="심각(critical): 진행 중 세션에서 건너뛰고, 이 버전의 학습 증거를 제외합니다."
                >
                  <Select
                    value={severity}
                    aria-label="심각도"
                    onChange={(e) => setSeverity(e.target.value as "normal" | "critical")}
                  >
                    <option value="normal">일반</option>
                    <option value="critical">심각 (정답 오류 등)</option>
                  </Select>
                </Field>
              </div>
            }
          />
        </div>
      )}
    </Modal>
  );
}
