import "@testing-library/jest-dom";
import { QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ images: vi.fn((): unknown => []) }));

vi.mock("@/utils", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/utils")>()),
  getAccessToken: () => "token"
}));
vi.mock("@ecency/sdk", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@ecency/sdk")>()),
  getImagesQueryOptions: () => ({
    queryKey: ["images"],
    queryFn: async () => h.images(),
    retry: false
  })
}));
vi.mock("@/core/hooks/use-active-account", () => ({
  useActiveAccount: () => ({ activeUser: { username: "alice" } })
}));

import { makeQueryClient } from "@/core/react-query";
import { AddImageMobile } from "@/features/shared/editor-toolbar/add-image-mobile";

const picks = { onHide: vi.fn(), onPick: vi.fn(), onGallery: vi.fn(), onUpload: vi.fn() };
const show = () =>
  render(
    <QueryClientProvider client={makeQueryClient()}>
      <AddImageMobile {...picks} />
    </QueryClientProvider>
  );

beforeEach(() => {
  vi.clearAllMocks();
});
afterEach(cleanup);

describe("the picture dialog on a phone", () => {
  it.each([
    ["is still read", () => new Promise(() => {})],
    [
      "can not be read",
      () => {
        throw new Error("Failed to fetch: 500");
      }
    ],
    ["is empty", () => []],
    ["is there", () => [{ _id: "1", url: "https://images.ecency.com/1.png", created: "2027-01-01" }]]
  ])("lets one upload while the list of recent pictures %s", async (_name, images) => {
    h.images.mockImplementation(images);
    show();
    await waitFor(() => expect(h.images).toHaveBeenCalled());
    await new Promise((resolve) => setTimeout(resolve, 20));

    fireEvent.click(screen.getByText("add-image-mobile.upload"));

    expect(picks.onUpload).toHaveBeenCalledTimes(1);
  });

  it("offers the gallery also when the recent pictures can not be read", async () => {
    h.images.mockImplementation(() => {
      throw new Error("Failed to fetch: 500");
    });
    show();

    fireEvent.click(await screen.findByText("add-image-mobile.gallery"));

    expect(picks.onGallery).toHaveBeenCalledTimes(1);
  });
});
