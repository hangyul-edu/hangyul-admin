/** The shared image upload zone: reachable from the keyboard, one upload at a time. */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ToastProvider } from "../../hooks/ToastProvider";

const uploadMedia = vi.fn();
vi.mock("../api", async () => {
  const actual = await vi.importActual<typeof import("../api")>("../api");
  return { ...actual, adminApi: { ...actual.adminApi, uploadMedia: (f: File) => uploadMedia(f) } };
});

const { ImageDropzone } = await import("./ImageDropzone");

const png = (name: string) => new File(["x"], name, { type: "image/png" });

function renderZone(onUploaded = vi.fn()) {
  render(
    <ToastProvider>
      <ImageDropzone onUploaded={onUploaded} inputLabel="표지 이미지" />
    </ToastProvider>,
  );
  return onUploaded;
}

beforeEach(() => uploadMedia.mockReset());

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
});
