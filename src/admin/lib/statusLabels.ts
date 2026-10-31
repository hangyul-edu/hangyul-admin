import type { BadgeTone } from "../components/kit";

/**
 * Korean label for a backend status value.
 *
 * Tables never print the raw enum ("grace_period", "trial_ending") to an
 * admin. Every label here is written from the state's documented meaning,
 * and states that differ stay distinct: an invoice is `open`(발행됨, 아직 결제
 * 전 — 재시도·유예·이용 중지 내내 같은 청구서) until it is `paid`, or `void`(더
 * 이상 결제될 일이 없음) when the subscription expired owing it or a coupon
 * period replaced it; there is no separate "overdue" status, that is the
 * subscription's status. A subscription has no cancelled status: cancelling
 * sets the `cancel_at_period_end` flag(기간 말 해지 예약), which the tables
 * show separately — `canceling` is that flag as a filter value.
 *
 * An unknown value falls through to itself, so a status added on the server
 * shows up verbatim rather than disappearing.
 */
const STATUS_LABELS: Record<string, string> = {
  // 구독 — /subscriptions/me 가 문서화한 8개 실효 상태, 그리고 해지 예약 필터.
  trial: "무료 체험",
  trial_ending: "체험 종료 임박",
  active: "이용 중",
  payment_pending: "결제 대기",
  payment_failed: "결제 실패",
  grace_period: "유예 기간",
  suspended: "이용 중지",
  expired: "만료",
  canceling: "해지 예정",
  // 결제 / 청구서
  succeeded: "결제 성공",
  cancelled: "취소됨",
  failed: "실패",
  refunded: "환불됨",
  paid: "결제 완료",
  open: "결제 전",
  void: "무효",
  // 영상 업로드
  pending: "대기 중",
  uploading: "업로드 중",
  processing: "변환 중",
  ready: "재생 가능",
  deleted: "삭제됨",
  // 쿠폰 코드(unused/redeemed/revoked)와 지급 이용권(active/consumed/void —
  // void는 청구서와 같은 "무효")
  unused: "미사용",
  redeemed: "사용됨",
  consumed: "사용 완료",
  revoked: "회수됨",
  // 검수 / 요금제. Account status is NOT here: `users.status` has its own
  // vocabulary in `lib/accountStatus.ts`, because an account and a
  // subscription both have an `active` that means different things, and this
  // map keyed by a bare string cannot tell them apart. It printed the
  // subscription word on the user table for exactly that reason.
  approved: "승인",
  rejected: "반려",
  archived: "보관됨",
};

/** The Korean label for a status, or the raw value when it has none yet. */
export function statusLabel(status: string | null | undefined): string {
  if (!status) return "—";
  return STATUS_LABELS[status] ?? status;
}

/** Canonical tone mapping for the platform's status strings. */
export function statusTone(status: string | null | undefined): BadgeTone {
  switch (status) {
    case "active":
    case "ready":
    case "succeeded":
    case "paid":
    case "approved":
    case "trial":
      return "success";
    case "unused":
      return "info";
    case "pending":
    case "processing":
    case "uploading":
    case "open":
    case "grace_period":
    case "payment_pending":
      return "warning";
    case "failed":
    case "suspended":
    case "revoked":
    case "rejected":
    case "payment_failed":
    case "expired":
      return "danger";
    default:
      // cancelled, refunded, void, archived, deleted, redeemed, consumed,
      // trial_ending, canceling and anything new.
      return "neutral";
  }
}
