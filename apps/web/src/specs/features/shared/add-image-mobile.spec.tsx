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
const show = (client = makeQueryClient()) =>
  render(
    <QueryClientProvider client={client}>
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

  it("shows a picture that was uploaded since it was open the last time", async () => {
    const picture = (id: string) => ({ _id: id, url: `https://images.ecency.com/${id}.png`, created: "2027-01-01" });
    const client = makeQueryClient();
    h.images.mockReturnValue([picture("1")]);
    const { unmount } = show(client);
    await waitFor(() => expect(screen.getAllByRole("button", { name: /recent-title|Recent/ })).toHaveLength(1));
    unmount();

    // What an upload does to the list.
    h.images.mockReturnValue([picture("2"), picture("1")]);
    await client.invalidateQueries({ queryKey: ["images"] });
    show(client);

    await waitFor(() => expect(screen.getAllByRole("button", { name: /recent-title|Recent/ })).toHaveLength(2));
  });

  it("does not read the list again when nothing was uploaded", async () => {
    const client = makeQueryClient();
    show(client).unmount();
    await waitFor(() => expect(client.isFetching()).toBe(0));
    const reads = h.images.mock.calls.length;

    show(client);
    await new Promise((resolve) => setTimeout(resolve, 20));

    expect(h.images).toHaveBeenCalledTimes(reads);
  });
});
