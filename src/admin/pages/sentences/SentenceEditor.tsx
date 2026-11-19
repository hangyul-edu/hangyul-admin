import { CONVERSATION_LEVELS } from "../../../lib/levels";
import { Button, Field, Input, Modal, Select, Textarea } from "../../components/kit";
import { useDirtyBaseline, useGuardedClose } from "../../hooks/useUnsavedChangesGuard";
import { useTopicNames } from "../../lib/topicNames";
import { overLimit, textLength } from "../../lib/textLimit";
import { BlankRepair } from "./BlankRepair";
import { tooManyBlanks, tooManyBlanksMessage } from "./blanks";
import { SENTENCE_LIMIT, blanksStale, removeBlanks, repairBlanks, sentenceTooLong, type SentenceDraft } from "./draft";

interface SentenceEditorProps {
  draft: SentenceDraft | null;
  setDraft: (draft: SentenceDraft | null) => void;
  editing: boolean;
  saving: boolean;
  onSave: (draft: SentenceDraft) => void;
}

/** Creating or editing a sentence. */
export function SentenceEditor(props: SentenceEditorProps) {
  // Mounted only while open: the unsaved-changes guard compares against the
  // sentence as the editor opened on it.
  return props.draft ? <OpenSentenceEditor {...props} draft={props.draft} /> : null;
}

function OpenSentenceEditor({
  draft,
  setDraft,
  editing,
  saving,
  onSave,
}: SentenceEditorProps & { draft: SentenceDraft }) {
  const { topicName, isNamed } = useTopicNames();
  const { dirty } = useDirtyBaseline(draft);
  const guard = useGuardedClose(dirty, () => setDraft(null));
  const patch = (changes: Partial<SentenceDraft>) => setDraft({ ...draft, ...changes });
  const topic = draft.topic.trim();
  const blanks = draft.blanks ?? [];
  const stale = blanksStale(draft);
  const repair = editing && blanks.length > 0 && (
    <BlankRepair
      key={JSON.stringify(blanks)}
      korean={draft.korean}
      blanks={blanks}
      message={
        stale
          ? `${tooManyBlanks(blanks) ? tooManyBlanksMessage(blanks.length) : "이 문장의 빈칸이 문장과 맞지 않아요."} 그대로 두어도 다른 내용은 저장돼요.`
          : null
      }
      onApply={(placed) => setDraft(repairBlanks(draft, placed))}
      onRemove={() => setDraft(removeBlanks(draft))}
    />
  );
  return (
    <>
      <Modal
        open
        title={editing ? "문장 수정" : "문장 추가"}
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
              disabled={!draft.korean.trim() || !draft.translation.trim() || sentenceTooLong(draft)}
              onClick={() => onSave(draft)}
            >
              저장
            </Button>
          </>
        }
      >
        <div>
          <Field
            label="한국어 문장"
            required
            hint={
              draft.blanked
                ? "빈칸이 있는 문장은 원문을 바꾸면 빈칸 위치가 어긋나므로 여기서 수정할 수 없습니다. 빈칸을 지우면 고칠 수 있어요."
                : undefined
            }
          >
            <Textarea
              rows={2}
              value={draft.korean}
              limit={SENTENCE_LIMIT.korean}
              limitTrimmed
              readOnly={draft.blanked}
              onChange={(e) => patch({ korean: e.target.value })}
            />
          </Field>
          {draft.strayDisplay && (
            <p className="hgadm-field__hint" role="note" aria-label="빈칸 없는 보이는 문장">
              빈칸 없이 저장된 보이는 문장(display_text) “{draft.display_text}”이 있어요. 빈칸이 없는 문장은 학습 앱에서
              이 값 대신 한국어 문장을 그대로 보여 줘요. 저장하면 이 값은 지워져요.
            </p>
          )}
          {stale
            ? repair
            : repair && (
                <details className="hgadm-cpc__more">
                  <summary>빈칸 고치기·지우기</summary>
                  {repair}
                </details>
              )}
          {draft.blanksEdited && <p className="hgadm-field__hint">바꾼 빈칸은 저장해야 반영돼요.</p>}
          {draft.blanksEdited && overLimit(draft.display_text, SENTENCE_LIMIT.display_text) && (
            <p className="hgadm-field__error" role="alert">
              빈칸을 표시한 문장이 {SENTENCE_LIMIT.display_text}자를 넘어요 (지금 {textLength(draft.display_text)}자).
              문장을 줄이거나 빈칸을 바꿔 주세요.
            </p>
          )}
          <Field label="번역 (영어)" required>
            <Textarea
              rows={2}
              value={draft.translation}
              limit={SENTENCE_LIMIT.translation}
              limitTrimmed
              onChange={(e) => patch({ translation: e.target.value })}
            />
          </Field>
          <Field label="로마자 표기">
            <Input
              value={draft.romanization}
              limit={SENTENCE_LIMIT.romanization}
              limitTrimmed
              onChange={(e) => patch({ romanization: e.target.value })}
            />
          </Field>
          <div className="hgadm-form-grid">
            <Field
              label="주제"
              hint={
                topic
                  ? isNamed(topic)
                    ? topicName(topic)
                    : "새 주제 — 커리큘럼에 이름이 없어 코드로 표시돼요"
                  : "영문 코드 (예: cafe, travel)"
              }
            >
              <Input
                value={draft.topic}
                limit={SENTENCE_LIMIT.topic}
                limitTrimmed
                onChange={(e) => patch({ topic: e.target.value })}
                placeholder="cafe, travel …"
              />
            </Field>
            <Field label="레벨" required>
              <Select value={draft.level} onChange={(e) => patch({ level: e.target.value })}>
                {CONVERSATION_LEVELS.map((l) => (
                  <option key={l} value={l}>
                    레벨 {l}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
          <Field label="문법 포인트" hint="쉼표로 구분">
            <Input
              value={draft.grammar_points}
              onChange={(e) => patch({ grammar_points: e.target.value })}
              placeholder="-습니다, -고 싶다"
            />
          </Field>
        </div>
      </Modal>
      {guard.dialog}
    </>
  );
}
