import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate, useSearchParams } from "react-router-dom";
import { adminApi } from "../api";
import type {
  AdminInvoiceRow,
  AdminPaymentRow,
  AdminRefundRequestView,
  AdminRefundResult,
  AdminRetryResult,
} from "../api";
import { ApiError, errorMessage } from "../../lib/http";
import { randomUuid } from "../../lib/uuid";
import { PAYMENT_FAILURE_LABEL, PAYMENT_PROVIDER_LABEL, codeLabel } from "../lib/codeLabels";
import { useToast } from "../../hooks/toast";
import { useAdminAuth } from "../auth";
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
  SearchBox,
  Select,
  Textarea,
  Timestamp,
} from "../components/kit";
import { statusLabel, statusTone } from "../lib/statusLabels";
import { formatMoney, isZeroDecimal, toMajorUnits } from "../lib/format";
import {
  parseRefundAmount,
  pendingRefundLabel,
  reconcileOutcomeMessage,
  refundErrorMessage,
  refundLeftUnresolved,
  refundOutcomeUnknown,
  retryBlockedMessage,
  retryErrorMessage,
} from "../lib/paymentMessages";
import type { Column } from "../components/kit";
import { overLimit } from "../lib/textLimit";

/** The API's limits, in code points: AdminRefundRequest.reason and the list `q`. */
const REFUND_REASON_MAX_LENGTH = 200;
const SEARCH_MAX_LENGTH = 254;

/** What is left to refund on a payment, in minor units. */
function refundableCents(p: AdminPaymentRow): number {
  return Math.max(p.amount_cents - p.refunded_amount_cents, 0);
}

function RefundDialog({ payment, onClose }: { payment: AdminPaymentRow; onClose: () => void }) {
  // A refund still waiting on the provider comes from the server, so it is the
  // same refund — same request_id, amount and reason — however often the
  // dialog is closed and reopened, and whoever opens it.
  const pending = payment.pending_refund ?? null;
  return pending ? (
    <UnresolvedRefundDialog payment={payment} pending={pending} onClose={onClose} />
  ) : (
    <NewRefundDialog payment={payment} onClose={onClose} />
  );
}

function useRefreshPayments() {
  const qc = useQueryClient();
  return () => {
    void qc.invalidateQueries({ queryKey: ["admin", "payments"] });
    void qc.invalidateQueries({ queryKey: ["admin", "invoices"] });
  };
}

function refundedToast(result: AdminRefundResult): string {
  const amount = formatMoney(result.refund_amount_cents, result.currency);
  return result.replayed ? `이미 처리된 환불입니다 (${amount}).` : `${amount}을 환불했습니다.`;
}

function NewRefundDialog({ payment, onClose }: { payment: AdminPaymentRow; onClose: () => void }) {
  const refresh = useRefreshPayments();
  const toast = useToast();
  const remaining = refundableCents(payment);
  const [amount, setAmount] = useState(String(toMajorUnits(remaining, payment.currency)));
  const [reason, setReason] = useState("");
  const [confirming, setConfirming] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  // One id for this refund. The server stores the refund under it before
  // calling Toss, so re-sending it answers with that refund's outcome instead
  // of refunding twice. A refusal is final for the id: a new attempt gets a
  // new one.
  const [requestId, setRequestId] = useState(() => randomUuid());
  // Once the outcome is unknown (the provider's answer lost, a 5xx, no
  // response at all: refundOutcomeUnknown) the amount and reason are frozen
  // until the server's copy of the refund arrives (the list is reloaded and
  // this dialog then shows it): the same id with another body is refused.
  const [locked, setLocked] = useState(false);

  const amountCents = parseRefundAmount(amount, payment.currency);
  const amountError =
    amount.trim() === ""
      ? null
      : amountCents === null
        ? isZeroDecimal(payment.currency)
          ? "1 이상의 정수로 입력해 주세요."
          : "0보다 큰 금액을 소수점 둘째 자리까지 입력해 주세요."
        : amountCents > remaining
          ? `환불 가능 금액(${formatMoney(remaining, payment.currency)})을 넘었습니다.`
          : null;
  const valid =
    amountCents !== null &&
    amountCents <= remaining &&
    reason.trim().length > 0 &&
    !overLimit(reason, REFUND_REASON_MAX_LENGTH);

  const refund = useMutation({
    mutationFn: () =>
      adminApi.refundPayment(payment.payment_id, {
        amount_cents: amountCents ?? undefined,
        reason: reason.trim(),
        request_id: requestId,
      }),
    onSuccess: (result) => {
      toast.success(refundedToast(result));
      refresh();
      onClose();
    },
    onError: (error) => {
      setConfirming(false);
      setFailure(refundErrorMessage(error));
      if (refundOutcomeUnknown(error)) setLocked(true);
      if (error instanceof ApiError && error.code === "payment_method.refund_refused") setRequestId(randomUuid());
      // The server now holds a refund of this payment to settle first.
      if (refundLeftUnresolved(error)) refresh();
    },
  });

  return (
    <>
      <Modal
        open={!confirming}
        title="결제 환불"
        onClose={refund.isPending ? () => {} : onClose}
        footer={
          <>
            <Button variant="ghost" onClick={onClose} disabled={refund.isPending}>
              취소
            </Button>
            <Button
              variant="danger"
              disabled={!valid}
              onClick={() => {
                setFailure(null);
                setConfirming(true);
              }}
            >
              {locked ? "같은 금액으로 다시 시도" : "환불하기"}
            </Button>
          </>
        }
      >
        <Dl
          items={[
            ["회원", payment.user_email ?? "(탈퇴한 사용자)"],
            ["결제사", codeLabel(PAYMENT_PROVIDER_LABEL, payment.provider)],
            ["결제 금액", formatMoney(payment.amount_cents, payment.currency)],
            ["환불된 금액", formatMoney(payment.refunded_amount_cents, payment.currency)],
            ["환불 가능 금액", formatMoney(remaining, payment.currency)],
          ]}
        />
        <Field
          label={`환불 금액 (${payment.currency.toUpperCase()})`}
          required
          hint={
            locked
              ? "결제사의 답을 받지 못한 요청과 같은 금액으로만 다시 보낼 수 있어요. 다른 금액으로 환불하려면 먼저 이 요청의 결과를 확인하세요."
              : "일부만 환불하려면 금액을 줄이세요."
          }
          error={amountError}
        >
          <Input
            inputMode={isZeroDecimal(payment.currency) ? "numeric" : "decimal"}
            readOnly={locked}
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            aria-label="환불 금액"
          />
        </Field>
        <Field label="환불 사유" required hint="결제사에 취소 사유로 전달되고 감사 로그에 남습니다.">
          <Textarea
            value={reason}
            limit={REFUND_REASON_MAX_LENGTH}
            rows={3}
            readOnly={locked}
            onChange={(e) => setReason(e.target.value)}
            aria-label="환불 사유"
          />
        </Field>
        {failure && (
          <span className="hgadm-field__error" role="alert">
            {failure}
          </span>
        )}
      </Modal>
      <ConfirmDialog
        open={confirming}
        title="환불할까요?"
        message={`${payment.user_email ?? "탈퇴한 사용자"}님의 결제에서 ${
          amountCents !== null ? formatMoney(amountCents, payment.currency) : ""
        }을 환불합니다. 결제사에 바로 취소가 요청되며 되돌릴 수 없습니다.${
          locked ? " 앞서 보낸 요청과 같은 요청으로 보내므로 결제사가 이미 처리했다면 중복 환불되지 않습니다." : ""
        }`}
        danger
        confirmLabel="환불"
        loading={refund.isPending}
        onConfirm={() => refund.mutate()}
        onCancel={() => setConfirming(false)}
      />
    </>
  );
}

/**
 * A refund of this payment whose outcome the server does not know yet. No new
 * refund is offered: the operator checks it with Toss ("Toss와 확인"), or
 * re-sends that same refund — its own request_id, amount and reason, as the
 * server stored them — which Toss answers without refunding twice.
 */
function UnresolvedRefundDialog({
  payment,
  pending,
  onClose,
}: {
  payment: AdminPaymentRow;
  pending: AdminRefundRequestView;
  onClose: () => void;
}) {
  const refresh = useRefreshPayments();
  const toast = useToast();
  const [notice, setNotice] = useState<string | null>(null);
  const [failure, setFailure] = useState<string | null>(null);

  const reconcile = useMutation({
    mutationFn: () => adminApi.reconcileRefund(payment.payment_id),
    onSuccess: (result) => {
      setFailure(null);
      const message = reconcileOutcomeMessage(result.verdict);
      refresh();
      if (result.verdict === "refunded") {
        toast.success(message);
        onClose();
      } else {
        setNotice(message);
      }
    },
    onError: (error) => {
      setNotice(null);
      setFailure(refundErrorMessage(error));
    },
  });

  const resend = useMutation({
    mutationFn: () =>
      adminApi.refundPayment(payment.payment_id, {
        amount_cents: pending.requested_amount_cents ?? undefined,
        reason: pending.reason,
        request_id: pending.request_id ?? undefined,
      }),
    onSuccess: (result) => {
      toast.success(refundedToast(result));
      refresh();
      onClose();
    },
    onError: (error) => {
      setNotice(null);
      setFailure(refundErrorMessage(error));
      refresh();
    },
  });

  const busy = reconcile.isPending || resend.isPending;
  return (
    <Modal
      open
      title="결제 환불"
      onClose={busy ? () => {} : onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            닫기
          </Button>
          {pending.request_id && (
            <Button variant="secondary" disabled={busy} loading={resend.isPending} onClick={() => resend.mutate()}>
              같은 요청 다시 보내기
            </Button>
          )}
          <Button variant="primary" disabled={busy} loading={reconcile.isPending} onClick={() => reconcile.mutate()}>
            Toss와 확인
          </Button>
        </>
      }
    >
      <Dl
        items={[
          ["회원", payment.user_email ?? "(탈퇴한 사용자)"],
          ["결제사", codeLabel(PAYMENT_PROVIDER_LABEL, payment.provider)],
          ["결제 금액", formatMoney(payment.amount_cents, payment.currency)],
          ["환불된 금액", formatMoney(payment.refunded_amount_cents, payment.currency)],
        ]}
      />
      <p className="hgadm-retry__blocked" role="status">
        결제사의 결과를 아직 확인하지 못한 환불이 있습니다. 중복 환불을 막기 위해 이 환불이 확인될 때까지 새 환불은 보낼
        수 없습니다.
      </p>
      <Dl
        items={[
          ["상태", pendingRefundLabel(pending.status)],
          ["환불 금액", formatMoney(pending.amount_cents, pending.currency)],
          ["환불 사유", pending.reason],
          ["요청 시각", <Timestamp at={pending.created_at} />],
        ]}
      />
      {notice && (
        <p className="hgadm-retry__outcome" role="status">
          {notice}
        </p>
      )}
      {failure && (
        <span className="hgadm-field__error" role="alert">
          {failure}
        </span>
      )}
    </Modal>
  );
}

/** The outcome of an operator retry, in one sentence. */
function retryOutcomeMessage(result: AdminRetryResult): string {
  if (result.invoice_status === "paid") return `결제되었습니다 (시도 #${result.attempt_no}).`;
  if (result.attempt_status === "failed") {
    return `결제가 거절되었습니다 (시도 #${result.attempt_no}${result.failure_class ? `, ${codeLabel(PAYMENT_FAILURE_LABEL, result.failure_class)}` : ""}). 자동 재시도 일정은 그대로 이어집니다.`;
  }
  return `결제사가 아직 결과를 주지 않았습니다 (시도 #${result.attempt_no}). 결제 스윕이 같은 요청으로 다시 확인합니다.`;
}

function RetryDialog({ invoice, onClose }: { invoice: AdminInvoiceRow; onClose: () => void }) {
  const qc = useQueryClient();
  const [result, setResult] = useState<AdminRetryResult | null>(null);
  const [failure, setFailure] = useState<string | null>(null);

  const eligibility = useQuery({
    queryKey: ["admin", "invoice-retry", invoice.invoice_id],
    queryFn: () => adminApi.invoiceRetryEligibility(invoice.invoice_id),
    staleTime: 0,
  });

  const retry = useMutation({
    mutationFn: () => adminApi.retryInvoice(invoice.invoice_id),
    onSuccess: (outcome) => {
      setResult(outcome);
      setFailure(null);
    },
    onError: (error) => {
      setFailure(retryErrorMessage(error));
      void eligibility.refetch();
    },
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: ["admin", "invoices"] });
      void qc.invalidateQueries({ queryKey: ["admin", "payments"] });
    },
  });

  const info = eligibility.data;
  const canSend = !!info?.allowed && !result && !retry.isPending;

  return (
    <Modal
      open
      title="결제 재시도"
      onClose={retry.isPending ? () => {} : onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={retry.isPending}>
            {result ? "닫기" : "취소"}
          </Button>
          {!result && (
            <Button variant="primary" disabled={!canSend} loading={retry.isPending} onClick={() => retry.mutate()}>
              지금 결제 시도
            </Button>
          )}
        </>
      }
    >
      <Dl
        items={[
          ["회원", invoice.user_email ?? "(탈퇴한 사용자)"],
          ["요금제", invoice.plan_name],
          ["금액", formatMoney(invoice.total_cents, invoice.currency)],
          ["상태", statusLabel(invoice.status)],
          ...(info
            ? ([
                ["오늘 재시도", `${info.manual_retries_today}/${info.manual_retry_limit}`],
                ["시도", `${info.attempts}/${info.max_attempts}`],
              ] as [string, string][])
            : []),
        ]}
      />
      {eligibility.isPending ? (
        <LoadingState />
      ) : eligibility.isError ? (
        <ErrorState message={retryErrorMessage(eligibility.error)} onRetry={() => void eligibility.refetch()} />
      ) : result ? (
        <p className="hgadm-retry__outcome" role="status">
          {retryOutcomeMessage(result)}
        </p>
      ) : info?.allowed ? (
        <p className="hgadm-retry__note">
          {info.replays_pending
            ? "이전 결제가 결제사에서 아직 결정되지 않았습니다. 같은 요청(같은 멱등키)으로 결과를 다시 확인하므로 중복 결제되지 않습니다."
            : "회원의 기본 결제수단으로 지금 바로 결제를 시도합니다. 시도와 결과는 감사 로그에 기록됩니다."}
        </p>
      ) : (
        <p className="hgadm-retry__blocked" role="alert">
          {retryBlockedMessage(info?.reason, info?.retry_after)}
        </p>
      )}
      {failure && (
        <span className="hgadm-field__error" role="alert">
          {failure}
        </span>
      )}
    </Modal>
  );
}

export function PaymentsPage() {
  const [params, setParams] = useSearchParams();
  const tab = params.get("tab") === "invoices" ? "invoices" : "payments";
  return (
    <div>
      <div className="hgadm-page-head">
        <div>
          <h1>결제·청구서</h1>
          <div className="hgadm-page-head__desc">
            결제 시도와 청구서 전체 내역입니다. 카드 번호 등 결제 수단 정보는 이 시스템에 저장되지 않아 어디에도
            표시되지 않습니다. 환불과 결제 재시도는 여기서 처리합니다.
          </div>
        </div>
      </div>
      <div className="hgadm-tabs">
        <button
          className={`hgadm-tab ${tab === "payments" ? "active" : ""}`}
          onClick={() => setParams({ tab: "payments" }, { replace: true })}
        >
          결제
        </button>
        <button
          className={`hgadm-tab ${tab === "invoices" ? "active" : ""}`}
          onClick={() => setParams({ tab: "invoices" }, { replace: true })}
        >
          청구서
        </button>
      </div>
      {tab === "payments" ? <PaymentsTab /> : <InvoicesTab />}
    </div>
  );
}

const PAYMENT_STATUSES = ["succeeded", "failed", "refunded"] as const;
/** `payment_methods.domain.entities.ProviderId`, as the list's `provider` filter takes it. */
const PAYMENT_PROVIDERS = ["toss_card", "toss_intl_card", "toss_pay", "naver_pay"] as const;
const INVOICE_STATUSES = ["open", "paid", "refunded", "void"] as const;

/** `value` when it is one of the list's statuses, else "" (all). */
function knownStatus(value: string | null, allowed: readonly string[]): string {
  return value && allowed.includes(value) ? value : "";
}

function PaymentsTab() {
  const navigate = useNavigate();
  const { can } = useAdminAuth();
  const canRefund = can("commerce:write");
  const [q, setQ] = useState("");
  // A dashboard alert links here with the status it counts.
  const [params] = useSearchParams();
  const [status, setStatus] = useState(() => knownStatus(params.get("status"), PAYMENT_STATUSES));
  const [provider, setProvider] = useState(() => knownStatus(params.get("provider"), PAYMENT_PROVIDERS));
  const [page, setPage] = useState(1);
  const [refunding, setRefunding] = useState<AdminPaymentRow | null>(null);
  const pageSize = 25;

  const query = useQuery({
    queryKey: ["admin", "payments", { q, status, provider, page }],
    queryFn: () =>
      adminApi.listPayments({
        q: q || undefined,
        status: status || undefined,
        provider: provider || undefined,
        page,
        page_size: pageSize,
      }),
  });

  const columns: Column<AdminPaymentRow>[] = [
    {
      key: "payment",
      header: "결제",
      render: (p) => <div className="hgadm-cell-main">{p.user_email ?? "(탈퇴한 사용자)"}</div>,
    },
    {
      key: "amount",
      header: "금액",
      numeric: true,
      render: (p) => (
        <div>
          <div className="hgadm-cell-main">{formatMoney(p.amount_cents, p.currency)}</div>
          {p.refunded_amount_cents > 0 && (
            <div className="hgadm-cell-sub">환불 {formatMoney(p.refunded_amount_cents, p.currency)}</div>
          )}
        </div>
      ),
    },
    { key: "provider", header: "결제사", render: (p) => codeLabel(PAYMENT_PROVIDER_LABEL, p.provider) },
    {
      key: "status",
      header: "상태",
      render: (p) => (
        <div>
          <Badge tone={statusTone(p.status)}>{statusLabel(p.status)}</Badge>
          {p.pending_refund && (
            <div className="hgadm-cell-sub">
              환불 {pendingRefundLabel(p.pending_refund.status)} ·{" "}
              {formatMoney(p.pending_refund.amount_cents, p.pending_refund.currency)}
            </div>
          )}
          {p.failure_class && (
            // The provider's own words stay in the tooltip: they are for a developer, not the operator.
            <div className="hgadm-cell-sub" title={p.failure_reason ?? undefined}>
              {codeLabel(PAYMENT_FAILURE_LABEL, p.failure_class)}
            </div>
          )}
        </div>
      ),
    },
    { key: "paid", header: "결제일", render: (p) => <Timestamp at={p.paid_at ?? p.created_at} /> },
  ];
  if (canRefund) {
    columns.push({
      key: "actions",
      header: "",
      render: (p) =>
        p.pending_refund ? (
          <Button
            size="sm"
            variant="secondary"
            onClick={(e) => {
              // The row itself opens the member.
              e.stopPropagation();
              setRefunding(p);
            }}
          >
            환불 확인
          </Button>
        ) : p.status === "succeeded" && refundableCents(p) > 0 ? (
          <Button
            size="sm"
            variant="danger-soft"
            onClick={(e) => {
              // The row itself opens the member.
              e.stopPropagation();
              setRefunding(p);
            }}
          >
            환불
          </Button>
        ) : null,
    });
  }

  return (
    <div className="hgadm-card">
      {refunding && (
        <RefundDialog
          // The row as the server now has it: a refund left unresolved shows up
          // here once the list reloads, whatever this dialog remembered.
          payment={query.data?.items.find((p) => p.payment_id === refunding.payment_id) ?? refunding}
          onClose={() => setRefunding(null)}
        />
      )}
      <div className="hgadm-toolbar">
        <SearchBox
          value={q}
          placeholder="이메일·결제 ID·사용자 ID 검색"
          limit={SEARCH_MAX_LENGTH}
          onSearch={(next) => {
            setQ(next);
            setPage(1);
          }}
        />
        <Select
          value={status}
          onChange={(e) => {
            setStatus(e.target.value);
            setPage(1);
          }}
        >
          <option value="">상태: 전체</option>
          {PAYMENT_STATUSES.map((s) => (
            <option key={s} value={s}>
              {statusLabel(s)}
            </option>
          ))}
        </Select>
        <Select
          value={provider}
          aria-label="결제사"
          onChange={(e) => {
            setProvider(e.target.value);
            setPage(1);
          }}
        >
          <option value="">결제사: 전체</option>
          {PAYMENT_PROVIDERS.map((p) => (
            <option key={p} value={p}>
              {codeLabel(PAYMENT_PROVIDER_LABEL, p)}
            </option>
          ))}
        </Select>
      </div>
      {query.isPending ? (
        <LoadingState />
      ) : query.isError ? (
        <ErrorState message={errorMessage(query.error)} onRetry={() => void query.refetch()} />
      ) : (
        <>
          <DataTable
            columns={columns}
            rows={query.data.items}
            rowKey={(p) => p.payment_id}
            onRowClick={(p) => p.user_id && navigate(`/users/${p.user_id}`)}
            empty="결제 내역이 없습니다."
          />
          <Pagination
            page={query.data.page}
            pageSize={query.data.page_size}
            total={query.data.total}
            onPageChange={setPage}
          />
        </>
      )}
    </div>
  );
}

function InvoicesTab() {
  const navigate = useNavigate();
  const { can } = useAdminAuth();
  const canRetry = can("commerce:write");
  const [q, setQ] = useState("");
  // A dashboard alert links here with the status it counts.
  const [params] = useSearchParams();
  const [status, setStatus] = useState(() => knownStatus(params.get("status"), INVOICE_STATUSES));
  const [page, setPage] = useState(1);
  const [retrying, setRetrying] = useState<AdminInvoiceRow | null>(null);
  const pageSize = 25;

  const query = useQuery({
    queryKey: ["admin", "invoices", { q, status, page }],
    queryFn: () =>
      adminApi.listInvoices({
        q: q || undefined,
        status: status || undefined,
        page,
        page_size: pageSize,
      }),
  });

  const columns: Column<AdminInvoiceRow>[] = [
    {
      key: "invoice",
      header: "청구서",
      render: (inv) => <div className="hgadm-cell-main">{inv.user_email ?? "(탈퇴한 사용자)"}</div>,
    },
    { key: "plan", header: "요금제", render: (inv) => inv.plan_name },
    {
      key: "amount",
      header: "금액",
      numeric: true,
      render: (inv) => (
        <div>
          <div className="hgadm-cell-main">{formatMoney(inv.total_cents, inv.currency)}</div>
          {inv.discount_cents > 0 && (
            <div className="hgadm-cell-sub">
              할인 {formatMoney(inv.discount_cents, inv.currency)}
              {inv.coupon_code ? ` (${inv.coupon_code})` : ""}
            </div>
          )}
          {inv.refunded_cents > 0 && (
            <div className="hgadm-cell-sub">환불 {formatMoney(inv.refunded_cents, inv.currency)}</div>
          )}
        </div>
      ),
    },
    {
      key: "status",
      header: "상태",
      render: (inv) => <Badge tone={statusTone(inv.status)}>{statusLabel(inv.status)}</Badge>,
    },
    { key: "paid", header: "결제일", render: (inv) => <Timestamp at={inv.paid_at} /> },
    { key: "created", header: "생성일", render: (inv) => <Timestamp at={inv.created_at} /> },
  ];
  if (canRetry) {
    columns.push({
      key: "actions",
      header: "",
      render: (inv) =>
        inv.status === "open" ? (
          <Button
            size="sm"
            variant="secondary"
            onClick={(e) => {
              // The row itself opens the member.
              e.stopPropagation();
              setRetrying(inv);
            }}
          >
            결제 재시도
          </Button>
        ) : null,
    });
  }

  return (
    <div className="hgadm-card">
      {retrying && <RetryDialog invoice={retrying} onClose={() => setRetrying(null)} />}
      <div className="hgadm-toolbar">
        <SearchBox
          value={q}
          placeholder="이메일·청구서 ID·사용자 ID 검색"
          limit={SEARCH_MAX_LENGTH}
          onSearch={(next) => {
            setQ(next);
            setPage(1);
          }}
        />
        <Select
          value={status}
          onChange={(e) => {
            setStatus(e.target.value);
            setPage(1);
          }}
        >
          <option value="">상태: 전체</option>
          {INVOICE_STATUSES.map((s) => (
            <option key={s} value={s}>
              {statusLabel(s)}
            </option>
          ))}
        </Select>
      </div>
      {query.isPending ? (
        <LoadingState />
      ) : query.isError ? (
        <ErrorState message={errorMessage(query.error)} onRetry={() => void query.refetch()} />
      ) : (
        <>
          <DataTable
            columns={columns}
            rows={query.data.items}
            rowKey={(inv) => inv.invoice_id}
            onRowClick={(inv) => inv.user_id && navigate(`/users/${inv.user_id}`)}
            empty="청구서가 없습니다."
          />
          <Pagination
            page={query.data.page}
            pageSize={query.data.page_size}
            total={query.data.total}
            onPageChange={setPage}
          />
        </>
      )}
    </div>
  );
}
