import { useEffect, useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { useToast, useToastError } from "../../../hooks/toast";
import { Button, Field, Input } from "../../components/kit";
import { LISTENING_AUDIO_UPLOAD, limitMb, uploadProblem } from "../../lib/uploadLimits";

/** Sends the MP3 to wherever the question's audio lives; resolves to the stored question's new length. */
export type ListeningAudioUpload = (file: File) => Promise<{ audio_duration_ms: number }>;

/**
 * The listening passage's MP3. A question gets its audio once it is saved as
 * a listening question, so until then (`upload` null) the field only says
 * why (`notReady`). The server validates the file (a real, complete MP3) and
 * measures it; its answer fills in the audio length, and a rejected file's
 * reason is shown as is. A file over the server's size limit is refused here,
 * before it is sent; whether it is an MP3 is the server's call.
 *
 * `onBusyChange` tells the editor while a file is going up, so it can hold
 * its save until the length the server measured is in. `remove`, when given
 * and the question has a file, offers to delete it; `missing` warns that the
 * question has no file to play.
 */
export function ListeningAudioField({
  upload,
  notReady = "저장한 뒤 MP3를 올릴 수 있어요.",
  canWrite,
  onUploaded,
  onBusyChange,
  missing = false,
  remove,
  onRemoved,
}: {
  upload: ListeningAudioUpload | null;
  notReady?: string;
  canWrite: boolean;
  onUploaded: (durationMs: number) => void;
  onBusyChange?: (busy: boolean) => void;
  missing?: boolean;
  remove?: () => Promise<unknown>;
  onRemoved?: () => void;
}) {
  const toast = useToast();
  const toastError = useToastError();
  const [problem, setProblem] = useState<string | null>(null);
  const send = useMutation({
    mutationFn: (file: File) => (upload as ListeningAudioUpload)(file),
    onSuccess: (quiz) => {
      onUploaded(quiz.audio_duration_ms);
      toast.success("듣기 음원을 올렸어요.");
    },
    onError: toastError,
  });
  const drop = useMutation({
    mutationFn: () => (remove as () => Promise<unknown>)(),
    onSuccess: () => {
      onRemoved?.();
      toast.success("듣기 음원을 지웠어요.");
    },
    onError: toastError,
  });
  const busy = send.isPending || drop.isPending;
  useEffect(() => {
    onBusyChange?.(busy);
  }, [busy, onBusyChange]);
  // Hidden mid-upload (the material switched away from 듣기): the editor's save is not held by it.
  useEffect(() => () => onBusyChange?.(false), [onBusyChange]);

  const warning = missing ? "음원 파일이 없어요. 학습자에게 들려줄 MP3를 올려 주세요." : null;
  if (!upload) {
    return (
      <Field label="듣기 음원 (MP3)" error={warning} hint={notReady}>
        <Input type="file" accept="audio/mpeg,.mp3" aria-label="듣기 음원 (MP3)" disabled />
      </Field>
    );
  }
  const field = (
    <Field
      label="듣기 음원 (MP3)"
      error={busy ? null : (problem ?? warning)}
      hint={
        send.isPending
          ? "파일을 확인하고 올리는 중이에요. 다 올라간 뒤 저장할 수 있어요."
          : `새 파일을 올리면 기존 음원을 바꿔요. MP3만, 최대 ${limitMb(LISTENING_AUDIO_UPLOAD)}MB·30분. 서버가 파일을 검사해 길이를 채워요.`
      }
    >
      <Input
        type="file"
        accept="audio/mpeg,.mp3"
        aria-label="듣기 음원 (MP3)"
        disabled={!canWrite || busy}
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (!file) return;
          const refused = uploadProblem(file, LISTENING_AUDIO_UPLOAD);
          setProblem(refused);
          if (!refused) send.mutate(file);
        }}
      />
    </Field>
  );
  if (!remove || !canWrite || missing) return field;
  // Outside the Field's <label>, so a click on the label never reaches it.
  return (
    <div>
      {field}
      <Button size="sm" variant="danger-soft" loading={drop.isPending} disabled={busy} onClick={() => drop.mutate()}>
        음원 지우기
      </Button>
    </div>
  );
}
