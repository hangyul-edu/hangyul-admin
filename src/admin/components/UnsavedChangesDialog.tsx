import type { ReactNode } from "react";
import { ConfirmDialog } from "./kit";

const UNSAVED_CHANGES_TITLE = "저장하지 않은 변경이 있습니다";

const UNSAVED_CHANGES_MESSAGE =
  "이동하면 입력한 내용이 사라집니다. 저장하려면 '계속 편집'을 누른 뒤 '저장'을 누르세요.";

export interface GuardWording {
  title?: string;
  message?: ReactNode;
  leaveLabel?: string;
  stayLabel?: string;
}

/** The one dialog every guard shows, so the question reads the same everywhere. */
export function UnsavedChangesDialog({
  open,
  wording,
  onStay,
  onLeave,
}: {
  open: boolean;
  wording: GuardWording;
  onStay: () => void;
  onLeave: () => void;
}) {
  return (
    <ConfirmDialog
      open={open}
      title={wording.title ?? UNSAVED_CHANGES_TITLE}
      message={wording.message ?? UNSAVED_CHANGES_MESSAGE}
      confirmLabel={wording.leaveLabel ?? "나가기"}
      cancelLabel={wording.stayLabel ?? "계속 편집"}
      danger
      onCancel={onStay}
      onConfirm={onLeave}
    />
  );
}
