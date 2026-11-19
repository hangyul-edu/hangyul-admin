import { useState } from "react";
import { Button, ConfirmDialog, Field, Input, Modal, Select, Textarea } from "../../components/kit";
import { useDirtyBaseline, useGuardedClose } from "../../hooks/useUnsavedChangesGuard";
import {
  AUTHORING_LANGUAGES,
  CATEGORIES,
  LANGUAGE_LABEL,
  completedLocales,
  fieldError,
  isCleared,
  languageState,
  partialLocales,
  type FaqDraft,
  type FaqText,
} from "./draft";
import { overLimit } from "../../lib/textLimit";

/** The API's limit on a question (FaqTranslationInput.question); the answer has none. */
const QUESTION_MAX_LENGTH = 300;

/** What counts as an edit: each language's text as it would be saved (trimmed), the category, publishing. */
function editedFields(d: FaqDraft) {
  return {
    category: d.category,
    published: d.published,
    text: Object.fromEntries(
      Object.entries(d.text).map(([code, t]) => [code, { question: t.question.trim(), answer: t.answer.trim() }]),
    ),
  };
}

/**
 * Creating or editing a FAQ, in every authoring language.
 *
 * Edits are kept safe until saved: closing the modal (backdrop, Escape, 취소,
 * ✕), a route change and a tab close all ask first while the draft differs
 * from what it opened with. A failed save leaves the draft — and the guard —
 * in place.
 *
 * The draft is the editor's own state (mounted while open, from `initial`),
 * so a keystroke re-renders the modal and not the page's list behind it.
 */
export function FaqEditor({
  initial,
  isNew,
  saving,
  onClose,
  onSave,
}: {
  initial: FaqDraft;
  isNew: boolean;
  saving: boolean;
  onClose: () => void;
  onSave: (draft: FaqDraft) => void;
}) {
  const [draft, setDraft] = useState(initial);
  const { dirty } = useDirtyBaseline(draft, { normalise: editedFields });
  const guard = useGuardedClose(dirty, onClose);
  const setText = (code: string, changes: Partial<FaqText>) =>
    setDraft((d) => {
      const current = d.text[code] ?? { question: "", answer: "" };
      return { ...d, text: { ...d.text, [code]: { ...current, ...changes } } };
    });
  // Languages this save deletes from the live FAQ: authored when the editor
  // opened, both fields emptied now. Named in a confirm, since a deleted
  // translation cannot be brought back.
  const removing = Object.keys(initial.text).filter(
    (code) => languageState(initial.text[code]) === "complete" && isCleared(draft, code),
  );
  const [confirmingRemoval, setConfirmingRemoval] = useState(false);
  const save = () => (removing.length > 0 ? setConfirmingRemoval(true) : onSave(draft));
  return (
    <>
      <Modal
        open
        title={isNew ? "FAQ 추가" : "FAQ 수정"}
        size="lg"
        onClose={guard.requestClose}
        footer={
          <>
            <Button variant="ghost" onClick={guard.requestClose}>
              취소
            </Button>
            <Button
              variant="primary"
              loading={saving}
              // At least one language must be fully filled in — the API rejects a
              // FAQ with no translations — and none half-filled: that blocks the
              // save (its short field says why) rather than being dropped, which
              // would delete the live translation it stands for.
              // A question over the API's limit blocks it too, shown on the field.
              disabled={
                completedLocales(draft).length === 0 ||
                partialLocales(draft).length > 0 ||
                AUTHORING_LANGUAGES.some(({ code }) => overLimit(draft.text[code]?.question, QUESTION_MAX_LENGTH))
              }
              onClick={save}
            >
              저장
            </Button>
          </>
        }
      >
        <div>
          <div className="hgadm-form-grid">
            <Field
              label="카테고리"
              required
              hint={isNew ? "새 FAQ는 카테고리의 맨 뒤에 놓여요. 순서는 목록에서 ↑ / ↓ 로 바꿔요." : undefined}
            >
              <Select value={draft.category} onChange={(e) => setDraft((d) => ({ ...d, category: e.target.value }))}>
                {CATEGORIES.map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
          {AUTHORING_LANGUAGES.map(({ code, nativeLabel }) => (
            <div key={code} className="hgadm-form-section">
              <div className="hgadm-form-section__title">{nativeLabel}</div>
              <Field
                label={`질문 (${nativeLabel})`}
                hint="2~300자"
                error={fieldError(draft.text[code], draft.text[code]?.question ?? "")}
              >
                <Input
                  value={draft.text[code]?.question ?? ""}
                  limit={QUESTION_MAX_LENGTH}
                  onChange={(e) => setText(code, { question: e.target.value })}
                />
              </Field>
              <Field
                label={`답변 (${nativeLabel})`}
                error={fieldError(draft.text[code], draft.text[code]?.answer ?? "")}
              >
                <Textarea
                  rows={5}
                  value={draft.text[code]?.answer ?? ""}
                  onChange={(e) => setText(code, { answer: e.target.value })}
                />
              </Field>
            </div>
          ))}
          <p className="hgadm-muted hgadm-text-xs hgadm-mt-0">
            한 언어만 입력해도 저장됩니다. 질문과 답변을 모두 비워 둔 언어의 사용자에게는 입력된 언어가 대신 보여집니다.
          </p>
          <label className="hgadm-checkbox">
            <input
              type="checkbox"
              checked={draft.published}
              onChange={(e) => setDraft((d) => ({ ...d, published: e.target.checked }))}
            />
            저장과 동시에 게시
          </label>
        </div>
      </Modal>
      <ConfirmDialog
        open={confirmingRemoval}
        title="번역을 삭제할까요?"
        message={`${removing.map((l) => LANGUAGE_LABEL[l] ?? l).join(", ")} 질문과 답변을 모두 비웠어요. 저장하면 앱에서 이 FAQ의 해당 언어 번역이 삭제되고 되돌릴 수 없어요.`}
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
