// What the payments page tells an operator about refunds and retries.
import { ApiError, NetworkError, errorMessage } from "../../lib/http";
import { formatDateTime, parseMoneyInput } from "./format";

/**
 * The admin's typed amount (major units: won, or dollars with up to two
 * decimals) as minor units, or null when it is not a valid, positive amount.
 */
export function parseRefundAmount(input: string, currency: string): number | null {
  const minor = parseMoneyInput(input, currency);
  return minor !== null && minor > 0 ? minor : null;
}

/**
 * Whether a refund that failed may still have gone through at the provider.
 *
 * The provider said nothing we could read (`provider_unavailable`), the API
 * failed after it may have called the provider (5xx: a refund made at Toss and
 * then rolled back here), or the answer never reached the portal (network).
 * In each case only a retry with the same `request_id` and amount is safe: the
 * provider answers it with the first request's refund instead of a second one.
 */
export function refundOutcomeUnknown(error: unknown): boolean {
  if (error instanceof NetworkError) return true;
  return error instanceof ApiError && (error.code === "payment_method.provider_unavailable" || error.status >= 500);
}

/** Operator-facing sentence for a refund the server did not complete. */
export function refundErrorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    switch (error.code) {
      case "payment_method.refund_refused":
        return "결제사가 환불을 거절했습니다. 환불된 금액은 없습니다.";
      case "payment_method.provider_unavailable":
        return "결제사의 응답을 확인하지 못했습니다. 환불 요청은 '결과 미확인'으로 저장되었습니다. 같은 금액으로 다시 시도하거나 'Toss와 확인'으로 결과를 확인하면 중복 환불 없이 처리됩니다.";
      case "billing.refund_in_progress":
        return "이 결제의 이전 환불이 아직 결제사에서 처리 중입니다. 새 환불은 보내지 않았습니다. 잠시 뒤 'Toss와 확인'으로 결과를 확인해 주세요.";
      case "billing.refund_already_made":
        return "앞서 보낸 환불이 결제사에서 처리된 것으로 확인되어 기록했습니다. 새 환불은 보내지 않았습니다. 환불 내역을 확인한 뒤 필요하면 다시 요청해 주세요.";
      case "billing.refund_reconciliation_unavailable":
        return "결과를 알 수 없는 이전 환불이 있는데 결제사에 연결하지 못해 확인하지 못했습니다. 중복 환불을 막기 위해 새 환불은 보내지 않았습니다. 잠시 뒤 다시 시도해 주세요.";
      case "billing.refund_request_conflict":
        return "같은 환불 요청을 다른 금액이나 사유로 보낼 수 없습니다. 창을 닫고 새로 시작해 주세요.";
      case "payment_method.provider_not_configured":
        return "이 결제사의 연동 정보가 설정되어 있지 않아 환불할 수 없습니다.";
      case "billing.refund_exceeds_invoice":
        return "환불 가능한 금액을 넘었습니다. 목록을 새로 고친 뒤 다시 확인해 주세요.";
      case "billing.payment_not_refundable":
        return "성공한 결제만 환불할 수 있습니다.";
      case "billing.payment_not_found":
        return "결제를 찾을 수 없습니다.";
    }
  }
  if (refundOutcomeUnknown(error)) {
    return "응답을 받지 못해 환불이 처리되었는지 알 수 없습니다. 같은 금액으로 다시 시도하면 중복 환불 없이 처리 결과를 확인합니다.";
  }
  return errorMessage(error);
}

/**
 * Whether a refund error means the payment has a refund still waiting on the
 * provider: the server then holds it (`pending_refund` on the payment row),
 * and the dialog should show that refund — reloaded from the server — rather
 * than offer a new one.
 */
export function refundLeftUnresolved(error: unknown): boolean {
  if (refundOutcomeUnknown(error)) return true;
  return (
    error instanceof ApiError &&
    (error.code === "billing.refund_in_progress" ||
      error.code === "billing.refund_already_made" ||
      error.code === "billing.refund_reconciliation_unavailable")
  );
}

/** A stored refund's state, in a word or two. */
export function pendingRefundLabel(status: string): string {
  return status === "pending" ? "처리 중" : "결과 미확인";
}

/** What "Toss와 확인" found, in the operator's words. */
export function reconcileOutcomeMessage(verdict: string): string {
  switch (verdict) {
    case "refunded":
      return "Toss에서 환불된 것으로 확인되어 기록했습니다.";
    case "not_refunded":
      return "Toss에 이 환불이 없어 요청을 종료했습니다. 필요하면 새로 환불할 수 있습니다.";
    case "in_progress":
      return "Toss에서 아직 처리 중이거나 방금 보낸 요청입니다. 몇 분 뒤 다시 확인해 주세요.";
    default:
      return "확인할 환불 요청이 없습니다.";
  }
}

/**
 * Why an operator retry is refused (`reason` from retry-eligibility, or
 * `details.reason` of a refused POST …/retry), in the operator's words.
 * Each charge is a real authorisation at the card company, so retries are
 * spaced (10 minutes on the same card), counted (3 per 24 hours by operators,
 * separately from the member's 3) and capped (10 attempts per invoice).
 */
export function retryBlockedMessage(reason: string | null | undefined, retryAfter?: string | null): string {
  const after = retryAfter ? formatDateTime(retryAfter) : null;
  switch (reason) {
    case "paid":
      return "이미 결제된 청구서입니다.";
    case "closed":
      return "무효 또는 환불된 청구서라 더 이상 결제할 수 없습니다.";
    case "obsolete":
      return "현재 결제 기간의 청구서가 아닙니다. 이전 기간의 청구서는 재시도하면 지금 기간을 예전 금액으로 결제하게 되어 막혀 있습니다.";
    case "cancelled":
      return "구독이 해지되어 있습니다. 회원이 구독을 재개한 뒤에 재시도할 수 있습니다.";
    case "in_progress":
      return "이전 결제 시도가 아직 결제사에서 처리 중입니다. 결과가 기록된 뒤 다시 확인해 주세요.";
    case "cooldown":
      return `같은 결제수단으로 방금 결제를 시도했습니다. 카드사 연속 승인 제한을 피하려고 10분 간격을 둡니다${
        after ? ` (${after} 이후 가능)` : ""
      }.`;
    case "daily_limit":
      return `이 청구서는 지난 24시간 동안 운영자 재시도 한도를 모두 사용했습니다${after ? ` (${after} 이후 가능)` : ""}.`;
    case "attempt_cap":
      return "이 청구서는 허용된 결제 시도 횟수(10회)를 모두 사용했습니다. 회원에게 새 결제수단 등록이나 재구독을 안내해 주세요.";
    case "no_payment_method":
      return "결제할 수 있는 결제수단이 없습니다. 회원이 결제수단을 등록해야 합니다.";
    case "method_unusable":
      return "청구될 결제수단이 만료·해지되었거나 통화가 맞지 않아 재시도해도 실패합니다. 회원이 새 결제수단을 등록해야 합니다.";
    default:
      return "지금은 이 청구서를 재시도할 수 없습니다.";
  }
}

/** Operator-facing sentence for a retry the server refused or could not run. */
export function retryErrorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    const reason = typeof error.details?.reason === "string" ? error.details.reason : null;
    const retryAfter = typeof error.details?.retry_after === "string" ? error.details.retry_after : null;
    if (reason) return retryBlockedMessage(reason, retryAfter);
    switch (error.code) {
      case "billing.cannot_retry_paid":
        return retryBlockedMessage("paid");
      case "billing.charge_in_progress":
        return retryBlockedMessage("in_progress");
      case "billing.invoice_not_found":
        return "청구서를 찾을 수 없습니다.";
      case "billing.key_management_unavailable":
        return "결제 키를 읽을 수 없어 결제를 보내지 않았습니다. 잠시 뒤 다시 시도해 주세요.";
    }
  }
  return errorMessage(error);
}
