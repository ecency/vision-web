import { act, fireEvent, screen } from "@testing-library/react";
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanupModalContainers, renderWithQueryClient, setupModalContainers } from "@/specs/test-utils";

const { upload } = vi.hoisted(() => ({ upload: vi.fn() }));

vi.mock("@/api/sdk-mutations", () => ({
  useUploadImageMutation: () => ({ mutateAsync: upload, isPending: false })
}));
vi.mock("@/features/shared", () => vi.importActual("@/features/shared/image-upload-button"));
vi.mock("@/utils/convert-heic", () => ({ convertHeicToJpeg: vi.fn(async (file: File) => file) }));

import { ImageUploadButton } from "@/features/shared";
import { convertHeicToJpeg } from "@/utils/convert-heic";
import { ImageUploadDialog } from "@/app/(dynamicPages)/community/[community]/_components/community-card/community-image-upload-dialog";

const input = () => document.querySelector<HTMLInputElement>('input[type="file"]')!;
const pick = () =>
  act(async () => {
    fireEvent.change(input(), { target: { files: [new File(["x"], "a.png", { type: "image/png" })] } });
  });

it("takes no second file while the first one is still being converted", async () => {
  let converted = () => {};
  vi.mocked(convertHeicToJpeg).mockImplementationOnce(
    (file) => new Promise((resolve) => (converted = () => resolve(file)))
  );
  upload.mockResolvedValue({ url: "https://images.test/a.png" });
  renderWithQueryClient(<ImageUploadButton {...({ onBegin: vi.fn(), onEnd: vi.fn() } as any)} />);
  const button = screen.getByRole("button") as HTMLButtonElement;
  await pick();
  expect(button.disabled).toBe(true);
  await act(async () => converted());
  expect(button.disabled).toBe(false);
});

describe("an image upload that failed", () => {
  beforeEach(() => {
    setupModalContainers();
    upload.mockReset();
  });
  afterEach(cleanupModalContainers);

  it("lets the same file be picked again", async () => {
    upload.mockRejectedValueOnce(new Error("down")).mockResolvedValue({ url: "https://images.test/a.png" });
    const onEnd = vi.fn();
    renderWithQueryClient(<ImageUploadButton {...({ onBegin: vi.fn(), onEnd } as any)} />);
    // A browser reports no change for the file the input holds already.
    let value = "C:\\fakepath\\a.png";
    Object.defineProperty(input(), "value", { get: () => value, set: (v) => (value = v) });
    await pick();
    expect(value).toBe("");
    await pick();
    expect(onEnd).toHaveBeenCalledWith("https://images.test/a.png");
  });

  it("does not go on blocking the community image dialog", async () => {
    let fail: (reason: Error) => void = () => {};
    upload.mockImplementation(() => new Promise((_, reject) => (fail = reject)));
    renderWithQueryClient(
      <ImageUploadDialog title="" defImage="" inProgress={false} onDone={vi.fn()} onHide={vi.fn()} />
    );
    const save = screen.getByRole("button", { name: "g.save" }) as HTMLButtonElement;
    await pick();
    expect(save.disabled).toBe(true);
    await act(async () => fail(new Error("down")));
    expect(save.disabled).toBe(false);
  });
});
