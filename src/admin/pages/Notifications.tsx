import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { CheckCircle2 } from "lucide-react";
import { adminApi } from "../api";
import { errorMessage } from "../../lib/http";
import { randomUuid } from "../../lib/uuid";
import { useToast } from "../../hooks/toast";
import { Button, ConfirmDialog, Field, Input, Textarea } from "../components/kit";
import { useUnsavedChangesGuard } from "../hooks/useUnsavedChangesGuard";
import { anyOverLimit } from "../lib/textLimit";

type Kind = "push" | "notice" | "announcement";

/** A marketing push that reached no device: none eligible, or a fan-out the server logged as failed. */
const PUSH_REACHED_NONE =
  "푸시를 받은 기기가 없어요. 대상 기기가 없거나 발송 중 오류가 났을 수 있어요. 개발팀에 서버 로그 확인을 요청하세요.";

/** The API's limits, in code points (MarketingPushRequest / BroadcastRequest). */
const LIMIT = { title: 200, body: 1000, deepLink: 500, imageUrl: 500, dedupKey: 120 } as const;

const KINDS: { key: Kind; title: string; desc: string; confirm: string }[] = [
  {
    key: "push",
    title: "마케팅 푸시",
    desc: "마케팅 수신에 동의하고 푸시가 켜진 모든 기기에 푸시 알림을 보냅니다(방해 금지 시간대인 사용자는 건너뛰고 나중에 보내지 않습니다). 알림함에는 남지 않습니다.",
    confirm: "마케팅 수신 동의자 전체에게 푸시가 발송됩니다. 진행할까요?",
  },
  {
    key: "notice",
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

export function NotificationsPage() {
  const toast = useToast();
  const [kind, setKind] = useState<Kind>("push");
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [deepLink, setDeepLink] = useState("");
  const [imageUrl, setImageUrl] = useState("");
  const [dedupKey, setDedupKey] = useState("");
  // The campaign key sent when none is typed. A broadcast commits user by
  // user as it goes, so a send that failed partway is re-sent under the same
  // key: users already reached are skipped. Renewed only after a success or
  // a switch of kind (the key is per campaign, not per screen).
  const [autoKey, setAutoKey] = useState(() => randomUuid());
  // A marketing push has no campaign key: after a failure, part of the
  // audience may already have it, which the confirm then says.
  const [pushFailed, setPushFailed] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [lastResult, setLastResult] = useState<string | null>(null);

  const meta = KINDS.find((k) => k.key === kind)!;
  // Only the fields this kind sends count: the image is push-only and the
  // campaign key is in-app only.
  const tooLong = anyOverLimit([
    [title, LIMIT.title],
    [body, LIMIT.body],
    [deepLink, LIMIT.deepLink],
    [kind === "push" ? imageUrl : "", LIMIT.imageUrl],
    [kind !== "push" ? dedupKey : "", LIMIT.dedupKey],
  ]);
  // A draft that was typed but not sent is lost on the way out: ask first.
  // A send that succeeds clears every field, which releases the guard.
  const guard = useUnsavedChangesGuard([title, body, deepLink, imageUrl, dedupKey].some((v) => v.trim() !== ""));

  function switchKind(next: Kind) {
    if (next === kind) return;
    setKind(next);
    setAutoKey(randomUuid());
  }

  // The kind is a mutation variable, so a tab switch during a send does not
  // relabel the result or the failure of the send already in flight.
  const send = useMutation({
    mutationFn: async (kind: Kind) => {
      if (kind === "push") {
        return adminApi.sendMarketingPush({
          title,
          body: body || undefined,
          image_url: imageUrl || undefined,
          deep_link: deepLink || undefined,
        });
      }
      const payload = {
        title,
        body: body || undefined,
        deep_link: deepLink || undefined,
        dedup_key: dedupKey.trim() || autoKey,
      };
      return kind === "notice" ? adminApi.sendMarketingNotice(payload) : adminApi.sendAnnouncement(payload);
    },
    onSuccess: (result, kind) => {
      const count = "sent_count" in result ? result.sent_count : (result as { created: number }).created;
      if (kind === "push" && count === 0) {
        // The push endpoint answers 200 with 0 when its fan-out failed (it
        // only logs the error, and part of the audience may have it). Not a
        // completed send: the draft stays for a retry, and the confirm says
        // a retry may reach some devices twice, as after an error.
        setConfirming(false);
        setPushFailed(true);
        setLastResult(null);
        toast.error(PUSH_REACHED_NONE);
        return;
      }
      setLastResult(
        kind === "push"
          ? `푸시를 ${count.toLocaleString()}개 기기에 발송했어요.`
          : count === 0
            ? "새로 기록된 알림함이 없어요. 같은 캠페인 키로 이미 받은 사용자이거나 대상 사용자가 없어요."
            : `${count.toLocaleString()}명의 알림함에 기록했어요.`,
      );
      setConfirming(false);
      setTitle("");
      setBody("");
      setDeepLink("");
      setImageUrl("");
      setDedupKey("");
      setAutoKey(randomUuid());
      setPushFailed(false);
      toast.success("발송이 완료되었어요.");
    },
    onError: (e, kind) => {
      setConfirming(false);
      if (kind === "push") setPushFailed(true);
      toast.error(errorMessage(e));
    },
  });

  return (
    <div>
      <div className="hgadm-page-head">
        <div>
          <h1>알림 발송</h1>
          <div className="hgadm-page-head__desc">
            대량 발송은 되돌릴 수 없습니다. 발송 전 내용과 대상을 반드시 확인하세요. 모든 발송은 관리자 활동 내역에
            기록됩니다.
          </div>
        </div>
      </div>

      <div className="hgadm-tabs">
        {KINDS.map((k) => (
          <button
            key={k.key}
            className={`hgadm-tab ${kind === k.key ? "active" : ""}`}
            onClick={() => switchKind(k.key)}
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
              <Input value={title} limit={LIMIT.title} onChange={(e) => setTitle(e.target.value)} />
            </Field>
            <Field label="본문">
              <Textarea rows={4} value={body} limit={LIMIT.body} onChange={(e) => setBody(e.target.value)} />
            </Field>
            <Field label="이동 링크" hint="알림을 눌렀을 때 이동할 앱 내 경로 (예: /subscription)">
              <Input value={deepLink} limit={LIMIT.deepLink} onChange={(e) => setDeepLink(e.target.value)} />
            </Field>
            {kind === "push" && (
              <Field label="이미지 URL" hint="푸시 미리보기 이미지 (선택)">
                <Input value={imageUrl} limit={LIMIT.imageUrl} onChange={(e) => setImageUrl(e.target.value)} />
              </Field>
            )}
            {kind !== "push" && (
              <Field
                label="캠페인 키 (dedup_key)"
                hint="비워 두면 자동 키를 씁니다. 같은 키로 재발송하면(실패 후 재시도 포함) 이미 받은 사용자는 중복 수신하지 않습니다."
              >
                <Input value={dedupKey} limit={LIMIT.dedupKey} onChange={(e) => setDedupKey(e.target.value)} />
              </Field>
            )}
            <Button variant="primary" size="lg" disabled={!title.trim() || tooLong} onClick={() => setConfirming(true)}>
              발송하기
            </Button>
            {lastResult && (
              <p className="hgadm-row hgadm-success-line hgadm-text-md hgadm-mt-12">
                <CheckCircle2 className="hgadm-shrink-0" size={16} strokeWidth={2} />
                {lastResult}
              </p>
            )}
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

      <ConfirmDialog
        open={confirming}
        title={`${meta.title} 발송`}
        message={
          <div>
            <p className="hgadm-mt-0">{meta.confirm}</p>
            {kind === "push" && pushFailed && (
              <p className="hgadm-mt-0">
                직전 발송이 실패했어요. 일부 기기에는 이미 발송됐을 수 있으며, 다시 보내면 중복으로 받게 됩니다.
              </p>
            )}
            <div className="hgadm-json hgadm-scroll-140">
              <strong>{title}</strong>
              {body ? `\n${body}` : ""}
            </div>
          </div>
        }
        danger
        confirmLabel="발송"
        loading={send.isPending}
        onConfirm={() => send.mutate(kind)}
        onCancel={() => setConfirming(false)}
      />
      {guard.dialog}
    </div>
  );
}
