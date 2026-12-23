import { vi } from "vitest";
import React from "react";
import { cleanup, fireEvent, screen } from "@testing-library/react";
import "@testing-library/jest-dom";
import { renderWithQueryClient, mockEntry } from "@/specs/test-utils";

// The RC pre-check banner pulls in its own SDK/mutation chain we don't exercise here.
vi.mock("@/features/shared/rc-precheck", () => ({
  RcPrecheckBanner: () => null
}));

// FormattedCurrency formats via formattedNumber from the globally-mocked @/utils;
// stub it (the @/features/shared barrel re-export resolves to this module).
vi.mock("@/features/shared/formatted-currency", () => ({
  FormattedCurrency: ({ value }: { value: number }) => <span>{value}</span>
}));

import { EntryVoteDialog } from "@/features/shared/entry-vote-btn/entry-vote-dialog";

function renderDialog(previousVotedValue: number | undefined) {
  const entry = mockEntry({ author: "bob", permlink: "p", post_id: 7, is_paidout: false });
  const props = {
    entry,
    account: undefined,
    upVoted: true,
    downVoted: false,
    isPostSlider: true,
    previousVotedValue,
    setTipDialogMounted: vi.fn(),
    onClick: vi.fn(),
    handleClickAway: vi.fn(),
    isVoted: { upVoted: true, downVoted: false },
    isVotingLoading: false
  };
  const utils = renderWithQueryClient(<EntryVoteDialog {...props} />);
  const rerender = (next: number | undefined) =>
    utils.rerender(<EntryVoteDialog {...props} previousVotedValue={next} />);
  return { ...utils, rerender };
}

describe("EntryVoteDialog — applying a late previous-vote value", () => {
  beforeEach(() => window.sessionStorage.clear());
  afterEach(() => vi.clearAllMocks());

  it("syncs the slider to the previous vote when it resolves after open (user has not touched it)", () => {
    const { rerender } = renderDialog(undefined);

    const slider = screen.getByRole("slider");
    // Opens at the default fallback weight (100%) before the previous vote loads.
    expect(slider).toHaveAttribute("aria-valuenow", "100");

    // The prior vote (40%) arrives in the background.
    rerender(40);
    expect(screen.getByRole("slider")).toHaveAttribute("aria-valuenow", "40");
  });

  it("does NOT override a weight the user already started adjusting while it loaded", () => {
    const { rerender } = renderDialog(undefined);

    const slider = screen.getByRole("slider");
    // The user grabs the slider (genuine pointer input) and sets 65% before the fetch resolves.
    fireEvent.mouseDown(slider);
    fireEvent.change(screen.getByRole("spinbutton"), { target: { value: "65" } });
    expect(screen.getByRole("slider")).toHaveAttribute("aria-valuenow", "65");

    // The late prior vote (40%) must not clobber the user's in-progress choice.
    rerender(40);
    expect(screen.getByRole("slider")).toHaveAttribute("aria-valuenow", "65");
  });
});

describe("EntryVoteDialog on a post the user has downvoted", () => {
  beforeEach(() => {
    window.sessionStorage.clear();
    window.localStorage.clear();
  });

  const open = (previousVotedValue?: number, downVoted = true) => {
    const onClick = vi.fn();
    const ui = (previous?: number) => (
      <EntryVoteDialog
        entry={mockEntry({ author: "bob", permlink: "p", is_paidout: false })}
        upVoted={false}
        downVoted={downVoted}
        isVoted={{ upVoted: false, downVoted }}
        isPostSlider={true}
        previousVotedValue={previous}
        setTipDialogMounted={vi.fn()}
        onClick={onClick}
        handleClickAway={vi.fn()}
        isVotingLoading={false}
      />
    );
    const { rerender } = renderWithQueryClient(ui(previousVotedValue));
    return { onClick, arrive: (value: number) => rerender(ui(value)) };
  };
  const weight = () => screen.getByRole("slider").getAttribute("aria-valuenow");
  const set = (value: string) => fireEvent.change(screen.getByRole("spinbutton"), { target: { value } });
  const press = () => fireEvent.click(screen.getByRole("button", { name: "entry-list-item.downvote" }));

  it("opens at the weight of that vote, also when it is read later", () => {
    open(-30);
    expect(weight()).toBe("30");
  });

  it("moves to the weight of that vote when it is read after opening", () => {
    const { arrive } = open();
    arrive(-30);
    expect(weight()).toBe("30");
  });

  it("does not send the same weight again, nor a removal", () => {
    const { onClick } = open(-30);
    press();
    expect(onClick).not.toHaveBeenCalled();
    expect(screen.getByText("entry-list-item.vote-error")).toBeInTheDocument();
  });

  it("warns about another weight and sends it as a downvote", () => {
    const { onClick } = open(-30);
    set("45");
    expect(screen.getByText("entry-list-item.vote-warning")).toBeInTheDocument();
    press();
    expect(onClick).toHaveBeenCalledWith(-45, expect.anything());
  });

  it("removes the vote only at zero", () => {
    const { onClick } = open(-30);
    set("0");
    expect(screen.getByText("entry-list-item.vote-remove")).toBeInTheDocument();
    press();
    expect(onClick.mock.calls[0][0]).toBeCloseTo(0);
  });

  it("opens at the weight chosen for the post before", () => {
    const { onClick } = open(undefined, true);
    set("25");
    press();
    expect(onClick).toHaveBeenCalledWith(-25, expect.anything());
    cleanup();
    open();
    expect(weight()).toBe("25");
  });
});
