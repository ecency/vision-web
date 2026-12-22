import "@testing-library/jest-dom";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useActiveAccount } from "@/core/hooks/use-active-account";
import { cleanupModalContainers, renderWithQueryClient, setupModalContainers } from "@/specs/test-utils";

const h = vi.hoisted(() => ({ topup: vi.fn(), error: vi.fn() }));

vi.mock("@/features/shared", () => ({ LinearProgress: () => null, error: h.error }));
vi.mock("@/api/sdk-mutations", () => ({
  useRcDelegationMutation: () => ({ mutateAsync: h.topup, isPending: false })
}));
vi.mock("@ecency/sdk", async () => ({
  ...(await vi.importActual<Record<string, unknown>>("@ecency/sdk")),
  getRcDelegationPricesQueryOptions: () => ({
    queryKey: ["rc-prices"],
    queryFn: async () => [{ duration: 1, price: 10 }]
  }),
  getRcDelegationActiveQueryOptions: () => ({ queryKey: ["rc-active"], queryFn: async () => ({}) }),
  getPointsQueryOptions: () => ({ queryKey: ["points"], queryFn: async () => ({ points: "100.000" }) })
}));

import { RcTopupDialog } from "@/features/shared/rc-topup/rc-topup-dialog";

describe("RcTopupDialog", () => {
  beforeEach(() => {
    setupModalContainers();
    vi.mocked(useActiveAccount).mockReturnValue({
      activeUser: { username: "alice" }
    } as unknown as ReturnType<typeof useActiveAccount>);
  });
  afterEach(cleanupModalContainers);

  it("shows why a top-up failed and stays on the form", async () => {
    h.topup.mockRejectedValue(new Error("top-up refused"));
    renderWithQueryClient(<RcTopupDialog onHide={vi.fn()} />);
    const next = await screen.findByRole("button", { name: "g.next" });
    await waitFor(() => expect(next).toBeEnabled());
    fireEvent.click(next);
    await waitFor(() => expect(h.error).toHaveBeenCalledTimes(1));
    expect(h.error.mock.calls[0][0]).toContain("top-up refused");
    expect(screen.getByRole("button", { name: "g.next" })).toBeEnabled();
  });
});
