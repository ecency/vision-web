import React from "react";
import { act, fireEvent, screen } from "@testing-library/react";
import "@testing-library/jest-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { makeQueryClient } from "@/core/react-query";
import { useActiveAccount } from "@/core/hooks/use-active-account";
import { useActiveUsername } from "@/core/hooks/use-active-username";
import { renderWithQueryClient } from "@/specs/test-utils";
import { WitnessVoteBtn } from "@/app/witnesses/_components/witness-vote-btn";
import { WitnessesActiveProxy } from "@/app/witnesses/_components/witnesses-active-proxy";
import { WitnessesControls } from "@/app/witnesses/_components/witnesses-controls";
import { useWitnessProxyQuery } from "@/app/witnesses/_queries";
import type { QueryClient } from "@tanstack/react-query";

const chain = vi.hoisted(() => ({
  votes: [] as string[],
  proxy: "",
  /** no node answers a read */
  isDown: false,
  refused: false,
  client: undefined as unknown as QueryClient
}));

vi.mock("@ecency/sdk", async () => {
  const actual = await vi.importActual<typeof import("@ecency/sdk")>("@ecency/sdk");
  const broadcast = (change: (v: never) => () => void) => () => ({
    isPending: false,
    mutateAsync: async (variables: never) => {
      if (chain.refused) {
        await new Promise((resolve) => setTimeout(resolve, 1000));
        throw new Error("refused");
      }
      // The SDK reads the account again after a block, and the node it asks is a little behind.
      setTimeout(
        () => chain.client.invalidateQueries({ queryKey: actual.QueryKeys.accounts.full("alice") }),
        4000
      );
      setTimeout(change(variables), 5000);
    }
  });
  return {
    ...actual,
    getAccountsQueryOptions: (names: string[]) => ({
      queryKey: ["accounts", ...names],
      queryFn: async () => names.map((name) => ({ name }))
    }),
    getAccountFullQueryOptions: (name?: string) => ({
      queryKey: actual.QueryKeys.accounts.full(name),
      queryFn: async () => {
        if (chain.isDown) throw new Error("no node answers");
        return { name, witness_votes: [...chain.votes], proxy: chain.proxy };
      },
      enabled: !!name
    }),
    useWitnessVote: broadcast((({ witness, approve }: { witness: string; approve: boolean }) => () => {
      chain.votes = approve ? [...chain.votes, witness] : chain.votes.filter((v) => v !== witness);
    }) as never),
    useWitnessProxy: broadcast((({ proxy }: { proxy: string }) => () => {
      chain.proxy = proxy;
      // The chain takes the votes of an account that gets a proxy.
      if (proxy) chain.votes = [];
    }) as never)
  };
});
vi.mock("@/core/hooks/use-active-username", () => ({ useActiveUsername: vi.fn() }));
vi.mock("@/providers/sdk", () => ({ getWebBroadcastAdapter: () => ({}) }));
vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams() }));
const toast = vi.hoisted(() => ({ error: vi.fn() }));
vi.mock("@/features/shared", () => ({
  LoginRequired: (p: { children: unknown }) => p.children,
  ProfileLink: (p: { children: unknown }) => p.children,
  ...toast
}));

function ProxyPart() {
  const proxy = useWitnessProxyQuery().data?.activeUserProxy ?? "";
  return (
    <>
      <WitnessesControls witnesses={[]} />
      {proxy && <WitnessesActiveProxy isProxy={true} username={proxy} onDone={() => {}} />}
    </>
  );
}

const pass = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));

describe("a change on the witnesses page", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    Object.assign(chain, {
      votes: ["other"],
      proxy: "",
      isDown: false,
      refused: false,
      client: makeQueryClient()
    });
    toast.error.mockClear();
    vi.mocked(useActiveUsername).mockReturnValue("alice");
    vi.mocked(useActiveAccount).mockReturnValue({
      activeUser: { username: "alice" },
      username: "alice"
    } as never);
  });
  afterEach(() => vi.useRealTimers());

  const proxyField = () => document.querySelector(".witnesses-proxy input");
  const voteButton = () => screen.getByRole("button");

  it.each([
    ["given", "ecency", "true"],
    ["taken away", "other", "false"]
  ])("keeps a vote that was %s", async (_name, witness, after) => {
    renderWithQueryClient(<WitnessVoteBtn witness={witness} />, { queryClient: chain.client });
    await pass(50);
    expect(voteButton()).toHaveAttribute("aria-pressed", String(after !== "true"));

    fireEvent.click(voteButton());
    await pass(30_000);
    expect(voteButton()).toHaveAttribute("aria-pressed", after);
  });

  const pressed = () =>
    screen.getAllByRole("button").map((button) => button.getAttribute("aria-pressed"));

  it("takes back both of two votes that were refused, and says so", async () => {
    renderWithQueryClient(
      <>
        <WitnessVoteBtn witness="ecency" />
        <WitnessVoteBtn witness="good-karma" />
        <WitnessVoteBtn witness="other" />
      </>,
      { queryClient: chain.client }
    );
    await pass(50);
    chain.refused = true;
    fireEvent.click(screen.getAllByRole("button")[0]);
    await pass(500);
    fireEvent.click(screen.getAllByRole("button")[1]);
    await pass(100);
    expect(pressed()).toEqual(["true", "true", "true"]);
    await pass(30_000);
    expect(pressed()).toEqual(["false", "false", "true"]);
    expect(toast.error.mock.calls.map(([message]) => message)).toEqual(["refused", "refused"]);
  });

  it.each([
    ["is refused", true, 1000, ["true", "false", "true"]],
    ["is taken as well", false, 4500, ["true", "true", "true"]]
  ])("keeps a vote that no node has yet when the next one %s", async (_name, refused, gap, after) => {
    renderWithQueryClient(
      <>
        <WitnessVoteBtn witness="ecency" />
        <WitnessVoteBtn witness="good-karma" />
        <WitnessVoteBtn witness="other" />
      </>,
      { queryClient: chain.client }
    );
    await pass(50);
    fireEvent.click(screen.getAllByRole("button")[0]);
    await pass(gap);
    chain.refused = refused;
    fireEvent.click(screen.getAllByRole("button")[1]);
    for (let second = 0; second < 30; second++) {
      await pass(1000);
      // The second one is given back after a second.
      if (second > 1) expect([second, ...pressed()]).toEqual([second, ...after]);
    }
  });

  it("shows no votes any more after a proxy that no node shows for long", async () => {
    renderWithQueryClient(
      <>
        <WitnessVoteBtn witness="other" />
        <ProxyPart />
      </>,
      { queryClient: chain.client }
    );
    await pass(50);
    fireEvent.change(proxyField()!, { target: { value: "bob" } });
    fireEvent.click(screen.getByRole("button", { name: "witnesses.proxy-btn-label" }));
    await pass(100);
    chain.isDown = true;
    await pass(90_000);
    // The first one: the field above has a vote button as well.
    expect(screen.getAllByRole("button")[0]).toHaveAttribute("aria-pressed", "false");
  });

  it("is no failure when the chain has it and no node answers for a while", async () => {
    renderWithQueryClient(
      <>
        <WitnessVoteBtn witness="ecency" />
        <ProxyPart />
      </>,
      { queryClient: chain.client }
    );
    await pass(50);
    fireEvent.change(proxyField()!, { target: { value: "bob" } });
    fireEvent.click(screen.getByRole("button", { name: "witnesses.proxy-btn-label" }));
    await pass(100);
    chain.isDown = true;
    await pass(12_000);
    expect(toast.error).not.toHaveBeenCalled();
    chain.isDown = false;
    await pass(30_000);
    expect(toast.error).not.toHaveBeenCalled();
    expect(screen.getByText("@bob")).toBeInTheDocument();
  });

  it("shows no votes any more once a proxy votes", async () => {
    renderWithQueryClient(
      <>
        <WitnessVoteBtn witness="other" />
        <ProxyPart />
      </>,
      { queryClient: chain.client }
    );
    await pass(50);
    expect(pressed()[0]).toBe("true");
    fireEvent.change(proxyField()!, { target: { value: "bob" } });
    fireEvent.click(screen.getByRole("button", { name: "witnesses.proxy-btn-label" }));
    await pass(30_000);
    expect(pressed()[0]).toBe("false");
  });

  it("shows the proxy that was set, and the form again when it was removed", async () => {
    renderWithQueryClient(<ProxyPart />, { queryClient: chain.client });
    await pass(50);
    fireEvent.change(proxyField()!, { target: { value: "bob" } });
    fireEvent.click(screen.getByRole("button", { name: "witnesses.proxy-btn-label" }));
    await pass(30_000);
    expect(screen.getByText("@bob")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "witnesses.proxy-active-btn-label" }));
    await pass(30_000);
    expect(screen.queryByText("@bob")).not.toBeInTheDocument();
    expect(proxyField()).toBeInTheDocument();
  });
});
