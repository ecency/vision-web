import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import axios from "axios";
import React from "react";
import { expect, it, vi } from "vitest";
import { renderWithQueryClient } from "@/specs/test-utils";

vi.mock("axios");

import { DeckWhatsNewColumn } from "@/app/decks/_components/columns/deck-whats-new-column";

it("keeps the releases on screen while it looks for new ones", async () => {
  vi.mocked(axios.get).mockResolvedValueOnce({ data: [{ name: "4.5.0", body: "news" }] });
  renderWithQueryClient(<DeckWhatsNewColumn id="n" settings={{ updateIntervalMs: 60_000 }} />);
  await waitFor(() => expect(screen.getByText("news")).toBeTruthy());
  const release = () => screen.queryByText("news")?.closest(".wn-item-content");
  const shown = release();

  vi.mocked(axios.get).mockReturnValueOnce(new Promise(() => {}));
  await act(async () => void fireEvent.click(screen.getByRole("button", { name: "decks.reload" })));
  expect(axios.get).toHaveBeenCalledTimes(2);
  // The same element, so an open release stays open.
  expect(shown).toBeTruthy();
  expect(release()).toBe(shown);
});
