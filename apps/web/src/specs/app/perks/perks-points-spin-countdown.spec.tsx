import "@testing-library/jest-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, render } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

vi.mock("@ecency/sdk", () => ({
  getGameStatusCheckQueryOptions: () => ({
    queryKey: ["spin"],
    queryFn: () => new Promise(() => undefined)
  })
}));
vi.mock("@/utils", async () => ({
  getAccessToken: () => "token",
  useCountdown: (await vi.importActual<typeof import("@/utils/use-countdown")>("@/utils/use-countdown"))
    .useCountdown
}));
vi.mock("@/core/hooks/use-active-account", () => ({
  useActiveAccount: () => ({ activeUser: { username: "alice" } })
}));

import { PerksPointsSpinCountdown } from "@/app/perks/components/perks-points-spin-countdown";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

const wait = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));

it("counts down to the next spin after the last one was used", async () => {
  const client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity } } });
  client.setQueryData(["spin"], { remaining: 1 });
  const { container } = render(
    <QueryClientProvider client={client}>
      <PerksPointsSpinCountdown />
    </QueryClientProvider>
  );
  await wait(3000);
  expect(container).toHaveTextContent("perks.spin-now");

  client.setQueryData(["spin"], { wait_secs: 100 });
  await wait(0);
  await wait(5000);
  expect(container).toHaveTextContent("perks.next-spin 0:1:35");
});
