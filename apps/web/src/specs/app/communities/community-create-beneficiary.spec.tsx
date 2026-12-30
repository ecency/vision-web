import { act, fireEvent, screen } from "@testing-library/react";
import "@testing-library/jest-dom";
import React, { useState } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithQueryClient } from "@/specs/test-utils";

vi.mock("@/features/shared", () => ({
  error: vi.fn(),
  ProfileLink: () => null,
  UserAvatar: () => null
}));
vi.mock("@ecency/sdk", async () => ({
  ...(await vi.importActual<object>("@ecency/sdk")),
  getAccountsQueryOptions: ([name]: string[]) => ({
    queryKey: ["accounts", name],
    queryFn: async () => (name === "carol" ? [{ name }] : [])
  })
}));

import { CommunityCreateAccountStep } from "@/app/communities/create/_components/community-create-account-step";

const onSubmit = vi.fn();
let chosen: { username: string; reward: number };
function Step() {
  const [defaultBeneficiary, setDefaultBeneficiary] = useState({ username: "", reward: 0 });
  chosen = defaultBeneficiary;
  return (
    <CommunityCreateAccountStep
      username="hive-123456"
      setUsername={vi.fn()}
      fee="3.000 HIVE"
      wif="P5"
      defaultBeneficiary={defaultBeneficiary}
      setDefaultBeneficiary={setDefaultBeneficiary}
      onSubmit={onSubmit}
    />
  );
}
const settle = () =>
  act(async () => void (await new Promise((resolve) => setTimeout(resolve, 30))));
const goOnWith = async (username: string, reward: string) => {
  renderWithQueryClient(<Step />);
  await settle();
  const field = (name: string) => document.querySelector(`[name="${name}"]`)!;
  fireEvent.change(field("beneficiary"), { target: { value: username } });
  fireEvent.change(field("reward"), { target: { value: reward } });
  fireEvent.click(screen.getByRole("button", { name: "g.continue" }));
  await settle();
};

beforeEach(() => vi.clearAllMocks());

describe("the default beneficiary of a new community", () => {
  it.each([
    ["no name!", "5", "validation.invalid-account-name"],
    ["nobody-here", "5", "validation.account-not-found"],
    ["carol", "0", "validation.percent"],
    ["", "101", "validation.percent"]
  ])("is not taken as %j with %s percent", async (username, reward, message) => {
    await goOnWith(username, reward);
    expect(onSubmit).not.toHaveBeenCalled();
    expect(screen.getByText(message, { exact: false })).toBeInTheDocument();
  });

  it("is taken with the name as the chain knows it", async () => {
    await goOnWith(" @Carol", "5");
    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(chosen).toEqual({ username: "carol", reward: 5 });
  });

  it("may be a part of a percent", async () => {
    await goOnWith("carol", "5.5");
    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(chosen).toEqual({ username: "carol", reward: 5.5 });
  });

  it("may be the community itself, which is not there yet", async () => {
    await goOnWith("hive-123456", "5");
    expect(onSubmit).toHaveBeenCalledTimes(1);
  });

  it("cannot be changed while its name is looked up", async () => {
    const field = (name: string) => document.querySelector(`[name="${name}"]`)!;
    renderWithQueryClient(<Step />);
    await settle();
    fireEvent.change(field("beneficiary"), { target: { value: "carol" } });
    fireEvent.change(field("reward"), { target: { value: "5" } });
    fireEvent.click(screen.getByRole("button", { name: "g.continue" }));
    expect(field("beneficiary")).toBeDisabled();
    expect(field("reward")).toBeDisabled();
    await settle();
    expect(field("beneficiary")).toBeEnabled();
    expect(onSubmit).toHaveBeenCalledTimes(1);
  });

  it("does not go on when the reader has left the step meanwhile", async () => {
    const { unmount } = renderWithQueryClient(<Step />);
    await settle();
    const field = (name: string) => document.querySelector(`[name="${name}"]`)!;
    fireEvent.change(field("beneficiary"), { target: { value: "carol" } });
    fireEvent.change(field("reward"), { target: { value: "5" } });
    fireEvent.click(screen.getByRole("button", { name: "g.continue" }));
    unmount();
    await settle();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("may be left out", async () => {
    await goOnWith("", "0");
    expect(onSubmit).toHaveBeenCalledTimes(1);
  });
});
