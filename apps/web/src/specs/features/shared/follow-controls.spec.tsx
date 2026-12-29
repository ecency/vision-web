import { act, cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import React from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useActiveAccount } from "@/core/hooks/use-active-account";
import { renderWithQueryClient } from "@/specs/test-utils";

const { toggleUiProp, updateRelation, relation } = vi.hoisted(() => ({
  toggleUiProp: vi.fn(),
  updateRelation: vi.fn(),
  relation: vi.fn()
}));

vi.mock("@ecency/sdk", async () => ({
  ...(await vi.importActual<object>("@ecency/sdk")),
  getRelationshipBetweenAccountsQueryOptions: (reference?: string, target?: string) => ({
    queryKey: ["relation", reference, target],
    queryFn: relation,
    enabled: !!reference && !!target
  }),
  useAccountRelationsUpdate: () => ({ mutate: updateRelation, isPending: false })
}));
vi.mock("@/utils", async () => ({
  ...(await vi.importActual<object>("@/utils")),
  random: vi.fn(),
  getAccessToken: vi.fn(() => "mock-token")
}));
vi.mock("@/core/global-store", () => ({
  useGlobalStore: (select: (state: object) => unknown) => select({ toggleUiProp })
}));
vi.mock("@/features/shared", async () => ({
  ...(await vi.importActual<object>("@/features/shared/login-required")),
  error: vi.fn(),
  success: vi.fn()
}));

import { FollowControls } from "@/features/shared/follow-controls";

const show = (username: string | null) => {
  vi.mocked(useActiveAccount).mockReturnValue({
    activeUser: username && { username },
    username
  } as unknown as ReturnType<typeof useActiveAccount>);
  renderWithQueryClient(<FollowControls targetUsername="bob" />);
};
const follow = () => screen.getByRole("button", { name: "follow-controls.follow" }) as HTMLButtonElement;

describe("Follow", () => {
  beforeEach(() => vi.clearAllMocks());

  it("asks a visitor who is not logged in to log in", () => {
    show(null);
    // A browser reports no click on a disabled button, jsdom does.
    expect(follow().disabled).toBe(false);
    fireEvent.click(follow());
    expect(toggleUiProp).toHaveBeenCalledWith("login");
    expect(updateRelation).not.toHaveBeenCalled();
  });

  it("waits for the relation of a reader who is logged in", async () => {
    let answer: (value: object) => void = () => {};
    relation.mockImplementation(() => new Promise((resolve) => (answer = resolve)));
    show("alice");
    expect(follow().disabled).toBe(true);
    await act(async () => answer({ follows: false, ignores: false }));
    await waitFor(() => expect(follow().disabled).toBe(false));
    fireEvent.click(follow());
    expect(updateRelation).toHaveBeenCalledWith("follow");
  });

  it("sends what the buttons say", async () => {
    const press = (label: string) => fireEvent.click(screen.getByRole("button", { name: label }));
    relation.mockResolvedValue({ follows: true, ignores: false });
    show("alice");
    await screen.findByRole("button", { name: "follow-controls.unFollow" });
    press("follow-controls.unFollow");
    press("entry-menu.mute");
    cleanup();
    relation.mockResolvedValue({ follows: false, ignores: true });
    show("alice");
    await screen.findByRole("button", { name: "entry-menu.unmute" });
    press("entry-menu.unmute");
    expect(updateRelation.mock.calls).toEqual([["unfollow"], ["mute"], ["unmute"]]);
  });
});
