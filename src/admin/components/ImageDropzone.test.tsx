/** The shared image upload zone: reachable from the keyboard, one upload at a time. */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useState } from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ToastProvider } from "../../hooks/ToastProvider";
import { ApiError } from "../../lib/http";

const uploadMedia = vi.fn();
vi.mock("../api", async () => {
  const actual = await vi.importActual<typeof import("../api")>("../api");
  return { ...actual, adminApi: { ...actual.adminApi, uploadMedia: (f: File) => uploadMedia(f) } };
});

const { ImageDropzone } = await import("./ImageDropzone");

const png = (name: string) => new File(["x"], name, { type: "image/png" });
/** An image of `bytes` without allocating it: only `size` is read before sending. */
function sized(bytes: number, type = "image/png") {
  const f = new File(["x"], "big.png", { type });
  Object.defineProperty(f, "size", { value: bytes });
  return f;
}
// _MAX_IMAGE_BYTES in the API's admin media router.
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

function renderZone(onUploaded = vi.fn()) {
  render(
    <ToastProvider>
      <ImageDropzone onUploaded={onUploaded} inputLabel="표지 이미지" />
    </ToastProvider>,
  );
  return onUploaded;
}

// Braces: a function returned from beforeEach (mockReset returns the mock)
// would be called as its teardown.
beforeEach(() => {
  uploadMedia.mockReset();
});

describe("ImageDropzone", () => {
  it("opens the file picker from the keyboard", async () => {
    renderZone();
    const input = screen.getByLabelText("표지 이미지") as HTMLInputElement;
    const pick = vi.spyOn(input, "click");
    const zone = screen.getByRole("button", { name: /클릭하거나 끌어다 놓아 업로드/ });
    zone.focus();
    expect(zone).toHaveFocus();
    await userEvent.keyboard("{Enter}");
    await userEvent.keyboard(" ");
    expect(pick).toHaveBeenCalledTimes(2);
  });

  it("ignores a second drop while the first image is still uploading", async () => {
    let finish: (v: { url: string }) => void = () => {};
    uploadMedia.mockImplementationOnce(() => new Promise((r) => (finish = r)));
    const onUploaded = renderZone();
    const zone = document.querySelector(".hgadm-dropzone")!;
    fireEvent.drop(zone, { dataTransfer: { files: [png("a.png")] } });
    fireEvent.drop(zone, { dataTransfer: { files: [png("b.png")] } });
    await Promise.resolve();
    expect(uploadMedia).toHaveBeenCalledTimes(1);
    finish({ url: "https://cdn/a.png" });
    await waitFor(() => expect(onUploaded).toHaveBeenCalledWith("https://cdn/a.png"));
  });

  it("refuses an image over the server's 5 MB before any upload", async () => {
    renderZone();
    fireEvent.change(screen.getByLabelText("표지 이미지"), { target: { files: [sized(MAX_IMAGE_BYTES + 1)] } });
    expect(await screen.findByRole("alert")).toHaveTextContent("이미지는 5MB까지 올릴 수 있어요.");
    expect(uploadMedia).not.toHaveBeenCalled();
  });

  it("refuses a type the server does not take before any upload", async () => {
    renderZone();
    const zone = document.querySelector(".hgadm-dropzone")!;
    fireEvent.drop(zone, { dataTransfer: { files: [sized(1000, "image/gif")] } });
    expect(await screen.findByRole("alert")).toHaveTextContent("JPG, PNG, WebP 이미지만 올릴 수 있어요.");
    expect(uploadMedia).not.toHaveBeenCalled();
  });

  it("uploads an image of exactly 5 MB", async () => {
    uploadMedia.mockResolvedValue({ url: "https://cdn/big.png" });
    const onUploaded = renderZone();
    fireEvent.change(screen.getByLabelText("표지 이미지"), { target: { files: [sized(MAX_IMAGE_BYTES)] } });
    await waitFor(() => expect(onUploaded).toHaveBeenCalledWith("https://cdn/big.png"));
    expect(uploadMedia).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("still shows the server's image_too_large refusal", async () => {
    uploadMedia.mockImplementation(async () => {
      throw new ApiError(422, "validation_error", "Image exceeds the 5 MB limit.", {
        reason: "image_too_large",
        max_mb: 5,
      });
    });
    renderZone();
    fireEvent.change(screen.getByLabelText("표지 이미지"), { target: { files: [png("a.png")] } });
    expect(await screen.findByText("사진은 5MB까지 올릴 수 있어요.")).toBeInTheDocument();
  });

  it("keeps what was typed while the upload ran (the editors spread their draft)", async () => {
    let finish: (v: { url: string }) => void = () => {};
    uploadMedia.mockImplementationOnce(() => new Promise((r) => (finish = r)));
    // The course / series / lecture editors' pattern: the new draft is built
    // from the draft this render closed over.
    function Editor() {
      const [draft, setDraft] = useState({ title: "", cover: "" });
      return (
        <ToastProvider>
          <input
            aria-label="제목"
            value={draft.title}
            onChange={(e) => setDraft({ ...draft, title: e.target.value })}
          />
          <output aria-label="표지">{draft.cover}</output>
          <ImageDropzone onUploaded={(url) => setDraft({ ...draft, cover: url })} inputLabel="표지 이미지" />
        </ToastProvider>
      );
    }
    render(<Editor />);
    fireEvent.change(screen.getByLabelText("표지 이미지"), { target: { files: [png("a.png")] } });
    fireEvent.change(screen.getByLabelText("제목"), { target: { value: "Daily Korean" } });
    finish({ url: "https://cdn/a.png" });
    await waitFor(() => expect(screen.getByLabelText("표지")).toHaveTextContent("https://cdn/a.png"));
    expect(screen.getByLabelText("제목")).toHaveValue("Daily Korean");
  });
});
