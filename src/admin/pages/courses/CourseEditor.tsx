import { Button, Field, Modal, Select } from "../../components/kit";
import { useDirtyBaseline, useGuardedClose } from "../../hooks/useUnsavedChangesGuard";
import { ImageDropzone } from "../../components/ImageDropzone";
import { LanguageFields } from "../../components/LanguageFields";
import { languageTooLong } from "../../lib/catalogLanguages";
import { TRACKS } from "../../lib/tracks";
import type { CourseDraft } from "./useCourses";

/** The API's limit on the course title (AdminCourseCreate/AdminCourseUpdate.title), in code points. */
const TITLE_MAX_LENGTH = 200;

interface CourseEditorProps {
  draft: CourseDraft | null;
  setDraft: (draft: CourseDraft | null) => void;
  editing: boolean;
  saving: boolean;
  onSave: (draft: CourseDraft) => void;
}

/** Creating or editing a course: its track (fixed once created), text and cover. */
export function CourseEditor(props: CourseEditorProps) {
  // Mounted only while open, so its unsaved-changes guard (the page's one
  // route blocker) is not held while the series editor below is open.
  return props.draft ? <OpenCourseEditor {...props} draft={props.draft} /> : null;
}

function OpenCourseEditor({ draft, setDraft, editing, saving, onSave }: CourseEditorProps & { draft: CourseDraft }) {
  const { dirty } = useDirtyBaseline(draft);
  const guard = useGuardedClose(dirty, () => setDraft(null));
  return (
    <>
      <Modal
        open
        title={editing ? "코스 수정" : "코스 추가"}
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
              disabled={!draft.text.en.title.trim() || languageTooLong(draft.text, TITLE_MAX_LENGTH)}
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
              label="학습 분야"
              required
              hint={
                editing
                  ? "학습 분야는 변경할 수 없습니다."
                  : "새 코스는 이 학습 분야의 맨 뒤에 놓여요. 순서는 목록에서 ↑ / ↓ 로 바꿔요."
              }
            >
              <Select
                value={draft.track_id}
                disabled={editing}
                onChange={(e) => setDraft({ ...draft, track_id: e.target.value })}
              >
                {TRACKS.map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
          <LanguageFields
            noun="코스"
            titleLimit={TITLE_MAX_LENGTH}
            value={draft.text}
            onChange={(text) => setDraft({ ...draft, text })}
          />
          <Field label="대표 이미지" hint="JPEG/PNG/WebP, 최대 5MB">
            <div>
              {draft.cover_image_url && (
                <img
                  src={draft.cover_image_url}
                  alt="대표 이미지 미리보기"
                  className="hgadm-thumb hgadm-cover-preview"
                />
              )}
              <ImageDropzone
                replacing={!!draft.cover_image_url}
                onUploaded={(url) => setDraft({ ...draft, cover_image_url: url })}
              />
            </div>
          </Field>
        </div>
      </Modal>
      {guard.dialog}
    </>
  );
}
