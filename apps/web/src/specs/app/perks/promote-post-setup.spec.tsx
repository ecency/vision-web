import React from "react";
import "@testing-library/jest-dom";
import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useActiveAccount } from "@/core/hooks/use-active-account";
import { renderWithQueryClient } from "@/specs/test-utils";

const h = vi.hoisted(() => ({ pricesFail: false, promote: vi.fn() }));
vi.mock("next/navigation", async () => ({
  ...(await vi.importActual<object>("next/navigation")),
  useRouter: () => ({ push: vi.fn() }),
  usePathname: () => "/"
}));
vi.mock("@/utils", async () => ({
  ...(await vi.importActual<object>("@/utils")),
  getAccessToken: () => "token"
}));
vi.mock("@ecency/sdk", async () => ({
  ...(await vi.importActual<Record<string, unknown>>("@ecency/sdk")),
  getPointsQueryOptions: () => ({
    queryKey: ["points"],
    queryFn: async () => ({ points: "5000.000" })
  }),
  getPromotePriceQueryOptions: () => ({
    queryKey: ["promote-price"],
    retry: false,
    queryFn: async () => {
      if (h.pricesFail) throw new Error("401");
      return [
        { duration: 7, price: 500 },
        { duration: 1, price: 150 }
      ];
    }
  }),
  getSearchPathQueryOptions: (q: string) => ({
    queryKey: ["search-path", q],
    queryFn: async () => (q ? [q] : [])
  })
}));
vi.mock("@/core/caches", () => ({
  EcencyEntriesCacheManagement: {
    getEntryQueryByPath: (a: string, p: string) => ({
      queryKey: ["entry", a, p],
      enabled: !!p,
      queryFn: async () => ({ author: a, permlink: p })
    })
  }
}));
vi.mock("@/features/shared", async () => ({
  EntryListItem: ({ entry }: { entry: { permlink: string } }) => <i>shown: {entry.permlink}</i>,
  LinearProgress: () => null,
  SuggestionList: (
    (await vi.importActual("@/features/shared/suggestion-list")) as { SuggestionList: unknown }
  ).SuggestionList
}));
vi.mock("@/features/shared/points-topup-cta", () => ({ PointsTopupCta: () => null }));
vi.mock("@/api/sdk-mutations", () => ({
  usePromoteMutation: () => ({
    mutateAsync: h.promote,
    isPending: false,
    error: null,
    reset: () => {}
  })
}));
vi.mock("@/api/mutations", () => ({
  usePreCheckPromote: () => ({ mutateAsync: async () => {}, isPending: false, error: null })
}));

import { PromotePostSetup } from "@/app/perks/promote-post/_components/promote-post-setup";
import { Promote } from "@/features/shared/promote";
import type { Entry } from "@/entities";

const pause = (ms: number) =>
  act(async () => void (await new Promise((resolve) => setTimeout(resolve, ms))));
const field = () =>
  screen.getByPlaceholderText("redeem-common.post-placeholder") as HTMLInputElement;
const type = (value: string) => fireEvent.input(field(), { target: { value } });
const go = () => screen.getByRole("button", { name: "g.continue" });

describe("promoting a post", () => {
  beforeEach(() => {
    h.pricesFail = false;
    h.promote.mockReset();
    vi.mocked(useActiveAccount).mockReturnValue({
      activeUser: { username: "alice" }
    } as unknown as ReturnType<typeof useActiveAccount>);
  });

  it("promotes the post that stands in the field", async () => {
    const onSuccess = vi.fn();
    renderWithQueryClient(<PromotePostSetup onSuccess={onSuccess} />);
    await screen.findByText("500 POINTS");
    type("@alice/first-post");
    fireEvent.click(await screen.findByText("alice/first-post", {}, { timeout: 4000 }));
    await pause(1200);
    expect(screen.getByText("shown: first-post")).toBeInTheDocument();

    type("alice/second-post");
    // The first one is no longer shown, and the other one not yet.
    expect(screen.queryByText(/shown/)).toBeNull();
    expect(go()).toBeDisabled();
    await pause(700);
    expect(screen.getByText("shown: second-post")).toBeInTheDocument();
    fireEvent.click(go());
    expect(onSuccess).toHaveBeenCalledWith("alice/second-post", 7);
  });

  it("goes on only with a whole path", async () => {
    renderWithQueryClient(<PromotePostSetup onSuccess={vi.fn()} />);
    await screen.findByText("500 POINTS");
    await pause(600);
    expect(field().value).toBe("alice/");
    expect(go()).toBeDisabled();
    type("alice/first-post");
    await pause(700);
    expect(go()).toBeEnabled();
  });

  it("spends nothing while the price is not known", async () => {
    h.pricesFail = true;
    renderWithQueryClient(<PromotePostSetup onSuccess={vi.fn()} />);
    await waitFor(() => expect(field()).toBeEnabled());
    type("alice/first-post");
    await pause(700);
    expect(go()).toBeDisabled();
  });

  it("takes the number of days from the keyboard too", async () => {
    const onSuccess = vi.fn();
    renderWithQueryClient(<PromotePostSetup onSuccess={onSuccess} />);
    const day = (await screen.findByText("150 POINTS")).closest("button");
    expect(day).not.toBeNull();
    fireEvent.click(day!);
    expect(day).toHaveAttribute("aria-pressed", "true");
    type("alice/first-post");
    await pause(700);
    fireEvent.click(go());
    expect(onSuccess).toHaveBeenCalledWith("alice/first-post", 1);
  });

  it("spends nothing from the dialog of a post either while the price is not known", async () => {
    h.pricesFail = true;
    const entry = { author: "alice", permlink: "first-post" } as Entry;
    renderWithQueryClient(<Promote entry={entry} onHide={() => {}} />);
    await waitFor(() => expect(field()).toBeEnabled());
    expect(field().value).toBe("alice/first-post");
    expect(screen.getByRole("button", { name: "g.next" })).toBeDisabled();
  });
});
