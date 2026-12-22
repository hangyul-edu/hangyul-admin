import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { adminApi, type BroadcastJob, type BroadcastJobDetail, type BroadcastKind, type BroadcastStatus } from "../api";
import { errorMessage } from "../../lib/http";
import { randomUuid } from "../../lib/uuid";
import { useToast } from "../../hooks/toast";
import {
  Badge,
  type BadgeTone,
  Button,
  Card,
  ConfirmDialog,
  DataTable,
  Dl,
  Field,
  Input,
  Stat,
  Textarea,
  Timestamp,
} from "../components/kit";
import { useUnsavedChangesGuard } from "../hooks/useUnsavedChangesGuard";
import { anyOverLimit } from "../lib/textLimit";

/** The API's limits, in code points (BroadcastJobCreate). */
const LIMIT = { title: 200, body: 1000, deepLink: 500, imageUrl: 500, dedupKey: 120 } as const;

/** How often a job still in progress is re-read. */
const POLL_MS = 2000;
const HISTORY_KEY = ["admin", "notifications", "broadcasts"] as const;

const KINDS: { key: BroadcastKind; title: string; desc: string; confirm: string }[] = [
  {
    key: "marketing_push",
    title: "마케팅 푸시",
    desc: "마케팅 수신에 동의하고 푸시가 켜진 모든 기기에 푸시 알림을 보냅니다(방해 금지 시간대인 사용자는 건너뛰고 나중에 보내지 않습니다). 알림함에는 남지 않습니다.",
    confirm: "마케팅 수신 동의자 전체에게 푸시가 발송됩니다. 진행할까요?",
  },
  {
    key: "marketing_notice",
    title: "마케팅 알림 (인앱)",
    desc: "마케팅 수신 동의자의 앱 알림함에 알림을 넣고, 푸시도 함께 보냅니다(푸시를 끈 사용자와 방해 금지 시간대는 제외).",
    confirm: "마케팅 수신 동의자 전체의 알림함에 기록되고 푸시가 발송됩니다. 진행할까요?",
  },
  {
    key: "announcement",
    title: "서비스 공지 (인앱)",
    desc: "모든 사용자의 알림함에 공지를 넣습니다. 푸시는 서비스 알림을 켠 사용자에게만 발송됩니다(방해 금지 시간대 제외).",
    confirm: "전체 사용자의 알림함에 기록되고, 서비스 알림을 켠 사용자에게 푸시가 발송됩니다. 진행할까요?",
  },
];

const KIND_LABEL: Record<BroadcastKind, string> = Object.fromEntries(KINDS.map((k) => [k.key, k.title])) as Record<
  BroadcastKind,
  string
>;

const STATUS: Record<BroadcastStatus, { label: string; tone: BadgeTone }> = {
  queued: { label: "대기 중", tone: "neutral" },
  running: { label: "발송 중", tone: "info" },
  retrying: { label: "재시도 대기", tone: "warning" },
  completed: { label: "완료", tone: "success" },
  failed: { label: "실패", tone: "danger" },
  cancelled: { label: "취소됨", tone: "neutral" },
};

const ACTIVE: ReadonlySet<BroadcastStatus> = new Set(["queued", "running", "retrying"]);

/** Why a recipient got no push, or what went wrong — the server's reason codes. */
const OUTCOME_DETAIL: Record<string, string> = {
  quiet_hours: "방해 금지 시간대",
  push_off: "푸시 꺼짐",
  marketing_off: "마케팅 수신 거부",
  service_notifications_off: "서비스 알림 꺼짐",
  no_device: "등록된 기기 없음",
  already_delivered: "같은 캠페인 키로 이미 받음",
  no_longer_eligible: "발송 대상에서 빠짐(동의 철회·탈퇴)",
  interrupted: "발송 중 서버 중단(전달 여부 확인 불가)",
  push_disabled: "푸시 미설정",
};

const OUTCOME_STATUS: Record<string, string> = {
  pending: "발송 중",
  sent: "발송 성공",
  skipped: "건너뜀",
  failed: "실패",
  unknown: "확인 불가",
};

function isActive(job: BroadcastJob): boolean {
  return ACTIVE.has(job.status);
}

function canRetry(job: BroadcastJob): boolean {
  return job.status === "failed" || (job.status === "completed" && job.failed_count > 0);
}

function StatusBadge({ status }: { status: BroadcastStatus }) {
  const meta = STATUS[status];
  return (
    <Badge tone={meta.tone} dot={ACTIVE.has(status)}>
      {meta.label}
    </Badge>
  );
}

export function NotificationsPage() {
  const toast = useToast();
  const queryClient = useQueryClient();
  const [kind, setKind] = useState<BroadcastKind>("marketing_push");
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [deepLink, setDeepLink] = useState("");
  const [imageUrl, setImageUrl] = useState("");
  const [dedupKey, setDedupKey] = useState("");
  // One key per draft. A confirm clicked twice, or sent again after the
  // network dropped the answer, reuses it and the server returns the job it
  // already queued instead of queuing a second one. Any edit makes a new
  // draft, and so a new key.
  const [draftKey, setDraftKey] = useState(() => randomUuid());
  /** An edit (or a cleared form) starts a new draft. */
  function edited<T>(set: (value: T) => void): (value: T) => void {
    return (value) => {
      set(value);
      setDraftKey(randomUuid());
    };
  }
  const [confirming, setConfirming] = useState(false);
  const [selectedJobId, setSelectedJobId] = useState<string | null>(null);

  const meta = KINDS.find((k) => k.key === kind)!;
  // Only the fields this kind sends count: the image is push-only and the
  // campaign key is in-app only.
  const tooLong = anyOverLimit([
    [title, LIMIT.title],
    [body, LIMIT.body],
    [deepLink, LIMIT.deepLink],
    [kind === "marketing_push" ? imageUrl : "", LIMIT.imageUrl],
    [kind !== "marketing_push" ? dedupKey : "", LIMIT.dedupKey],
  ]);
  // A draft that was typed but not sent is lost on the way out: ask first.
  // Queuing it clears every field, which releases the guard.
  const guard = useUnsavedChangesGuard([title, body, deepLink, imageUrl, dedupKey].some((v) => v.trim() !== ""));

  const history = useQuery({
    queryKey: HISTORY_KEY,
    queryFn: () => adminApi.listBroadcasts({ limit: 20 }),
    refetchInterval: (q) => (q.state.data?.items.some(isActive) ? POLL_MS : false),
  });

  const selected = useQuery({
    queryKey: [...HISTORY_KEY, selectedJobId],
    queryFn: () => adminApi.getBroadcast(selectedJobId!),
    enabled: selectedJobId !== null,
    refetchInterval: (q) => (q.state.data && isActive(q.state.data) ? POLL_MS : false),
  });

  function showJob(job: BroadcastJob) {
    setSelectedJobId(job.job_id);
    queryClient.setQueryData<BroadcastJobDetail>([...HISTORY_KEY, job.job_id], (current) => ({
      outcomes: current?.outcomes ?? [],
      ...job,
    }));
    void queryClient.invalidateQueries({ queryKey: HISTORY_KEY });
  }

  // The draft is a mutation variable, so what is queued is exactly what the
  // dialog showed, whatever is typed while the request is out.
  const create = useMutation({
    mutationFn: (draft: Parameters<typeof adminApi.createBroadcast>[0]) => adminApi.createBroadcast(draft),
    onSuccess: (job) => {
      setConfirming(false);
      setDraftKey(randomUuid());
      setTitle("");
      setBody("");
      setDeepLink("");
      setImageUrl("");
      setDedupKey("");
      showJob(job);
      toast.success("발송을 시작했어요. 진행 상황은 아래에서 확인할 수 있어요.");
    },
    onError: (e) => {
      // The key stays: sending again returns the job if this one was queued.
      setConfirming(false);
      toast.error(errorMessage(e));
    },
  });

  const cancel = useMutation({
    mutationFn: (jobId: string) => adminApi.cancelBroadcast(jobId),
    onSuccess: (job) => {
      showJob(job);
      toast.success("발송을 취소했어요. 이미 시작된 묶음까지만 발송됩니다.");
    },
    onError: (e) => toast.error(errorMessage(e)),
  });

  const retry = useMutation({
    mutationFn: (jobId: string) => adminApi.retryBroadcast(jobId),
    onSuccess: (job) => {
      showJob(job);
      toast.success("다시 발송을 시작했어요.");
    },
    onError: (e) => toast.error(errorMessage(e)),
  });

  function submit() {
    create.mutate({
      kind,
      idempotency_key: draftKey,
      title,
      body: body || undefined,
      deep_link: deepLink || undefined,
      image_url: kind === "marketing_push" ? imageUrl || undefined : undefined,
      dedup_key: kind !== "marketing_push" ? dedupKey.trim() || undefined : undefined,
    });
  }

  const job = selected.data;

  return (
    <div>
      <div className="hgadm-page-head">
        <div>
          <h1>알림 발송</h1>
          <div className="hgadm-page-head__desc">
            대량 발송은 되돌릴 수 없습니다. 발송 전 내용과 대상을 반드시 확인하세요. 발송은 서버에서 차례로 진행되며, 이
            화면을 닫아도 계속됩니다. 모든 발송은 관리자 활동 내역에 기록됩니다.
          </div>
        </div>
      </div>

      <div className="hgadm-tabs">
        {KINDS.map((k) => (
          <button
            key={k.key}
            className={`hgadm-tab ${kind === k.key ? "active" : ""}`}
            onClick={() => edited(setKind)(k.key)}
          >
            {k.title}
          </button>
        ))}
      </div>

      <div className="hgadm-grid-2">
        <div className="hgadm-card">
          <div className="hgadm-card__head">
            <div className="hgadm-card__title">{meta.title}</div>
          </div>
          <div className="hgadm-card__body">
            <p className="hgadm-muted hgadm-text-sm hgadm-mt-0">{meta.desc}</p>
            <Field label="제목" required>
              <Input value={title} limit={LIMIT.title} onChange={(e) => edited(setTitle)(e.target.value)} />
            </Field>
            <Field label="본문">
              <Textarea rows={4} value={body} limit={LIMIT.body} onChange={(e) => edited(setBody)(e.target.value)} />
            </Field>
            <Field label="이동 링크" hint="알림을 눌렀을 때 이동할 앱 내 경로 (예: /subscription)">
              <Input value={deepLink} limit={LIMIT.deepLink} onChange={(e) => edited(setDeepLink)(e.target.value)} />
            </Field>
            {kind === "marketing_push" && (
              <Field label="이미지 URL" hint="푸시 미리보기 이미지 (선택)">
                <Input value={imageUrl} limit={LIMIT.imageUrl} onChange={(e) => edited(setImageUrl)(e.target.value)} />
              </Field>
            )}
            {kind !== "marketing_push" && (
              <Field
                label="캠페인 키 (dedup_key)"
                hint="선택. 같은 캠페인 키로 다시 발송하면 이미 받은 사용자는 건너뜁니다. 비워 두면 이번 발송에만 적용됩니다."
              >
                <Input value={dedupKey} limit={LIMIT.dedupKey} onChange={(e) => edited(setDedupKey)(e.target.value)} />
              </Field>
            )}
            <Button variant="primary" size="lg" disabled={!title.trim() || tooLong} onClick={() => setConfirming(true)}>
              발송하기
            </Button>
          </div>
        </div>

        <div className="hgadm-card">
          <div className="hgadm-card__head">
            <div className="hgadm-card__title">미리보기</div>
          </div>
          <div className="hgadm-card__body">
            <div className="hgadm-push-preview">
              <div className="hgadm-min-w-0">
                <div className="hgadm-push-preview__title">{title || "알림 제목"}</div>
                <div className="hgadm-push-preview__body">{body || "본문 내용이 여기에 표시됩니다."}</div>
                {deepLink && <div className="hgadm-cell-sub hgadm-cell-mono hgadm-mt-4">→ {deepLink}</div>}
              </div>
            </div>
            <p className="hgadm-muted hgadm-text-xs">실제 표시 형태는 기기·OS 설정에 따라 다를 수 있습니다.</p>
          </div>
        </div>
      </div>

      {job && (
        <Card
          className="hgadm-mt-20"
          title={
            <span className="hgadm-row hgadm-row--tight">
              발송 진행 상황 · {KIND_LABEL[job.kind]} <StatusBadge status={job.status} />
            </span>
          }
          aside={
            <div className="hgadm-row hgadm-row--tight">
              {isActive(job) && (
                <Button
                  size="sm"
                  variant="danger-soft"
                  loading={cancel.isPending}
                  onClick={() => cancel.mutate(job.job_id)}
                >
                  발송 취소
                </Button>
              )}
              {canRetry(job) && (
                <Button size="sm" loading={retry.isPending} onClick={() => retry.mutate(job.job_id)}>
                  {job.status === "failed" ? "이어서 발송" : "실패 대상 재발송"}
                </Button>
              )}
            </div>
          }
        >
          <JobProgress job={job} />
        </Card>
      )}

      <Card className="hgadm-mt-20" title="발송 내역" flush>
        <DataTable
          columns={[
            { key: "created", header: "등록", render: (j) => <Timestamp at={j.created_at} /> },
            { key: "kind", header: "종류", render: (j) => KIND_LABEL[j.kind] },
            { key: "title", header: "제목", render: (j) => <span className="hgadm-cell-text">{j.title}</span> },
            { key: "status", header: "상태", render: (j) => <StatusBadge status={j.status} /> },
            {
              key: "progress",
              header: "처리",
              numeric: true,
              render: (j) => `${j.processed_count.toLocaleString()} / ${j.total_recipients.toLocaleString()}`,
            },
            { key: "sent", header: "성공", numeric: true, render: (j) => j.sent_count.toLocaleString() },
            { key: "skipped", header: "건너뜀", numeric: true, render: (j) => j.skipped_count.toLocaleString() },
            { key: "failed", header: "실패", numeric: true, render: (j) => j.failed_count.toLocaleString() },
          ]}
          rows={history.data?.items ?? []}
          rowKey={(j) => j.job_id}
          onRowClick={(j) => setSelectedJobId(j.job_id)}
          empty={history.isLoading ? "불러오는 중…" : "아직 발송한 알림이 없습니다."}
        />
      </Card>

      <ConfirmDialog
        open={confirming}
        title={`${meta.title} 발송`}
        message={
          <div>
            <p className="hgadm-mt-0">{meta.confirm}</p>
            <div className="hgadm-json hgadm-scroll-140">
              <strong>{title}</strong>
              {body ? `\n${body}` : ""}
            </div>
          </div>
        }
        danger
        confirmLabel="발송"
        loading={create.isPending}
        onConfirm={submit}
        onCancel={() => setConfirming(false)}
      />
      {guard.dialog}
    </div>
  );
}

function JobProgress({ job }: { job: BroadcastJobDetail }) {
  const total = Math.max(job.total_recipients, job.processed_count);
  return (
    <div>
      <p className="hgadm-mt-0 hgadm-text-md">
        <strong>{job.title}</strong>
      </p>
      <progress
        className="hgadm-broadcast-progress"
        aria-label="발송 진행률"
        value={job.processed_count}
        max={Math.max(total, 1)}
      />
      <p className="hgadm-muted hgadm-text-sm">
        {`대상 ${job.total_recipients.toLocaleString()}명 중 ${job.processed_count.toLocaleString()}명 처리`}
        {job.status === "retrying" &&
          ` · 일시적인 오류로 잠시 후 다시 시도합니다(${job.attempts.toLocaleString()}회 실패).`}
        {job.status === "queued" && " · 곧 발송을 시작합니다."}
      </p>
      <div className="hgadm-stats">
        <Stat label="발송 성공" value={job.sent_count.toLocaleString()} />
        <Stat label="건너뜀" value={job.skipped_count.toLocaleString()} />
        <Stat label="실패" value={job.failed_count.toLocaleString()} />
        <Stat label="확인 불가" value={job.unknown_count.toLocaleString()} />
        <Stat label="발송 중" value={job.in_flight_count.toLocaleString()} />
        <Stat label="알림함 기록" value={job.inbox_created_count.toLocaleString()} />
      </div>
      {job.last_error && job.status !== "completed" && (
        <p className="hgadm-text-danger hgadm-text-sm">{`마지막 오류: ${job.last_error}`}</p>
      )}
      {job.outcomes.length > 0 && (
        <Dl
          items={job.outcomes.map((o) => [
            `${OUTCOME_STATUS[o.status] ?? o.status}${o.detail ? ` · ${OUTCOME_DETAIL[o.detail] ?? o.detail}` : ""}`,
            `${o.count.toLocaleString()}명`,
          ])}
        />
      )}
      <Dl
        items={[
          ["등록", <Timestamp key="c" at={job.created_at} />],
          ["시작", <Timestamp key="s" at={job.started_at} />],
          ["종료", <Timestamp key="f" at={job.finished_at} />],
        ]}
      />
      {job.unknown_count > 0 && (
        <p className="hgadm-muted hgadm-text-xs">
          확인 불가: 발송 도중 서버가 중단되어 전달 여부를 알 수 없는 사용자예요. 중복 수신을 막기 위해 다시 보내지
          않습니다.
        </p>
      )}
    </div>
  );
}
