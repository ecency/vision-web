import { fireEvent, screen } from "@testing-library/react";
import React from "react";
import { expect, it, vi } from "vitest";
import { renderWithQueryClient } from "@/specs/test-utils";

vi.mock("@ecency/sdk", async () => ({
  ...(await vi.importActual<object>("@ecency/sdk")),
  getProposalsQueryOptions: () => ({
    queryKey: ["proposals"],
    queryFn: async () => [],
    initialData: ["Hive (core) development", "Better docs?", "C++ library"].map((subject, i) => ({
      id: i + 1,
      proposal_id: i + 1,
      subject,
      creator: `dev.${i}`,
      status: "active",
      daily_pay: "1.000 HBD"
    }))
  }),
  getAccountFullQueryOptions: () => ({ queryKey: ["fund"], queryFn: async () => null }),
  getUserProposalVotesQueryOptions: () => ({ queryKey: ["votes"], queryFn: async () => [] })
}));
vi.mock("@/utils", async () => ({
  ...(await vi.importActual<object>("@/utils")),
  random: vi.fn(),
  getAccessToken: vi.fn(() => "mock-token")
}));
vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams() }));
vi.mock("react-in-viewport", () => ({ useInViewport: () => ({ inViewport: false }) }));
vi.mock("@/features/shared/feedback", () => ({ Feedback: () => null }));
vi.mock("@/features/shared/navbar", () => ({ Navbar: () => null }));
vi.mock("@/features/shared/scroll-to-top", () => ({ ScrollToTop: () => null }));
vi.mock("@/features/shared/theme", () => ({ Theme: () => null }));
vi.mock("@/app/proposals/_components", () => ({
  ProposalCreateForm: () => null,
  ProposalListItem: ({ proposal }: { proposal: { subject: string } }) => (
    <b data-testid="row">{proposal.subject}</b>
  )
}));

import { ProposalsPage } from "@/app/proposals/_page";

const search = (value: string) => {
  fireEvent.change(screen.getByRole("textbox"), { target: { value } });
  return screen.queryAllByTestId("row").map((row) => row.textContent);
};

it("finds what was typed, whatever the characters", () => {
  renderWithQueryClient(<ProposalsPage />);
  expect(search("(")).toEqual(["Hive (core) development"]);
  expect(search(" docs? ")).toEqual(["Better docs?"]);
  expect(search("c++")).toEqual(["C++ library"]);
  expect(search("dev.1")).toEqual(["Better docs?"]);
  // A dot is a dot.
  expect(search("dev-1")).toEqual([]);
});
