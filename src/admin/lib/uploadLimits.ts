/**
 * What the API accepts for each upload, checked in the browser the moment a
 * file is chosen — before any request starts — so an operator is not left
 * watching a 2 GB transfer the server is bound to refuse.
 *
 * The server stays authoritative: it checks every upload again, and its
 * refusal (`video_too_large`, `image_too_large`, a proxy's 413 …) is still
 * shown. The API publishes no endpoint with these limits, so they are copied
 * here — the one place in the portal that holds them. Each names the API
 * constant it mirrors; change both together.
 *
 * "MB" is the server's: 1024 × 1024 bytes, as in its `max_mb` error details.
 */

const MiB = 1024 * 1024;

export interface UploadLimit {
  /** The largest file accepted, in bytes (a file of exactly this size passes). */
  maxBytes: number;
  /**
   * The MIME types the server accepts, when it decides by the declared type.
   * Absent when the server judges the bytes themselves (it does not trust the
   * name or type), so the browser leaves that to it.
   */
  types?: readonly string[];
  /** Also accept a file the browser could not type (`File.type` is ""). */
  allowUntyped?: boolean;
  /** The upload as the message's topic: "이미지는" 5MB까지 …. */
  noun: string;
  /** The refusal for a type outside `types`. */
  typeMessage?: string;
}

/**
 * Banner, course cover, series and lecture thumbnail images (POST /admin/media).
 * API: `_MAX_IMAGE_BYTES` (5 MB) and `_EXT_BY_CONTENT_TYPE` in
 * src/modules/admin/presentation/media_router.py.
 */
export const IMAGE_UPLOAD: UploadLimit = {
  maxBytes: 5 * MiB,
  types: ["image/jpeg", "image/png", "image/webp"],
  noun: "이미지는",
  // Same wording as the server's `admin_image_type` refusal.
  typeMessage: "JPG, PNG, WebP 이미지만 올릴 수 있어요.",
};

/**
 * A lecture video, on every path (the upload session, then tus or the API).
 * API: `MAX_VIDEO_BYTES` (2 GiB) and `ALLOWED_VIDEO_MIME_TYPES` in
 * src/modules/learning/application/video_service.py. (Cloudflare's own
 * `MAX_BASIC_UPLOAD_BYTES`, 200 MB in src/common/video/cloudflare.py, caps only
 * the single-request proxy path, which the portal never uses: Cloudflare
 * uploads go by tus.) The server lists `application/octet-stream` for clients
 * that omit a precise type; the portal sends `video/mp4` for an untyped file.
 */
export const VIDEO_UPLOAD: UploadLimit = {
  maxBytes: 2 * 1024 * MiB,
  types: [
    "video/mp4",
    "video/quicktime",
    "video/webm",
    "video/x-matroska",
    "video/mpeg",
    "video/x-msvideo",
    "video/x-m4v",
    "application/octet-stream",
  ],
  allowUntyped: true,
  noun: "영상은",
  // Same wording as the server's `video_type` refusal.
  typeMessage: "올릴 수 없는 영상 형식이에요. MP4, MOV, WebM 등 영상 파일을 선택해 주세요.",
};

/**
 * A TOPIK listening question's MP3 (PUT /admin/quizzes/{id}/audio).
 * API: `_LISTENING_AUDIO_MAX_BYTES` (20 MB) in
 * src/modules/quizzes/presentation/admin_router.py. The server decides what is
 * an MP3 from the decoded bytes, not the name or type, so no type check here.
 */
export const LISTENING_AUDIO_UPLOAD: UploadLimit = {
  maxBytes: 20 * MiB,
  noun: "듣기 음원은",
};

/**
 * The speech test's recorded clip (POST /admin/speech/transcribe).
 * API: `MAX_SPEECH_BYTES` (2 MB) in src/common/audio/speech_audio.py.
 */
export const SPEECH_UPLOAD: UploadLimit = {
  maxBytes: 2 * MiB,
  noun: "녹음은",
};

/** The limit in whole MB, as the server words it (`max_mb`). */
export function limitMb(limit: UploadLimit): number {
  return Math.floor(limit.maxBytes / MiB);
}

/** The `accept` attribute for a file input: the server's types, when it has a list. */
export function acceptOf(limit: UploadLimit): string | undefined {
  return limit.types?.filter((t) => t !== "application/octet-stream").join(",");
}

/**
 * Why this file would be refused, or null when it can be sent. Checked before
 * any request: an empty file, a type the server does not take, a file over
 * the limit.
 */
export function uploadProblem(file: Blob, limit: UploadLimit): string | null {
  if (file.size === 0) return "빈 파일이에요. 파일을 다시 선택해 주세요.";
  const type = file.type.split(";")[0].trim().toLowerCase();
  if (limit.types && !(type === "" ? limit.allowUntyped : limit.types.includes(type))) {
    return limit.typeMessage ?? "올릴 수 없는 파일 형식이에요.";
  }
  if (file.size > limit.maxBytes) {
    const mb = (file.size / MiB).toFixed(1);
    return `${limit.noun} ${limitMb(limit).toLocaleString()}MB까지 올릴 수 있어요. 고른 파일은 ${mb}MB예요.`;
  }
  return null;
}
