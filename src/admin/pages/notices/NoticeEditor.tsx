import { useState } from "react";
import { Button, ConfirmDialog, Field, Input, Modal, Textarea } from "../../components/kit";
import { useDirtyBaseline, useGuardedClose } from "../../hooks/useUnsavedChangesGuard";
import {
  NOTICE_LANGUAGE_LABEL,
  clearedLocales,
  draftTranslations,
  fieldError,
  languageStates,
  type NoticeDraft,
} from "./draft";
import { anyOverLimit } from "../../lib/textLimit";

/** The API's limit on a notice title (NoticeTranslationInput.title); the body has none. */
const TITLE_MAX_LENGTH = 200;

/** What counts as an edit: the text as it would be saved (trimmed), pinning and publishing. */
function editedFields(d: NoticeDraft) {
  return {
    ko_title: d.ko_title.trim(),
    ko_body: d.ko_body.trim(),
    en_title: d.en_title.trim(),
    en_body: d.en_body.trim(),
    pinned: d.pinned,
    published: d.published,
  };
}

/**
 * Writing or editing a notice in Korean and English.
 *
 * Edits are kept safe until saved: closing the modal (backdrop, Escape, 취소,
 * ✕), a route change and a tab close all ask first while the draft differs
 * from what it opened with. A failed save leaves the draft — and the guard —
 * in place.
 *
 * The draft is the editor's own state (mounted while open, from `initial`),
 * so a keystroke re-renders the modal and not the page's list behind it.
 */
export function NoticeEditor({
  initial,
  editing,
  saving,
  onClose,
  onSave,
}: {
  initial: NoticeDraft;
  editing: boolean;
  saving: boolean;
  onClose: () => void;
  onSave: (draft: NoticeDraft) => void;
}) {
  const [draft, setDraft] = useState(initial);
  const { dirty } = useDirtyBaseline(draft, { normalise: editedFields });
  const guard = useGuardedClose(dirty, onClose);
  const close = guard.requestClose;
  const patch = (changes: Partial<NoticeDraft>) => setDraft((d) => ({ ...d, ...changes }));
  // At least one language fully written, and none half-filled: a half-filled
  // language blocks the save (its short field says why) rather than being
  // dropped — dropping it would delete the live translation it stands for.
  const valid =
    draftTranslations(draft).length > 0 &&
    !Object.values(languageStates(draft)).includes("partial") &&
    !anyOverLimit([
      [draft.ko_title, TITLE_MAX_LENGTH],
      [draft.en_title, TITLE_MAX_LENGTH],
    ]);
  // Languages this save deletes from the live notice: authored when the
  // editor opened, both fields emptied now. Named in a confirm, since a
  // deleted translation cannot be brought back.
  const initialStates = languageStates(initial);
  const removing = clearedLocales(draft).filter((locale) => initialStates[locale] === "complete");
  const [confirmingRemoval, setConfirmingRemoval] = useState(false);
  const save = () => (removing.length > 0 ? setConfirmingRemoval(true) : onSave(draft));
  const error = (locale: string, value: string) => fieldError(draft, locale, value);
  return (
    <>
      <Modal
        open
        title={editing ? "공지 수정" : "공지 작성"}
        size="lg"
        onClose={close}
        footer={
          <>
            <Button variant="ghost" onClick={close}>
              취소
            </Button>
            <Button variant="primary" loading={saving} disabled={!valid} onClick={save}>
              저장
            </Button>
          </>
        }
      >
        <div>
          <div className="hgadm-grid-2">
            <div>
              <Field label="제목 (한국어)" required error={error("ko", draft.ko_title)}>
                <Input
                  value={draft.ko_title}
                  limit={TITLE_MAX_LENGTH}
                  onChange={(e) => patch({ ko_title: e.target.value })}
                />
              </Field>
              <Field label="본문 (한국어)" required error={error("ko", draft.ko_body)}>
                <Textarea rows={7} value={draft.ko_body} onChange={(e) => patch({ ko_body: e.target.value })} />
              </Field>
            </div>
            <div>
              <Field label="제목 (영어)" error={error("en", draft.en_title)}>
                <Input
                  value={draft.en_title}
                  limit={TITLE_MAX_LENGTH}
                  onChange={(e) => patch({ en_title: e.target.value })}
                />
              </Field>
              <Field label="본문 (영어)" error={error("en", draft.en_body)}>
                <Textarea rows={7} value={draft.en_body} onChange={(e) => patch({ en_body: e.target.value })} />
              </Field>
            </div>
          </div>
          <div className="hgadm-row hgadm-row--wrap hgadm-row--spacious">
            <label className="hgadm-checkbox">
              <input type="checkbox" checked={draft.pinned} onChange={(e) => patch({ pinned: e.target.checked })} />
              상단 고정
            </label>
            <label className="hgadm-checkbox">
              <input
                type="checkbox"
                checked={draft.published}
                onChange={(e) => patch({ published: e.target.checked })}
              />
              저장과 동시에 게시
            </label>
          </div>
          {!editing && (
            <p className="hgadm-field__hint">새 공지는 목록의 맨 뒤에 놓여요. 순서는 목록에서 ↑ / ↓ 로 바꿔요.</p>
          )}
        </div>
      </Modal>
      <ConfirmDialog
        open={confirmingRemoval}
        title="번역을 삭제할까요?"
        message={`${removing.map((l) => NOTICE_LANGUAGE_LABEL[l] ?? l).join(", ")} 제목과 본문을 모두 비웠어요. 저장하면 앱에서 이 공지의 해당 언어 번역이 삭제되고 되돌릴 수 없어요.`}
        danger
        confirmLabel="삭제하고 저장"
        onConfirm={() => {
          setConfirmingRemoval(false);
          onSave(draft);
        }}
        onCancel={() => setConfirmingRemoval(false)}
      />
      {guard.dialog}
    </>
  );
}
