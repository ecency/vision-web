import { beforeEach, describe, expect, it, vi } from "vitest";

const ensureMattermostUser = vi.hoisted(() => vi.fn());
vi.mock("@/server/mattermost", async () => ({
  ...(await vi.importActual<object>("@/server/mattermost")),
  ensureMattermostUser
}));
vi.mock("@/server/hivesigner-verify", () => ({
  verifyHsAccessToken: async () => ({ ok: true, username: "helper" })
}));
vi.mock("@ecency/sdk", () => ({
  getAccountSubscriptionsQueryOptions: () => ({ queryKey: ["s"], queryFn: async () => [] })
}));

import { POST } from "@/app/api/mattermost/bootstrap/route";
import { ChatAccountReservedError } from "@/server/mattermost";

const bootstrap = () =>
  POST(
    new Request("http://localhost/api/mattermost/bootstrap", {
      method: "POST",
      body: JSON.stringify({ username: "helper", accessToken: "t" })
    })
  );

describe("a chat account that cannot be used", () => {
  beforeEach(() => {
    ensureMattermostUser.mockReset();
  });

  // Anything in the 5xx range reads as an outage, and the client asks again.
  it("is answered as refused", async () => {
    ensureMattermostUser.mockRejectedValue(new ChatAccountReservedError("helper"));
    const response = await bootstrap();
    expect(response.status).toBe(403);
    expect(response.cookies.getAll()).toEqual([]);
  });
});
