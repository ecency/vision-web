import { describe, expect, it, vi } from "vitest";
import React from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import "@testing-library/jest-dom";
import { CommunityCreateDetailsStep } from "@/app/communities/create/_components/community-create-details-step";
import { useActiveAccount } from "@/core/hooks/use-active-account";
import { CommunityTypes } from "@/enums";

// #2075 follow-up: the shared invalid border now shows in the dark theme too,
// and the community title was marked invalid while still empty and untouched.
function renderStep(title: string) {
  render(
    <CommunityCreateDetailsStep
      title={title}
      setTitle={vi.fn()}
      about=""
      setAbout={vi.fn()}
      communityType={CommunityTypes.Topic}
      setCommunityType={vi.fn()}
      onContinue={vi.fn()}
    />
  );
  return screen.getByPlaceholderText("communities-create.title");
}

describe("community title invalid state", () => {
  it("is not invalid while empty", () => {
    expect(renderStep("")).not.toHaveAttribute("aria-invalid", "true");
  });

  it("is invalid when too short", () => {
    expect(renderStep("ab")).toHaveAttribute("aria-invalid", "true");
  });

  it("is valid at three characters", () => {
    expect(renderStep("abc")).toHaveAttribute("aria-invalid", "false");
  });
});

describe("going on to the paid steps", () => {
  const next = () => screen.getByRole("button", { name: "g.continue" });
  const setTitle = vi.fn();
  const setAbout = vi.fn();
  const onContinue = vi.fn();
  const open = (title: string, about = "") => {
    vi.clearAllMocks();
    vi.mocked(useActiveAccount).mockReturnValue({ activeUser: { username: "alice" } } as never);
    render(
      <CommunityCreateDetailsStep
        title={title}
        setTitle={setTitle}
        about={about}
        setAbout={setAbout}
        communityType={CommunityTypes.Topic}
        setCommunityType={vi.fn()}
        onContinue={onContinue}
      />
    );
  };

  it.each([
    ["ab", "", "validation.min-length"],
    [" ab ", "", "validation.min-length"],
    ["#cats", "", "communities-create.title-prefix"],
    ["@cats", "", "communities-create.title-prefix"],
    ["Cats", "a".repeat(121), "validation.max-length"]
  ])("is not possible with the title %j and the about %j", (title, about, message) => {
    open(title, about);
    expect(next()).toBeDisabled();
    expect(screen.getByText(message)).toBeInTheDocument();
  });

  it("takes the blanks at the ends away", () => {
    open(" Cats ", "All cats ");
    fireEvent.click(next());
    expect(setTitle).toHaveBeenCalledWith("Cats");
    expect(setAbout).toHaveBeenCalledWith("All cats");
    expect(onContinue).toHaveBeenCalledTimes(1);
  });
});
