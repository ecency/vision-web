import { render, screen } from "@testing-library/react";
import "@testing-library/jest-dom";
import { expect, it, vi } from "vitest";
import { BuyWithHiveSuccess } from "@/app/perks/points/buy-with-hive/_components/buy-with-hive-success";
import { useActiveAccount } from "@/core/hooks/use-active-account";

it("says that the payment was sent, not that the Points are there", () => {
  vi.mocked(useActiveAccount).mockReturnValue({
    activeUser: { username: "alice" }
  } as unknown as ReturnType<typeof useActiveAccount>);
  render(<BuyWithHiveSuccess />);
  expect(screen.getByText("perks.buy-points-hive-sent-title")).toBeInTheDocument();
  expect(screen.getByText("perks.buy-points-hive-sent-description")).toBeInTheDocument();
});
