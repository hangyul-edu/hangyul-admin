import { useState } from "react";
import type { GeneratedDetail } from "../../api";
import { errorMessage } from "../../../lib/http";
import {
  Badge,
  Button,
  ConfirmDialog,
  Dl,
  ErrorState,
  Field,
  LoadingState,
  Modal,
  Textarea,
} from "../../components/kit";
import { statusLabel, statusTone } from "../../lib/statusLabels";
import { formatDateTime } from "../../lib/format";
import { topikTypeLabel } from "../../lib/topik";
import { useTopicNames } from "../../lib/topicNames";
import { KIND_LABEL, useGeneratedDetail, useReviewGenerated } from "./useGenerated";
import { overLimit } from "../../lib/textLimit";

/** The API's limit on the review note (generated-content ReviewRequest.note). */
const NOTE_MAX_LENGTH = 500;

type Decision = "approved" | "rejected";

/** What a decision does, said before it is recorded. */
const DECISION_CONFIRM: Record<Decision, { title: string; consequence: string; noteLabel: string }> = {
  approved: {
    title: "생성 콘텐츠 승인",
    consequence: "승인할까요? 검수 대기 목록에서 빠져요. 결정은 나중에 바꿀 수 있어요.",
    noteLabel: "승인 메모",
  },
  rejected: {
    title: "생성 콘텐츠 반려",
    consequence:
      "반려할까요? 재사용 목록에서 빠져 회원에게 다시 나가지 않아요(이미 나간 것은 그대로예요). 결정은 나중에 바꿀 수 있어요.",
    noteLabel: "반려 사유",
  },
};

/** The item as the confirmation names it: its kind, level and text (shortened, from the list). */
function itemName(item: GeneratedDetail, preview: string | undefined): string {
  const kind = `${KIND_LABEL[item.content_kind] ?? "콘텐츠"} · 레벨 ${item.level}`;
  const text = preview?.trim();
  return text ? `${kind} “${text.length > 40 ? `${text.slice(0, 40)}…` : text}”` : kind;
}

/** One generated item: its source data and generation conditions, and its review. */
export function GeneratedDetailModal({
  contentId,
  preview,
  canReview,
  canDelete,
  onClose,
  onDelete,
}: {
  contentId: string | null;
  /** The item's text as the list shows it, to name it in the confirmation. */
  preview?: string;
  /** `content:review`: approve / reject, with a note. */
  canReview: boolean;
  /** `content:write`: delete the item. */
  canDelete: boolean;
  onClose: () => void;
  onDelete: (item: GeneratedDetail) => void;
}) {
  const detail = useGeneratedDetail(contentId);
  const { topicName } = useTopicNames();

  // The note belongs to the item on screen. A review always writes the note
  // it is sent (an omitted one clears the saved note), so the box starts from
  // what is saved rather than empty — and never carries text typed for a
  // different item. Reset while rendering when the item or its saved note
  // changes, rather than from an effect a render later.
  const shownId = detail.data?.content_id;
  const savedNote = detail.data?.review_note ?? "";
  const [note, setNote] = useState(savedNote);
  const noteOver = overLimit(note, NOTE_MAX_LENGTH);
  const [noteFor, setNoteFor] = useState({ id: shownId, saved: savedNote });
  if (noteFor.id !== shownId || noteFor.saved !== savedNote) {
    setNoteFor({ id: shownId, saved: savedNote });
    setNote(savedNote);
  }
  // Approving or rejecting waits for a confirmation that names the item.
  const [deciding, setDeciding] = useState<Decision | null>(null);
  const review = useReviewGenerated(() => {
    setNote("");
    setDeciding(null);
  });

  const item = detail.data;
  const decide = (status: Decision) => {
    if (item && !review.isPending) review.mutate({ contentId: item.content_id, status, note });
  };

  return (
    <Modal
      open={contentId !== null}
      title="생성 콘텐츠 상세"
      size="xl"
      onClose={onClose}
      footer={
        (canReview || canDelete) && item ? (
          <>
            {canDelete && (
              <Button variant="danger-soft" onClick={() => onDelete(item)}>
                삭제
              </Button>
            )}
            <span className="hgadm-flex-1" />
            {canReview && item.review_status !== "rejected" && (
              <Button
                variant="danger"
                loading={review.isPending}
                disabled={noteOver}
                onClick={() => setDeciding("rejected")}
              >
                반려
              </Button>
            )}
            {canReview && item.review_status !== "approved" && (
              <Button
                variant="primary"
                loading={review.isPending}
                disabled={noteOver}
                onClick={() => setDeciding("approved")}
              >
                승인
              </Button>
            )}
          </>
        ) : undefined
      }
    >
      {detail.isPending ? (
        <LoadingState />
      ) : detail.isError ? (
        <ErrorState message={errorMessage(detail.error)} />
      ) : item ? (
        <div className="hgadm-text-md">
          <div className="hgadm-row hgadm-row--wrap hgadm-mb-12">
            <Badge tone={statusTone(item.review_status)}>{statusLabel(item.review_status)}</Badge>
            <Badge tone="info">{KIND_LABEL[item.content_kind] ?? item.content_kind}</Badge>
            <Badge tone="neutral">레벨 {item.level}</Badge>
            <span className="hgadm-cell-mono hgadm-muted">{item.model}</span>
          </div>
          <Dl
            items={[
              ["생성일", formatDateTime(item.created_at)],
              ["생성 경로", item.source],
              ["주제", item.topic ? topicName(item.topic) : null],
              ["TOPIK 유형", item.topik_question_type ? topikTypeLabel(item.topik_question_type) : null],
              ["언어", item.language],
              ["요청 사용자", item.created_by_user_id],
              [
                "검수",
                item.reviewed_by ? `${item.reviewed_by} · ${formatDateTime(item.reviewed_at)}` : "아직 검수되지 않음",
              ],
              ["검수 메모", item.review_note],
            ]}
          />
          <hr className="hgadm-divider" />
          <div className="hgadm-field__label">생성 결과 원본</div>
          <pre className="hgadm-json">{JSON.stringify(item.payload, null, 2)}</pre>
          {canReview && (
            <Field label="검수 메모" hint="승인/반려와 함께 저장됩니다.">
              <Textarea rows={2} value={note} limit={NOTE_MAX_LENGTH} onChange={(e) => setNote(e.target.value)} />
            </Field>
          )}
          <ConfirmDialog
            open={deciding !== null}
            title={deciding ? DECISION_CONFIRM[deciding].title : ""}
            danger={deciding === "rejected"}
            confirmLabel={deciding === "rejected" ? "반려" : "승인"}
            loading={review.isPending}
            confirmDisabled={noteOver}
            onCancel={() => setDeciding(null)}
            onConfirm={() => deciding && decide(deciding)}
            message={
              deciding && (
                <div>
                  <p>
                    <strong>{itemName(item, preview)}</strong>: {DECISION_CONFIRM[deciding].consequence}
                  </p>
                  <Field label={DECISION_CONFIRM[deciding].noteLabel} hint="선택 · 검수 메모로 저장돼요.">
                    <Textarea
                      rows={2}
                      value={note}
                      limit={NOTE_MAX_LENGTH}
                      onChange={(e) => setNote(e.target.value)}
                      aria-label={DECISION_CONFIRM[deciding].noteLabel}
                    />
                  </Field>
                </div>
              )
            }
          />
        </div>
      ) : null}
    </Modal>
  );
}
