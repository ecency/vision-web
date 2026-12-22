import { fireEvent, screen } from "@testing-library/react";
import React from "react";
import { expect, it, vi } from "vitest";
import { mockCommunity, mockEntry, renderWithQueryClient, setupModalContainers } from "@/specs/test-utils";

vi.mock("@/api/mutations", () => ({ useMutePost: () => ({ mutateAsync: vi.fn(), isPending: false }) }));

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
