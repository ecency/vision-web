import "@testing-library/jest-dom";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { expect, test, vi } from "vitest";
import { AssetOperation } from "@ecency/sdk";
import { renderWithQueryClient } from "@/specs/test-utils";
import { WalletOperationsTransfer } from "@/features/wallet/operations/wallet-operations-transfer";

vi.mock("@/utils", async () => ({ ...(await vi.importActual<object>("@/utils")) }));
vi.mock("@ecency/sdk", async () => ({
  ...(await vi.importActual<typeof import("@ecency/sdk")>("@ecency/sdk")),
  getAccountWalletAssetInfoQueryOptions: () => ({
    queryKey: ["spec", "asset-info"],
    queryFn: () => ({ name: "HBD", title: "Hive Dollar", price: 1, accountBalance: 20, parts: [] })
  }),
  getDynamicPropsQueryOptions: () => ({
    queryKey: ["spec", "props"],
    queryFn: () => ({ hivePerMVests: 500 })
  })
}));
vi.mock("@/features/wallet/operations/wallet-opearation-card", () => ({
  WalletOperationCard: ({ label, balance, editable }: { label: string; balance?: number; editable?: boolean }) => (
    <>
      <div>{`${label}:${balance}`}</div>
      {editable && <div>{`${label} can be changed`}</div>}
    </>
  )
}));

// A conversion has no recipient (#2305): the amount alone is enough.
test("a conversion can be continued with an amount alone", async () => {
  const onSubmit = vi.fn();
  renderWithQueryClient(
    <WalletOperationsTransfer
      asset="HBD"
      username="alice"
      operation={AssetOperation.Convert}
      showSubmit={true}
      onSubmit={onSubmit}
    />
  );
  await screen.findByText("from:20");
  // The chain knows no other account here, so none can be entered.
  expect(screen.queryByText("to can be changed")).toBeNull();
  fireEvent.change(screen.getByRole("spinbutton"), { target: { value: "5" } });
  const submit = screen.getByRole("button", { name: /g.continue/ });
  await waitFor(() => expect(submit).toBeEnabled());
  fireEvent.click(submit);
  await waitFor(() =>
    expect(onSubmit).toHaveBeenCalledWith(
      expect.objectContaining({ to: "alice", amount: "5.000 HBD" })
    )
  );
});
