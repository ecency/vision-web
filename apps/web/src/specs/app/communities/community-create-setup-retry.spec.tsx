import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { useActiveAccount } from "@/core/hooks/use-active-account";

const h = vi.hoisted(() => ({
  params: "",
  push: vi.fn(),
  paid: 0,
  renew: vi.fn(),
  setRole: vi.fn(),
  update: vi.fn(),
  updateAccount: vi.fn(),
  activity: vi.fn(async () => undefined),
  toSign: undefined as unknown
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: h.push }),
  useSearchParams: () => new URLSearchParams(h.params)
}));
vi.mock("@tanstack/react-query", async () => ({
  ...(await vi.importActual<Record<string, unknown>>("@tanstack/react-query")),
  useQuery: () => ({ data: "3.000 HIVE" })
}));
vi.mock("@ecency/sdk", async () => ({
  ...(await vi.importActual<Record<string, unknown>>("@ecency/sdk")),
  hsTokenRenew: h.renew,
  useSetCommunityRole: (community: string) => ({
    mutateAsync: (payload: object) => h.setRole({ community, ...payload })
  }),
  useUpdateCommunity: (community: string) => ({
    mutateAsync: (payload: object) => h.update({ community, ...payload })
  }),
  useAccountUpdate: () => ({ mutateAsync: h.updateAccount }),
  EcencyAnalytics: { useRecordActivity: () => ({ mutateAsync: h.activity }) }
}));
vi.mock("@/providers/sdk", () => ({ getWebBroadcastAdapter: () => ({}) }));
vi.mock("@/api/mutations", () => ({
  useHsLoginRefresh: () => ({ mutateAsync: ({ code }: { code: string }) => h.renew(code) })
}));
vi.mock("@/core/global-store", () => ({
  useGlobalStore: (pick: (s: Record<string, unknown>) => unknown) => pick({ addUser: vi.fn() })
}));
vi.mock("@/utils", async () => ({
  ...(await vi.importActual<Record<string, unknown>>("@/utils")),
  delay: async () => undefined,
  getAccessToken: () => ""
}));
vi.mock("@/app/communities/create/_components/community-create-details-step", () => ({
  CommunityCreateDetailsStep: ({ onContinue }: { onContinue: () => void }) => (
    <button onClick={onContinue}>details</button>
  )
}));
vi.mock("@/app/communities/create/_components/community-create-account-step", () => ({
  CommunityCreateAccountStep: (props: {
    onSubmit: () => void;
    setDefaultBeneficiary: (value: { username: string; reward: number }) => void;
  }) => (
    <>
      <button onClick={props.onSubmit}>account</button>
      <button onClick={() => props.setDefaultBeneficiary({ username: "carol", reward: 5.1 })}>
        share
      </button>
    </>
  )
}));
// The step that broadcasts account_create, and with it pays the fee.
vi.mock("@/app/communities/create/_components/community-create-sign-step", () => ({
  CommunityCreateSignStep: (props: {
    onSubmit: (code: string) => Promise<void>;
    beneficiary?: object;
  }) => {
    h.toSign = props.beneficiary;
    return (
      <button
        onClick={() => {
          h.paid++;
          void props.onSubmit("the-code");
        }}
      >
        sign
      </button>
    );
  }
}));

import { CreateCommunityPage } from "@/app/communities/create/_page";
import { CommunityCreateHsPage } from "@/app/communities/create-hs/_page";
import * as ls from "@/utils/local-storage";

const as = (username?: string) =>
  vi.mocked(useActiveAccount).mockReturnValue({ activeUser: username ? { username } : null } as never);
const settle = () => act(async () => void (await new Promise((resolve) => setTimeout(resolve, 10))));
const retry = async () => {
  fireEvent.click(screen.getByText("g.try-again"));
  await settle();
};
const isFailed = () => screen.queryByText("communities-create.setup-failed") !== null;
const isDone = () => screen.queryByText("communities-create.done") !== null;
const down = () => Promise.reject(new Error("down"));

beforeEach(() => {
  localStorage.clear();
  document.cookie = "active_user=; expires=Thu, 01 Jan 1970 00:00:00 GMT";
  h.params = "code=the-code&title=Cats&about=All+cats";
  h.paid = 0;
  h.push.mockReset();
  for (const step of [h.setRole, h.update, h.updateAccount]) step.mockReset().mockResolvedValue(undefined);
  h.renew.mockReset().mockResolvedValue({
    username: "hive-123456",
    access_token: "a",
    refresh_token: "r",
    expires_in: 1
  });
  as("alice");
});

const saveAccount = () => {
  ls.set("active_user", "alice");
  ls.set("user_alice", "record");
};

describe("back from HiveSigner", () => {
  it("goes on once the saved account is restored after a full page load", async () => {
    saveAccount();
    as(undefined);
    const view = render(<CommunityCreateHsPage />);
    await settle();
    expect(h.push).not.toHaveBeenCalled();
    as("alice");
    view.rerender(<CommunityCreateHsPage />);
    await settle();
    expect(h.renew).toHaveBeenCalledTimes(1);
    expect(h.setRole).toHaveBeenCalledWith({ community: "hive-123456", account: "alice", role: "admin" });
    expect(h.update).toHaveBeenCalledWith(
      expect.objectContaining({ community: "hive-123456", title: "Cats", about: "All cats" })
    );
    expect(isDone()).toBe(true);
  });

  it("makes the account that paid the admin, though another was restored", async () => {
    h.params += "&creator=alice";
    as("bob");
    render(<CommunityCreateHsPage />);
    await settle();
    expect(h.setRole).toHaveBeenCalledWith({ community: "hive-123456", account: "alice", role: "admin" });
  });

  it("stores the default share that was typed, once, and tries only that again", async () => {
    h.params += "&beneficiary=carol&weight=510";
    h.updateAccount.mockImplementationOnce(down);
    render(<CommunityCreateHsPage />);
    await settle();
    expect([isFailed(), isDone()]).toEqual([true, false]);

    await retry();
    expect(isDone()).toBe(true);
    expect(h.update).toHaveBeenCalledTimes(1);
    expect(h.updateAccount).toHaveBeenCalledTimes(2);
    expect(h.updateAccount).toHaveBeenLastCalledWith({
      profile: { beneficiary: { account: "carol", weight: 510 } }
    });
  });

  it.each(["", "&beneficiary=&weight=0", "&beneficiary=carol&weight=0", "&beneficiary=No!&weight=5"])(
    "stores no share for %j",
    async (share) => {
      h.params += share;
      render(<CommunityCreateHsPage />);
      await settle();
      expect(isDone()).toBe(true);
      expect(h.updateAccount).not.toHaveBeenCalled();
    }
  );

  it("sends the title and the about without blanks at their ends", async () => {
    h.params = "code=the-code&title=Cats+&about=+All+cats";
    render(<CommunityCreateHsPage />);
    await settle();
    expect(h.update).toHaveBeenCalledWith(
      expect.objectContaining({ title: "Cats", about: "All cats" })
    );
  });

  it("leaves without a code, and without a saved account", async () => {
    h.params = "";
    render(<CommunityCreateHsPage />);
    await settle();
    expect(h.push).toHaveBeenCalledWith("/");

    h.push.mockReset();
    h.params = "code=the-code";
    as(undefined);
    render(<CommunityCreateHsPage />);
    await settle();
    expect(h.push).toHaveBeenCalledWith("/");
    expect(h.renew).not.toHaveBeenCalled();
  });

  it.each(["renew", "setRole", "update"] as const)("tries only a failed step again: %s", async (step) => {
    h[step].mockImplementationOnce(down);
    render(<CommunityCreateHsPage />);
    await settle();
    expect(isFailed()).toBe(true);
    await retry();
    expect(isDone()).toBe(true);
    expect(isFailed()).toBe(false);
    for (const each of ["renew", "setRole", "update"] as const) {
      expect(h[each]).toHaveBeenCalledTimes(each === step ? 2 : 1);
    }
  });
});

describe("after the community account was created", () => {
  async function createCommunity() {
    render(<CreateCommunityPage />);
    for (const step of ["details", "account", "sign"]) {
      fireEvent.click(screen.getByText(step));
      await settle();
    }
  }

  it.each(["renew", "setRole", "update"] as const)(
    "a failed step is shown and tried again without paying again: %s",
    async (step) => {
      h[step].mockImplementationOnce(down);
      await createCommunity();
      expect(isFailed()).toBe(true);
      expect(screen.queryByText("sign")).toBeNull();
      await retry();
      expect(isDone()).toBe(true);
      expect(h.paid).toBe(1);
      for (const each of ["renew", "setRole", "update"] as const) {
        expect(h[each]).toHaveBeenCalledTimes(each === step ? 2 : 1);
      }
    }
  );

  it("makes the account that paid the admin, though another is active at the retry", async () => {
    h.setRole.mockImplementationOnce(down);
    await createCommunity();
    as("bob");
    await retry();
    expect(h.setRole).toHaveBeenLastCalledWith(expect.objectContaining({ account: "alice" }));
  });

  it("stores the default share that was typed, whichever way the account is paid", async () => {
    render(<CreateCommunityPage />);
    for (const step of ["details", "share", "account", "sign"]) {
      fireEvent.click(screen.getByText(step));
      await settle();
    }
    // HiveSigner takes it along, the other ways come back to this page
    expect(h.toSign).toEqual({ account: "carol", weight: 510 });
    expect(h.updateAccount).toHaveBeenCalledWith({
      profile: { beneficiary: { account: "carol", weight: 510 } }
    });
    expect(isDone()).toBe(true);
  });
});
