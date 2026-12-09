import React from "react";
import "@testing-library/jest-dom";
import { describe, expect, it, vi } from "vitest";
import { act, screen, fireEvent, waitFor } from "@testing-library/react";
import { renderWithQueryClient } from "@/specs/test-utils";

// Results per search term, served through the real React Query cache.
const RESULTS: Record<string, string[]> = { al: ["alice"], bo: ["bob"] };

vi.mock("@ecency/sdk", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@ecency/sdk")>()),
  getSearchAccountsByUsernameQueryOptions: (q: string) => ({
    queryKey: ["test-account-search", q],
    enabled: !!q,
    queryFn: async () => RESULTS[q] ?? []
  })
}));
vi.mock("@/features/shared/user-avatar", () => ({ UserAvatar: () => null }));

import { SearchByUsername } from "@/features/shared/search-by-username";

function setup(setUsername: (v: string) => void = () => {}) {
  renderWithQueryClient(
    <div>
      <span>outside</span>
      <SearchByUsername setUsername={setUsername} />
    </div>
  );
  return screen.getByRole("textbox");
}

async function typeAndWaitForResults(input: HTMLElement, value: string, name: string) {
  fireEvent.focus(input);
  fireEvent.change(input, { target: { value } });
  expect(await screen.findByText(name, undefined, { timeout: 2000 })).toBeInTheDocument();
}

async function closeByClickOutside(name: string) {
  fireEvent.mouseDown(screen.getByText("outside"));
  await waitFor(() => expect(screen.queryByText(name)).toBeNull());
}

describe("SearchByUsername suggestions", () => {
  it("shows no empty suggestion box on focus before anything was typed", async () => {
    const input = setup();
    fireEvent.focus(input);
    await act(async () => {});
    expect(document.querySelector(".z-\\[1110\\]")).toBeNull();
  });

  it("reopens on focus after a click outside closed the list", async () => {
    const input = setup();
    await typeAndWaitForResults(input, "al", "alice");
    await closeByClickOutside("alice");

    fireEvent.blur(input);
    fireEvent.focus(input);
    expect(await screen.findByText("alice")).toBeInTheDocument();
  });

  it("reopens on a click in a field that kept focus", async () => {
    const input = setup();
    await typeAndWaitForResults(input, "al", "alice");
    await closeByClickOutside("alice");

    fireEvent.mouseDown(input);
    fireEvent.click(input);
    expect(await screen.findByText("alice")).toBeInTheDocument();
  });

  it("keeps the list open when the open field is pressed again", async () => {
    const input = setup();
    await typeAndWaitForResults(input, "al", "alice");
    fireEvent.mouseDown(input);
    fireEvent.click(input);
    await act(async () => {});
    expect(screen.getByText("alice")).toBeInTheDocument();
  });

  it("closes the list when a name is picked", async () => {
    const setUsername = vi.fn();
    const input = setup(setUsername);
    await typeAndWaitForResults(input, "al", "alice");
    fireEvent.click(screen.getByText("alice"));
    expect(setUsername).toHaveBeenLastCalledWith("alice");
    await waitFor(() => expect(screen.queryByText("alice")).toBeNull());
  });

  it("opens on typing in a field that kept focus, without offering the previous search's names", async () => {
    const input = setup();
    await typeAndWaitForResults(input, "al", "alice");
    await closeByClickOutside("alice");

    fireEvent.change(input, { target: { value: "bo" } });
    // Until the new search runs, the old names must not be offered, and no
    // empty suggestion box is shown either.
    expect(screen.queryByText("alice")).toBeNull();
    expect(document.querySelector(".z-\\[1110\\]")).toBeNull();
    expect(await screen.findByText("bob", undefined, { timeout: 2000 })).toBeInTheDocument();
  });

  it("stays closed when the user clicked away before the search finished", async () => {
    const input = setup();
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: "al" } });
    fireEvent.mouseDown(screen.getByText("outside"));
    fireEvent.blur(input);
    // Give the debounce and the search time to finish: the names must never
    // show up.
    await expect(screen.findByText("alice", undefined, { timeout: 1500 })).rejects.toThrow();
  });
});
