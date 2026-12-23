import { fireEvent, screen } from "@testing-library/react";
import React from "react";
import { expect, it, vi } from "vitest";
import { mockCommunity, mockEntry, renderWithQueryClient, setupModalContainers } from "@/specs/test-utils";

const mutateAsync = vi.fn();
vi.mock("@/api/mutations", () => ({ useMutePost: () => ({ mutateAsync, isPending: false }) }));

import { MuteBtn } from "@/features/shared/mute-btn";

it.each([
  [true, "mute-btn.unmute"],
  [false, "mute-btn.mute"]
])("opens its dialog (muted: %s)", (gray, label) => {
  setupModalContainers();
  const entry = mockEntry({ stats: { flag_weight: 0, gray, hide: false, total_votes: 1 } });
  renderWithQueryClient(<MuteBtn entry={entry} community={mockCommunity()} onSuccess={vi.fn()} />);
  fireEvent.click(screen.getByText(label));
  expect(screen.getByPlaceholderText("mute-btn.notes")).toBeTruthy();
});

it("leaves a refusal to the mutation, which tells the user", async () => {
  setupModalContainers();
  const unhandled = vi.fn();
  process.on("unhandledRejection", unhandled);
  mutateAsync.mockRejectedValueOnce(new Error("refused"));
  const onSuccess = vi.fn();
  renderWithQueryClient(<MuteBtn entry={mockEntry()} community={mockCommunity()} onSuccess={onSuccess} />);
  fireEvent.click(screen.getByText("mute-btn.mute"));
  fireEvent.change(screen.getByPlaceholderText("mute-btn.notes"), { target: { value: "spam" } });
  fireEvent.click(screen.getByRole("button", { name: "mute-btn.mute" }));
  await new Promise((done) => setTimeout(done, 20));
  process.off("unhandledRejection", unhandled);
  expect(mutateAsync).toHaveBeenCalledTimes(1);
  expect(onSuccess).not.toHaveBeenCalled();
  expect(unhandled).not.toHaveBeenCalled();
});
