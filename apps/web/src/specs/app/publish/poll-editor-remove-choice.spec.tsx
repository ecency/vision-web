import { fireEvent, render, screen } from "@testing-library/react";
import React from "react";
import { expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  poll: {
    title: "Tea or coffee",
    choices: ["tea", "coffee", "both"],
    voteChange: true,
    hideVotes: false,
    maxChoicesVoted: 3,
    filters: { accountAge: 1 },
    endTime: new Date(2026, 11, 28),
    interpretation: "number_of_votes"
  },
  setPoll: vi.fn()
}));
vi.mock("@/app/publish/_hooks", () => ({ usePublishState: () => state }));

import { PublishEditorPollEditor } from "@/app/publish/_editor-extensions/publish-editor-poll-editor";

it("asks for no more choices than are left when one is removed", () => {
  render(<PublishEditorPollEditor />);
  fireEvent.click(screen.getAllByRole("button", { name: "polls.remove-choice" })[0]);
  expect(state.setPoll).toHaveBeenLastCalledWith({ ...state.poll, choices: ["coffee", "both"], maxChoicesVoted: 2 });
});
