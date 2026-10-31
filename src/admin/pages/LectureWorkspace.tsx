import { useCallback, useEffect, useState } from "react";
import type { ReactNode } from "react";
import { Link, useBlocker, useLocation, useParams, useSearchParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft } from "lucide-react";
import { adminApi } from "../api";
import { useAdminAuth } from "../auth";
import { ApiError, errorMessage } from "../../lib/http";
import { Badge, Button, Dl, ErrorState, LoadingState, Thumb } from "../components/kit";
import { statusLabel, statusTone } from "../lib/statusLabels";
import { formatClock } from "../lib/videoFile";
import { LectureFormModal } from "./lectures/LectureFormModal";
import { topikTypeLabel } from "../lib/topik";
import { TRACK_LABEL } from "../lib/tracks";
import { LectureVideoPanel } from "./lectures/LectureVideoPanel";
import { CheckpointEditor } from "./lectures/CheckpointEditor";
import { StandInBadge } from "../components/LanguageFields";
import { koreanTitle } from "../lib/catalogLanguages";
import { UnsavedChangesDialog } from "../components/UnsavedChangesDialog";

type StepState = "done" | "active" | "waiting";
const TABS = ["info", "video", "checkpoints"] as const;
type Tab = (typeof TABS)[number];
const isTab = (value: string | null): value is Tab => TABS.includes(value as Tab);

/** The button at the foot of a tab that moves on to the next step. */
function NextStep({ onClick, children }: { onClick: () => void; children: ReactNode }) {
  return (
    <div className="hgadm-lw__next">
      <Button size="sm" onClick={onClick}>
        {children} →
      </Button>
    </div>
  );
}

/**
 * Mounted while a video upload runs: leaving the lecture (another page, the
 * browser's back, closing the tab) would unmount the panel, stop the upload
 * and delete the half-made video, so it is asked first. Switching this
 * page's tabs only changes the query string and is never held.
 *
 * The router consults the newest blocker only, so the page keys this on what
 * else may register one (the tab's checkpoint editor, the info modal) to keep
 * it the newest while the upload runs.
 */
function UploadLeaveGuard() {
  const blocker = useBlocker(({ currentLocation, nextLocation }) => currentLocation.pathname !== nextLocation.pathname);
  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, []);
  return (
    <UnsavedChangesDialog
      open={blocker.state === "blocked"}
      wording={{
        title: "영상을 올리는 중입니다",
        message: "이 화면을 떠나면 업로드가 중단되고, 올리던 영상은 삭제됩니다.",
        stayLabel: "계속 올리기",
        leaveLabel: "중단하고 나가기",
      }}
      onStay={() => blocker.reset?.()}
      onLeave={() => blocker.proceed?.()}
    />
  );
}

/**
 * One lecture, set up in the order it is built: basic information, then its
 * video, then the conversation / TOPIK checkpoints placed on that video.
 * Each step is a tab (kept in the URL as ?tab=info|video|checkpoints), so
 * the long video and checkpoint editors are never stacked on one page.
 *
 * The length is never typed — it is the video's — and checkpoints open only
 * once the video is ready, so a checkpoint is always a moment of the video
 * learners actually watch.
 */
export function LectureWorkspacePage() {
  const { lectureId = "" } = useParams();
  const qc = useQueryClient();
  const { can } = useAdminAuth();
  const canWrite = can("content:write");
  const [editing, setEditing] = useState(false);
  // A video upload running in the 영상 tab. The tab stays mounted (hidden)
  // until it ends: unmounting the panel stops the upload, which is meant for
  // leaving the page, not for a look at another tab.
  const [uploading, setUploading] = useState(false);
  const [params, setParams] = useSearchParams();
  // The list's filters when the lecture was opened from it — kept for the
  // whole visit, since switching tabs replaces the URL (and its state).
  const location = useLocation();
  const [openedFrom] = useState(() => (location.state as { listSearch?: string } | null)?.listSearch ?? null);

  // Everything the workspace shows of the lecture itself — metadata, video
  // status, checkpoint count and its place in its series ("n번째 / N개") —
  // comes in this one detail call. Reordering a series (LessonOrder, the
  // lecture list) invalidates ["admin", "lecture"], so the position shown
  // here follows the new order.
  const lecture = useQuery({
    queryKey: ["admin", "lecture", lectureId],
    queryFn: async () => {
      try {
        return await adminApi.getLecture(lectureId);
      } catch (e) {
        if (e instanceof ApiError && e.status === 404) throw new Error("강의를 찾을 수 없습니다.");
        throw e;
      }
    },
  });

  const seriesId = lecture.data?.series_id ?? "";
  // Back link target: the list it was opened from, else (a reload, a pasted
  // link) this lecture's own series — whose list leads back to its course.
  const listSearch =
    openedFrom ??
    (lecture.data?.course_id
      ? `?${new URLSearchParams({
          course_id: lecture.data.course_id,
          ...(seriesId ? { series_id: seriesId } : {}),
        }).toString()}`
      : "");

  const refreshLecture = useCallback(() => {
    void qc.invalidateQueries({ queryKey: ["admin", "lecture", lectureId] });
    void qc.invalidateQueries({ queryKey: ["admin", "lectures"] });
    // The series panel's lesson list (LessonOrder) shows this lecture's title.
    void qc.invalidateQueries({ queryKey: ["admin", "series-lessons"] });
    // A move to another series changes both series' cards.
    void qc.invalidateQueries({ queryKey: ["admin", "series"] });
    void qc.invalidateQueries({ queryKey: ["admin", "lecture-checkpoints", lectureId] });
  }, [qc, lectureId]);

  if (lecture.isPending) return <LoadingState />;
  // Only a lecture that never loaded is an error page. A failed background
  // refetch keeps the cached one on screen, so it does not tear down the tabs
  // (and an upload running in one of them).
  const l = lecture.data;
  if (!l) return <ErrorState message={errorMessage(lecture.error)} onRetry={() => void lecture.refetch()} />;

  const videoReady = l.video_status === "ready";
  const steps: [Tab, string, string, StepState][] = [
    ["info", "기본 정보", l.title, "done"],
    [
      "video",
      "영상",
      videoReady
        ? `준비됨 · ${formatClock(l.duration_seconds)}`
        : l.video_status
          ? statusLabel(l.video_status)
          : "올려 주세요",
      videoReady ? "done" : "active",
    ],
    [
      "checkpoints",
      "체크포인트",
      videoReady ? `${l.checkpoint_count}개` : "영상 준비 후",
      !videoReady ? "waiting" : l.checkpoint_count > 0 ? "done" : "active",
    ],
  ];
  // With no tab in the URL, open the step that needs work: the video until it
  // is ready, then the checkpoints.
  const tab: Tab = isTab(params.get("tab")) ? (params.get("tab") as Tab) : videoReady ? "checkpoints" : "video";
  const setTab = (next: Tab) =>
    setParams(
      (prev) => {
        const out = new URLSearchParams(prev);
        out.set("tab", next);
        return out;
      },
      { replace: true },
    );

  return (
    <div className="hgadm-lw">
      <div className="hgadm-page-head">
        <div>
          <div className="hgadm-row hgadm-mb-4">
            {/* Back to the list as it was filtered (e.g. one series), not the whole list. */}
            <Link to={`/lectures${listSearch}`} className="hgadm-muted hgadm-row hgadm-text-sm hgadm-row--tight">
              <ArrowLeft size={14} strokeWidth={2} />
              강의·영상 관리
            </Link>
          </div>
          <h1 className="hgadm-row">
            {l.title}
            <Badge tone="brand">{TRACK_LABEL[l.track_id] ?? l.track_id}</Badge>
            <Badge tone={l.access === "premium" ? "warning" : "success"}>
              {l.access === "premium" ? "프리미엄" : "무료"}
            </Badge>
            <StandInBadge title={l.title} />
          </h1>
          {koreanTitle(l) && <div className="hgadm-cell-sub">{koreanTitle(l)}</div>}
          <div className="hgadm-page-head__desc">
            영상을 올리면 길이는 자동으로 맞춰지고, 그 영상을 보면서 회화·TOPIK 체크포인트를 원하는 지점에 붙일 수
            있어요.
          </div>
        </div>
      </div>

      {/* The three steps are tabs, each showing how far along it is. */}
      <div className="hgadm-lw__steps" role="tablist" aria-label="강의 준비 단계">
        {steps.map(([key, name, detail, state], i) => (
          <button
            key={key}
            type="button"
            role="tab"
            id={`lw-tab-${key}`}
            aria-controls={`lw-panel-${key}`}
            aria-selected={tab === key}
            tabIndex={tab === key ? 0 : -1}
            className={`hgadm-lw__step is-${state} ${tab === key ? "is-current" : ""}`}
            onClick={() => setTab(key)}
            onKeyDown={(e) => {
              if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
              e.preventDefault();
              const next = TABS[(i + (e.key === "ArrowRight" ? 1 : TABS.length - 1)) % TABS.length];
              setTab(next);
              document.getElementById(`lw-tab-${next}`)?.focus();
            }}
          >
            <span className="hgadm-lw__step-no">{state === "done" ? "✓" : i + 1}</span>
            <span>
              <strong>{name}</strong>
              <span className="hgadm-cell-sub">{detail}</span>
            </span>
          </button>
        ))}
      </div>

      {tab === "info" && (
        <section className="hgadm-card" role="tabpanel" id="lw-panel-info" aria-labelledby="lw-tab-info">
          <div className="hgadm-card__head">
            <div className="hgadm-card__title">기본 정보</div>
            {canWrite && (
              <Button size="sm" onClick={() => setEditing(true)}>
                수정
              </Button>
            )}
          </div>
          <div className="hgadm-card__body">
            <Dl
              items={[
                ["소속 코스", l.course_title ?? "—"],
                [
                  "소속 시리즈",
                  l.series_title ?? (
                    <span className="hgadm-muted">시리즈가 없어요 — 수정에서 시리즈를 골라 주세요</span>
                  ),
                ],
                [
                  "시리즈 안 순서",
                  l.series_id ? (
                    <span>
                      {l.series_position ? `${l.series_position}번째 / ${l.series_lecture_count ?? "—"}개` : "—"}{" "}
                      <Link to={`/lectures?course_id=${l.course_id ?? ""}&series_id=${l.series_id}`}>
                        순서 바꾸기 →
                      </Link>
                    </span>
                  ) : (
                    "—"
                  ),
                ],
                ["설명 (영어)", l.description || <span className="hgadm-muted">없음</span>],
                ["한국어 제목", koreanTitle(l) ?? <span className="hgadm-muted">없음 — 앱에서 영어로 보여요</span>],
                [
                  "길이",
                  l.duration_seconds && videoReady
                    ? `${formatClock(l.duration_seconds)} (영상에서 자동)`
                    : "영상이 준비되면 자동으로 채워져요",
                ],
                ...(l.track_id === "track_topik"
                  ? ([["TOPIK 문제 유형", l.topik_question_type ? topikTypeLabel(l.topik_question_type) : "—"]] as [
                      string,
                      string,
                    ][])
                  : []),
                ["썸네일", l.thumbnail_url ? <Thumb src={l.thumbnail_url} /> : "—"],
              ]}
            />
          </div>
          <NextStep onClick={() => setTab("video")}>다음: 영상</NextStep>
        </section>
      )}

      {(tab === "video" || uploading) && (
        <section
          className="hgadm-card"
          role="tabpanel"
          id="lw-panel-video"
          aria-labelledby="lw-tab-video"
          hidden={tab !== "video"}
        >
          <div className="hgadm-card__head">
            <div className="hgadm-card__title">영상</div>
            {l.video_status && <Badge tone={statusTone(l.video_status)}>{statusLabel(l.video_status)}</Badge>}
          </div>
          <div className="hgadm-card__body">
            <LectureVideoPanel
              lecture={l}
              canWrite={canWrite}
              checkpointCount={l.checkpoint_count}
              onChanged={refreshLecture}
              onUploadingChange={setUploading}
            />
          </div>
          {videoReady && <NextStep onClick={() => setTab("checkpoints")}>다음: 체크포인트 설정</NextStep>}
        </section>
      )}

      {tab === "checkpoints" && (
        <section className="hgadm-card" role="tabpanel" id="lw-panel-checkpoints" aria-labelledby="lw-tab-checkpoints">
          <div className="hgadm-card__head">
            <div className="hgadm-card__title">
              체크포인트 — 영상 중간의 {l.track_id === "track_topik" ? "TOPIK 문제" : "회화 문장"} 모달
            </div>
          </div>
          <div className="hgadm-card__body">
            <p className="hgadm-lw__note">
              {l.track_id === "track_topik"
                ? "영상이 지정한 지점에 오면 재생이 멈추고 TOPIK 문제 모달이 열려요. 학습자가 문제를 풀면 영상이 이어지고, ‘문제 풀이 제외’ 스위치를 켠 학습자는 건너뜁니다."
                : "영상이 지정한 지점에 오면 재생이 멈추고 회화(따라 말하기) 모달이 열려요. 학습자가 문장을 말하면 영상이 이어지고, ‘말하기 제외’ 스위치를 켠 학습자는 건너뜁니다."}
            </p>
            <CheckpointEditor lecture={l} canWrite={canWrite} />
          </div>
          {!videoReady && <NextStep onClick={() => setTab("video")}>영상 탭으로 가기</NextStep>}
        </section>
      )}

      {editing && (
        <LectureFormModal
          lecture={l}
          onClose={() => setEditing(false)}
          onSaved={() => {
            setEditing(false);
            refreshLecture();
          }}
        />
      )}
      {uploading && <UploadLeaveGuard key={`${tab}-${editing}`} />}
    </div>
  );
}
