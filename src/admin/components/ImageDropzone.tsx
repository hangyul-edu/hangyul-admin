import { useRef, useState } from "react";
import { adminApi } from "../api";
import { useToast, useToastError } from "../../hooks/toast";
import { IMAGE_UPLOAD, acceptOf, uploadProblem } from "../lib/uploadLimits";
import { useLatest } from "../hooks/useLatest";

/**
 * Click or drop an image to upload it through /admin/media (JPEG/PNG/WebP).
 *
 * The one upload control for course covers, series and lecture thumbnails and
 * banners: each used to carry its own copy of this state and error handling.
 * `onUploaded` receives the stored image's URL; a failure is shown as a toast.
 * A file the server would refuse (type, or over its 5 MB) is turned away under
 * the zone before anything is sent; the server still checks every upload.
 */
export function ImageDropzone({
  onUploaded,
  replacing = false,
  inputLabel,
  className = "",
  successMessage,
}: {
  onUploaded: (url: string) => void;
  /** An image is already set, so this replaces it (and says so). */
  replacing?: boolean;
  /** The file input's accessible name. */
  inputLabel?: string;
  className?: string;
  /** A toast after a successful upload, where the result is not otherwise visible. */
  successMessage?: string;
}) {
  const toast = useToast();
  const toastError = useToastError();
  const [uploading, setUploading] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  // Set synchronously: a second drop before the first upload re-renders must
  // not start a race whose slower answer would overwrite the newer image.
  const busy = useRef(false);
  // The callback of the render the upload finishes in, not the one it started
  // in: the editors build the new draft from their draft in the closure
  // (`{ ...draft, cover_image_url: url }`), so the starting render's copy
  // would throw away everything typed while the upload ran.
  const latestOnUploaded = useLatest(onUploaded);

  async function upload(file: File | undefined) {
    if (!file || busy.current) return;
    const refused = uploadProblem(file, IMAGE_UPLOAD);
    setProblem(refused);
    if (refused) {
      if (fileRef.current) fileRef.current.value = "";
      return;
    }
    busy.current = true;
    setUploading(true);
    try {
      const result = await adminApi.uploadMedia(file);
      latestOnUploaded.current(result.url);
      if (successMessage) toast.success(successMessage);
    } catch (e) {
      toastError(e);
    } finally {
      busy.current = false;
      setUploading(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  return (
    // The refusal sits under the zone, whatever row or column the zone is in.
    <div className="hgadm-dropzone-wrap">
      {/* The file input itself is hidden, so the zone is the keyboard's way in. */}
      <div
        className={`hgadm-dropzone ${className}`.trim()}
        role="button"
        tabIndex={0}
        aria-busy={uploading}
        onClick={() => fileRef.current?.click()}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            fileRef.current?.click();
          }
        }}
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          void upload(e.dataTransfer.files?.[0]);
        }}
      >
        {uploading ? "업로드 중…" : `클릭하거나 끌어다 놓아 ${replacing ? "교체" : "업로드"}`}
        <input
          ref={fileRef}
          type="file"
          accept={acceptOf(IMAGE_UPLOAD)}
          aria-label={inputLabel}
          // Its click must not bubble back to the zone and open the picker again.
          onClick={(e) => e.stopPropagation()}
          onChange={(e) => void upload(e.target.files?.[0])}
        />
      </div>
      {problem && (
        <span className="hgadm-field__error" role="alert">
          {problem}
        </span>
      )}
    </div>
  );
}
