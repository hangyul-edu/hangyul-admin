import { useState } from "react";
import type { ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Globe2, Info, Languages, Smartphone } from "lucide-react";
import { adminApi } from "../api";
import { useAdminAuth } from "../auth";
import { errorMessage } from "../../lib/http";
import { useToast, useToastError } from "../../hooks/toast";
import { Button, Dl, ErrorState, Field, Input, LoadingState } from "../components/kit";
import { useUnsavedChangesGuard } from "../hooks/useUnsavedChangesGuard";
import { formatDateTime } from "../lib/format";
import { personNameWithEmail } from "../lib/adminIdentity";
import { validateReminderTime } from "../lib/reminderTime";

type DailyReminderSettingsData = Awaited<ReturnType<typeof adminApi.getDailyReminder>>;

/** Matches the server's default; the reminder uses it until an admin changes it. */
const DEFAULT_TIME = "19:00";

const QUERY_KEY = ["admin", "notification-settings", "daily-reminder"];

export function NotificationSettingsPage() {
  const toast = useToast();
  const toastError = useToastError();
  const qc = useQueryClient();
  const { can } = useAdminAuth();
  const canEdit = can("ops:write");

  const query = useQuery({ queryKey: QUERY_KEY, queryFn: adminApi.getDailyReminder });

  // What the admin typed; null until they edit. The box shows the server's
  // value until then, and again after a save, but never over an edit in
  // progress — a background refetch must not eat what the admin is typing.
  const [draft, setDraft] = useState<string | null>(null);
  const saved = query.data?.daily_reminder_time ?? "";
  const touched = draft !== null;
  const time = draft ?? saved;

  const error = touched ? validateReminderTime(time) : null;
  const dirty = touched && time !== saved;
  // A changed time that was not saved is lost on the way out: ask first.
  const guard = useUnsavedChangesGuard(dirty);

  const save = useMutation({
    mutationFn: () => adminApi.updateDailyReminder({ daily_reminder_time: time }),
    onSuccess: (result) => {
      qc.setQueryData(QUERY_KEY, result);
      setDraft(null);
      toast.success(`발송 시각을 ${result.daily_reminder_time}으로 변경했어요.`);
    },
    onError: toastError,
  });

  return (
    <div>
      <div className="hgadm-page-head">
        <div>
          <h1>알림 설정</h1>
          <div className="hgadm-page-head__desc">
            매일 발송되는 학습 알림의 발송 시각을 관리합니다. 사용자가 직접 바꿀 수 있는 값이 아니라, 관리자가 전체
            사용자에게 적용하는 설정입니다.
          </div>
        </div>
      </div>

      <div className="hgadm-grid-2">
        <div className="hgadm-card">
          <div className="hgadm-card__head">
            <div className="hgadm-card__title">일일 학습 알림</div>
          </div>
          <div className="hgadm-card__body">
            {query.isPending ? (
              <LoadingState label="설정을 불러오는 중…" />
            ) : query.isError ? (
              <ErrorState message={errorMessage(query.error)} onRetry={() => void query.refetch()} />
            ) : (
              <>
                <div className="hgadm-note hgadm-note--boxed hgadm-mb-16">
                  <Globe2 className="hgadm-note__icon" size={16} strokeWidth={2} />
                  <div className="hgadm-note__text">
                    <strong>전체 공통 설정입니다.</strong> 여기서 바꾼 시각은 학습 알림을 켜 둔 모든 사용자에게 즉시
                    적용됩니다. 사용자별로 다른 시각을 지정할 수는 없습니다.
                  </div>
                </div>

                <Field label="발송 시각" required error={error} hint={`24시간제 HH:MM 형식 (기본값 ${DEFAULT_TIME})`}>
                  <Input
                    className="hgadm-w-md hgadm-tabular"
                    value={time}
                    onChange={(e) => setDraft(e.target.value)}
                    disabled={!canEdit || save.isPending}
                    // No maxLength: it would silently cut a paste such as "19:300"
                    // to a valid-looking "19:30". The HH:MM rule rejects it instead.
                    inputMode="numeric"
                    placeholder={DEFAULT_TIME}
                    aria-label="발송 시각"
                    aria-invalid={error ? true : undefined}
                  />
                </Field>

                {canEdit ? (
                  <div className="hgadm-row hgadm-mt-4">
                    <Button
                      variant="primary"
                      loading={save.isPending}
                      disabled={!dirty || error !== null}
                      onClick={() => save.mutate()}
                    >
                      저장
                    </Button>
                    <Button
                      variant="ghost"
                      disabled={save.isPending || time === DEFAULT_TIME}
                      onClick={() => setDraft(DEFAULT_TIME)}
                    >
                      기본값({DEFAULT_TIME})으로
                    </Button>
                    {dirty && !error && (
                      <span className="hgadm-muted hgadm-text-xs">저장하지 않은 변경사항이 있습니다.</span>
                    )}
                  </div>
                ) : (
                  <p className="hgadm-muted hgadm-text-sm hgadm-mt-4">
                    변경하려면 <code>ops:write</code> 권한이 필요합니다. 현재 계정은 조회만 가능합니다.
                  </p>
                )}

                <div className="hgadm-mt-20">
                  <Dl
                    items={[
                      ["현재 적용 값", <strong key="v">{saved}</strong>],
                      [
                        "마지막 변경",
                        query.data?.updated_at ? formatDateTime(query.data.updated_at) : "변경 이력 없음 (기본값)",
                      ],
                      ["변경한 관리자", <ChangedBy key="by" settings={query.data} />],
                    ]}
                  />
                </div>
              </>
            )}
          </div>
        </div>

        <div className="hgadm-card">
          <div className="hgadm-card__head">
            <div className="hgadm-card__title">발송 시각이 정해지는 방식</div>
          </div>
          <div className="hgadm-card__body">
            <NoteRow icon={<Smartphone size={16} strokeWidth={2} />} title="기준은 앱이 동기화한 기기 시간대">
              위 시각은 UTC 절대 시각이 아니라 <strong>각 사용자의 현지 시각</strong>입니다. 현지 시각의 기준은 앱이
              동기화한 <strong>사용자 기기의 시간대</strong>이며, 휴대폰 번호의 국가나 앱 언어 설정은 사용하지 않습니다.
            </NoteRow>
            <NoteRow icon={<Info size={16} strokeWidth={2} />} title="예시">
              <span className="hgadm-cell-mono">{saved || DEFAULT_TIME}</span> 설정 시 한국에 있는 사용자는 한국 시간,
              프랑스로 여행 중인 사용자는 프랑스 시간 기준으로 같은 시각에 받습니다. 아직 기기 시간대가 동기화되지 않은
              사용자는 UTC 기준으로 발송됩니다.
            </NoteRow>
            <NoteRow icon={<Languages size={16} strokeWidth={2} />} title="언어는 별개">
              알림 <strong>문구</strong>는 각 사용자의 앱 언어를 따릅니다. 언어를 영어로 바꿔도 발송 시각은 바뀌지
              않습니다.
            </NoteRow>
            <p className="hgadm-muted hgadm-text-xs hgadm-mb-0">
              학습 알림을 끈 사용자와 그날 학습 목표를 이미 채운 사용자에게는 발송되지 않습니다.
            </p>
          </div>
        </div>
      </div>
      {guard.dialog}
    </div>
  );
}

/**
 * Who last changed the time: the admin's name (or email), as everywhere in the
 * portal. An account the API could not name is shown by its id, the only thing
 * left to look it up by; nobody at all while the default is in force.
 */
function ChangedBy({ settings }: { settings: DailyReminderSettingsData | undefined }) {
  if (!settings?.updated_by_admin_id) return <>—</>;
  const person = { name: settings.updated_by_admin_name, email: settings.updated_by_admin_email };
  if (!person.name?.trim() && !person.email?.trim()) {
    return <span className="hgadm-cell-mono">{settings.updated_by_admin_id}</span>;
  }
  return <>{personNameWithEmail(person)}</>;
}

function NoteRow({ icon, title, children }: { icon: ReactNode; title: string; children: ReactNode }) {
  return (
    <div className="hgadm-row hgadm-note hgadm-mb-16">
      <span className="hgadm-note__icon" aria-hidden>
        {icon}
      </span>
      <div>
        <div className="hgadm-fw-700 hgadm-text-md hgadm-mb-4">{title}</div>
        <div className="hgadm-note__text">{children}</div>
      </div>
    </div>
  );
}
