import { act, render, screen } from "@testing-library/react";
import "@testing-library/jest-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import React from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { BeneficiaryRoute } from "@/entities";

/** What the owner of each community has stored, and which accounts there are. */
const chain = vi.hoisted(() => ({
  stored: {
    "hive-111111": { account: "hive-111111", weight: 2000 },
    "hive-222222": { account: "carol", weight: 500 },
    "hive-333333": { account: "nobody-here", weight: 500 },
    "hive-444444": { account: "Not a name!", weight: 500 },
    "hive-555555": { account: "alice", weight: 500 },
    "hive-666666": { account: "carol", weight: 5.1 * 100 },
    "hive-777777": {},
    "hive-888888": { account: "carol", weight: 200 }
  } as Record<string, unknown>,
  isDown: false
}));
vi.mock("@/core/hooks/use-active-account", () => ({
  useActiveAccount: () => ({ activeUser: { username: "alice" }, username: "alice" })
}));
vi.mock("@ecency/sdk", async () => ({
  ...(await vi.importActual<object>("@ecency/sdk")),
  getAccountFullQueryOptions: (name: string) => ({
    queryKey: ["account", name],
    queryFn: async () => ({ name, profile: { beneficiary: chain.stored[name] } })
  }),
  getAccountsQueryOptions: ([name]: string[]) => ({
    queryKey: ["accounts", name],
    queryFn: async () => {
      if (chain.isDown) throw new Error("no node");
      return name === "nobody-here" ? [] : [{ name }];
    }
  })
}));
vi.mock("@/utils", async () => ({ ...(await vi.importActual<object>("@/utils")) }));
vi.mock("@/app/submit/_components", () => ({ CommunitySelector: () => null }));

import { PublishActionBarCommunity } from "@/app/publish/_components/publish-action-bar-community";
import { useDefaultBeneficiary } from "@/app/publish/_hooks/use-default-beneficiary";
import { PublishStateProvider, usePublishState } from "@/app/publish/_hooks/use-publish-state";

let client: QueryClient;
let state: ReturnType<typeof usePublishState>;
function Page() {
  useDefaultBeneficiary();
  state = usePublishState();
  return <PublishActionBarCommunity />;
}
const tick = () => act(async () => void (await new Promise((resolve) => setTimeout(resolve, 40))));
const shares = () => state.beneficiaries.map(({ account, weight }) => `${account} ${weight}`);
const write = async (community: string, rows: BeneficiaryRoute[] = []) => {
  act(() => {
    state.setTags([community, "art"]);
    state.setBeneficiaries(rows);
  });
  await tick();
};

beforeEach(() => {
  chain.isDown = false;
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <PublishStateProvider>
        <Page />
      </PublishStateProvider>
    </QueryClientProvider>
  );
});

describe("a post in a community that asks for a share", () => {
  it("pays the account its owner named, and says so", async () => {
    await write("hive-222222");
    expect(shares()).toEqual(["carol 500"]);
    expect(screen.getByText(/community-beneficiary.reward/)).toHaveTextContent("@carol 5%");
  });

  it("pays the community itself when its owner named that", async () => {
    await write("hive-111111");
    expect(shares()).toEqual(["hive-111111 2000"]);
    expect(screen.getByText(/community-beneficiary.reward/)).toHaveTextContent("20%");
  });

  it.each(["hive-333333", "hive-444444"])(
    "pays the community when there is no account of the stored name: %s",
    async (community) => {
      await write(community);
      expect(shares()).toEqual([`${community} 500`]);
    }
  );

  it("pays nobody while it is not known whether the account exists", async () => {
    chain.isDown = true;
    await write("hive-222222");
    expect(shares()).toEqual([]);
  });

  it.each([
    ["the author", "hive-555555"],
    ["nobody", "hive-777777"]
  ])("has no share for %s", async (_, community) => {
    await write(community);
    expect(shares()).toEqual([]);
  });

  it("asks for whole parts of a percent only, as the chain does", async () => {
    await write("hive-666666");
    expect(shares()).toEqual(["carol 510"]);
  });

  it("pays once when a draft holds the share for the community itself", async () => {
    await write("hive-222222", [
      { account: "bob", weight: 1000 },
      { account: "hive-222222", weight: 500 }
    ]);
    expect(shares()).toEqual(["bob 1000", "carol 500"]);
  });

  it("takes away the share that an older draft holds for the community itself", async () => {
    await write("hive-111111", [{ account: "hive-111111", weight: 2000 }]);
    expect(shares()).toEqual(["hive-111111 2000"]);
    act(() => state.setTags(["art"]));
    await tick();
    expect(shares()).toEqual([]);
  });

  it.each([
    ["hive-222222", ["hive-222222 300", "carol 500"]],
    ["hive-111111", ["hive-111111 2000"]],
    ["hive-777777", ["hive-777777 300"]]
  ])("leaves %s what the author gives it", async (community, paid) => {
    await write(community, [{ account: community, weight: 300 }]);
    expect(shares()).toEqual(paid);
    act(() => state.setTags(["art"]));
    await tick();
    expect(shares()).toEqual([`${community} 300`]);
  });

  it("does not take from an account that gets more from the author", async () => {
    await write("hive-222222", [{ account: "carol", weight: 3000 }]);
    expect(shares()).toEqual(["carol 3000"]);
    await write("art", state.beneficiaries);
    expect(shares()).toEqual(["carol 3000"]);
  });

  it.each([300, 500])("gives an account back the %d the author gave it", async (weight) => {
    const own = [`carol ${weight}`, "bob 1000"];
    await write("hive-222222", [
      { account: "carol", weight },
      { account: "bob", weight: 1000 }
    ]);
    expect(shares()).toEqual(["bob 1000", "carol 500"]);
    expect(screen.getByText(/community-beneficiary.reward/)).toHaveTextContent("@carol 5%");

    // As a saved draft brings them, in a community that asks for less, and back on the blog
    await write("hive-222222", JSON.parse(JSON.stringify(state.beneficiaries)));
    expect(shares()).toEqual(["bob 1000", "carol 500"]);
    await write("hive-888888", state.beneficiaries);
    expect(shares().sort()).toEqual([...own].sort());
    await write("hive-222222", state.beneficiaries);
    act(() => state.setTags(["art"]));
    await tick();
    expect(shares().sort()).toEqual([...own].sort());
  });

  it("no longer pays from a saved draft what the owner has taken away since", async () => {
    await write("hive-111111", [{ account: "bob", weight: 1000 }]);
    const draft = JSON.parse(JSON.stringify(state.beneficiaries));
    expect(shares()).toEqual(["bob 1000", "hive-111111 2000"]);
    await write("art");

    const stored = chain.stored["hive-111111"];
    chain.stored["hive-111111"] = {};
    await act(() => client.invalidateQueries());
    await write("hive-111111", draft);
    chain.stored["hive-111111"] = stored;
    expect(shares()).toEqual(["bob 1000"]);
  });

  it("does not bring back what the author has taken out", async () => {
    await write("hive-222222", [{ account: "carol", weight: 300 }]);
    act(() => state.setBeneficiaries([]));
    await tick();
    expect(shares()).toEqual(["carol 500"]);
    act(() => state.setTags(["art"]));
    await tick();
    expect(shares()).toEqual([]);
  });

  it("puts the share back when the author takes it out", async () => {
    await write("hive-222222");
    act(() => state.setBeneficiaries([{ account: "bob", weight: 1000 }]));
    await tick();
    expect(shares()).toEqual(["bob 1000", "carol 500"]);
  });

  it.each([
    ["the blog", "art", ["bob 1000"]],
    ["another community", "hive-111111", ["bob 1000", "hive-111111 2000"]],
    ["one without a share", "hive-777777", ["bob 1000"]]
  ])("takes the share away when it is moved to %s", async (_, tag, left) => {
    await write("hive-222222", [{ account: "bob", weight: 1000 }]);
    expect(shares()).toEqual(["bob 1000", "carol 500"]);
    act(() => state.setTags([tag, "tea"]));
    await tick();
    expect(shares()).toEqual(left);
    expect(screen.queryByText(/@carol/)).toBeNull();
  });
});
