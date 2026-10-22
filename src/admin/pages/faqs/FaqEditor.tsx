import { useState } from "react";
import { Button, Field, Input, Modal, Select, Textarea } from "../../components/kit";
import { useDirtyBaseline, useGuardedClose } from "../../hooks/useUnsavedChangesGuard";
import { AUTHORING_LANGUAGES, CATEGORIES, completedLocales, type FaqDraft, type FaqText } from "./draft";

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
              // FAQ with no translations, and a half-filled language.
              disabled={completedLocales(draft).length === 0}
              onClick={() => onSave(draft)}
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
              <Field label={`질문 (${nativeLabel})`} hint="2~300자">
                <Input
                  value={draft.text[code]?.question ?? ""}
                  maxLength={300}
                  onChange={(e) => setText(code, { question: e.target.value })}
                />
              </Field>
              <Field label={`답변 (${nativeLabel})`}>
                <Textarea
                  rows={5}
                  value={draft.text[code]?.answer ?? ""}
                  onChange={(e) => setText(code, { answer: e.target.value })}
                />
              </Field>
            </div>
          ))}
          <p className="hgadm-muted hgadm-text-xs hgadm-mt-0">
            한 언어만 입력해도 저장됩니다. 비워 둔 언어의 사용자에게는 입력된 언어가 대신 보여집니다.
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
      {guard.dialog}
    </>
  );
}
