import i18next from "i18next";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { renderWithQueryClient } from "@/specs/test-utils";

// One-click HBD pay: clicking "Pay with Hive" must broadcast the EXACT payment instructions
// (to / amount / memo) through the user's transfer mutation, then poll the tenant and advance to
// success once it is active. i18next is globally mocked to echo keys, so we match on key strings.

// Hoisted so the vi.mock factories (which run before top-level consts initialize) can reference them.
const mocks = vi.hoisted(() => ({
  activeUser: { username: "alice" } as { username: string } | null,
  mutateAsync: vi.fn(),
  authLoginType: "keychain" as string,
  accessToken: undefined as string | undefined,
  profiles: {} as Record<string, any>,
  hostingApi: {
    paymentMethods: vi.fn(),
    templates: vi.fn(),
    createTenant: vi.fn(),
    paymentInstructions: vi.fn(),
    tenant: vi.fn(),
    tenantsByOwner: vi.fn(),
    mintHandoff: vi.fn(),
    composeConfig: vi.fn(),
    health: vi.fn()
  }
}));
const { mutateAsync, hostingApi } = mocks;

vi.mock("@/api/sdk-mutations", () => ({
  useTransferMutation: () => ({ mutateAsync: mocks.mutateAsync })
}));

vi.mock("@/features/hosting-signup/hosting-api", async () => {
  const actual = await vi.importActual<any>("@/features/hosting-signup/hosting-api");
  return { ...actual, hostingApi: mocks.hostingApi };
});

vi.mock("@/core/hooks/use-active-account", () => ({
  useActiveAccount: () => ({ activeUser: mocks.activeUser })
}));

// getLoginType drives whether the in-page one-click button is offered: Keychain-family extensions
// sign in-page, while HiveSigner/keychain-mobile redirect and must fall back to manual.
vi.mock("@/utils/user-token", () => ({
  getLoginType: () => mocks.authLoginType,
  getAccessToken: () => mocks.accessToken,
  ensureValidToken: vi.fn(async () => mocks.accessToken)
}));

vi.mock("@/core/global-store", () => ({
  useGlobalStore: (selector: (s: any) => unknown) => selector({ toggleUiProp: vi.fn() })
}));
vi.mock("@/features/hosting-signup/custom-domain-manager", () => ({
  CustomDomainManager: ({ tenant }: { tenant?: string }) => (
    <div>
      <div>custom-domain-manager</div>
      <div>{`manager-target:${tenant ?? "own"}`}</div>
    </div>
  )
}));

import { HostingSignup } from "@/features/hosting-signup/hosting-signup";
import { getAccountFullQueryOptions } from "@ecency/sdk";

const INSTRUCTIONS = { to: "ecency.hosting", amount: "2.000 HBD", memo: "blog:alice" };

describe("HostingSignup one-click HBD pay", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.activeUser = { username: "alice" };
    sessionStorage.clear();
    localStorage.clear();
    window.history.replaceState(null, "", "/"); // clear any ?resume= from a prior test
    mocks.authLoginType = "keychain";
    mocks.accessToken = "tok-alice";
    hostingApi.mintHandoff.mockResolvedValue({
      code: "hand-off-code-1234567890abcdef",
      username: "alice",
      expiresAt: new Date(Date.now() + 300000).toISOString()
    });
    hostingApi.composeConfig.mockResolvedValue({
      config: { version: 1, configuration: { general: {}, instanceConfiguration: {} } }
    });
    hostingApi.health.mockResolvedValue({ version: "untagged", sha: "abc1234def" });
    // Card disabled so the payment step defaults to the HBD rail (where the one-click lives).
    hostingApi.paymentMethods.mockResolvedValue({
      hbd: { enabled: true, monthly: "2.000", account: "ecency.hosting" },
      x402: { enabled: false, monthly: "2.000" },
      card: { enabled: false, monthlyUsdCents: 200 }
    });
    hostingApi.createTenant.mockResolvedValue({
      tenant: {
        username: "alice",
        subscriptionStatus: "inactive",
        blogUrl: "https://alice.blogs.ecency.com"
      }
    });
    hostingApi.paymentInstructions.mockResolvedValue(INSTRUCTIONS);
    hostingApi.templates.mockResolvedValue({
      templates: [
        {
          id: "medium",
          name: "Medium",
          tagline: "Clean",
          isDefault: true,
          colors: { background: "#fff", surface: "#fafafa", accent: "#111", text: "#111" },
          headingStyle: "serif"
        },
        {
          id: "magazine",
          name: "Magazine",
          tagline: "Editorial",
          isDefault: false,
          colors: { background: "#faf8f5", surface: "#f5f2ed", accent: "#8b4513", text: "#2c2825" },
          headingStyle: "serif"
        }
      ]
    });
    // First activation: no baseline expiry, so "active" alone confirms.
    hostingApi.tenant.mockResolvedValue({
      username: "alice",
      owner: "alice",
      subscriptionStatus: "active",
      subscriptionExpiresAt: "2026-08-16T00:00:00.000Z"
    });
    mutateAsync.mockResolvedValue({ id: "tx1" });
  });

  it("resumes to payment from a ?resume= deep-link WITHOUT re-sending creation", async () => {
    hostingApi.tenantsByOwner.mockResolvedValue({
      tenants: [{ username: "alice", type: "blog", subscriptionStatus: "inactive", owner: "alice" }]
    });
    window.history.replaceState(null, "", "/hosting?resume=alice");
    renderWithQueryClient(<HostingSignup />);
    // Straight to the payment step: the reservation exists and its saved
    // customization must survive a resume click, so no createTenant is sent
    // (a re-create from this flow's empty customize state would refresh the
    // reservation with defaults). The resume param is consumed from the URL.
    await screen.findByRole("button", { name: "hosting.pay-hbd-oneclick" });
    expect(hostingApi.createTenant).not.toHaveBeenCalled();
    expect(window.location.search).toBe("");
  });

  it.each(["active", "expired"])("renews an %s blog from a ?resume= deep-link", async (subscriptionStatus) => {
    const expiry = new Date(Date.now() + (subscriptionStatus === "active" ? 1 : -1) * 86_400_000).toISOString();
    hostingApi.tenantsByOwner.mockResolvedValue({
      tenants: [
        {
          username: "alice",
          owner: "alice",
          type: "blog",
          subscriptionStatus,
          subscriptionPlan: "pro",
          customDomain: "blog.alice.example",
          subscriptionExpiresAt: expiry
        }
      ]
    });
    window.history.replaceState(null, "", "/hosting?resume=alice");
    renderWithQueryClient(<HostingSignup />);
    // The renewal step, on the plan the blog renews on, and no reservation is made.
    expect(await screen.findByText("hosting.custom-domain-plan-renewal")).toBeTruthy();
    expect(hostingApi.createTenant).not.toHaveBeenCalled();
    // A running blog is confirmed only once its expiry moved.
    if (subscriptionStatus !== "active") return;
    hostingApi.tenant.mockResolvedValue({ username: "alice", owner: "alice", subscriptionStatus, subscriptionExpiresAt: expiry });
    // The button does nothing until the payment instructions are there.
    const pay = await screen.findByRole("button", { name: "hosting.pay-hbd-oneclick" });
    await waitFor(() => expect(pay).toHaveProperty("disabled", false));
    fireEvent.click(pay);
    await waitFor(() =>
      expect(JSON.parse(sessionStorage.getItem(sessionStorage.key(0)!)!).baseline).toBe(expiry)
    );
    // Let the poll finish here, or it runs on into the next tests.
    hostingApi.tenant.mockResolvedValue({
      username: "alice", owner: "alice", subscriptionStatus, subscriptionExpiresAt: new Date(Date.now() + 35 * 86_400_000).toISOString()
    });
    await screen.findByText("hosting.success-title", undefined, { timeout: 8000 });
  }, 12_000);

  const days = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString();
  const PENDING = "ecency:hosting:pending-hbd";
  const owned = (over: Record<string, unknown> = {}) => ({
    username: "alice",
    owner: "alice",
    type: "blog",
    subscriptionStatus: "active",
    subscriptionPlan: "standard",
    subscriptionExpiresAt: days(5),
    ...over
  });

  it.each([
    ["at once", "alice"],
    ["after the login loads", null]
  ])("a payment pending for one blog does not pass for the renewal of another (%s)", async (_, first) => {
    const community = owned({ username: "hive-123456", type: "community", subscriptionStatus: "expired", subscriptionExpiresAt: days(-3) });
    sessionStorage.setItem(PENDING, JSON.stringify({ tenant: "alice", blogUrl: "https://alice.blogs.ecency.com", baseline: days(4) }));
    hostingApi.tenant.mockImplementation(async (name: string) => (name === "alice" ? owned() : community));
    hostingApi.tenantsByOwner.mockResolvedValue({ tenants: [community] });
    window.history.replaceState(null, "", "/hosting?resume=hive-123456");
    mocks.activeUser = first ? { username: first } : null;
    const view = renderWithQueryClient(<HostingSignup />);
    if (!first) {
      await new Promise((resolve) => setTimeout(resolve, 50));
      mocks.activeUser = { username: "alice" };
      view.rerender(<HostingSignup />);
    }
    await screen.findByText("hosting.pay-hbd-oneclick");
    // Kept: the payment is still on its way, and the next visit follows it up.
    expect(sessionStorage.getItem(PENDING)).not.toBeNull();
    expect(screen.queryByText("hosting.success-title")).toBeNull();
  });

  it("a payment confirmed by hand leaves no pending marker for the next renewal", async () => {
    hostingApi.tenant.mockResolvedValue(owned({ subscriptionExpiresAt: days(35) }));
    hostingApi.tenantsByOwner.mockResolvedValue({ tenants: [owned()] });
    window.history.replaceState(null, "", "/hosting?resume=alice");
    renderWithQueryClient(<HostingSignup />);
    const paid = await screen.findByText("hosting.ive-paid");
    // What a one-click payment leaves when it is not confirmed in time.
    sessionStorage.setItem(PENDING, JSON.stringify({ tenant: "alice", baseline: days(5) }));
    fireEvent.click(paid);
    await screen.findByText("hosting.success-title");
    expect(sessionStorage.getItem(PENDING)).toBeNull();
  });

  it("a payment confirmed by hand keeps the marker of a payment for another blog", async () => {
    const marker = JSON.stringify({ tenant: "hive-123456", baseline: null });
    hostingApi.tenant.mockResolvedValue(owned({ subscriptionExpiresAt: days(35) }));
    hostingApi.tenantsByOwner.mockResolvedValue({ tenants: [owned()] });
    window.history.replaceState(null, "", "/hosting?resume=alice");
    renderWithQueryClient(<HostingSignup />);
    const paid = await screen.findByText("hosting.ive-paid");
    sessionStorage.setItem(PENDING, marker);
    fireEvent.click(paid);
    await screen.findByText("hosting.success-title");
    expect(sessionStorage.getItem(PENDING)).toBe(marker);
  });

  it("a renewal that is read after the visitor moved on does not replace the name being paid for", async () => {
    mocks.activeUser = null;
    hostingApi.tenantsByOwner.mockResolvedValue({ tenants: [owned()] });
    window.history.replaceState(null, "", "/hosting?resume=alice");
    const view = renderWithQueryClient(<HostingSignup />);
    fireEvent.change(screen.getByPlaceholderText("yourname"), { target: { value: "bobby" } });
    fireEvent.click(screen.getByText("g.continue"));
    fireEvent.click(await screen.findByText("g.continue"));
    await screen.findByText("hosting.ive-paid");
    mocks.activeUser = { username: "alice" };
    view.rerender(<HostingSignup />);
    await waitFor(() => expect(hostingApi.tenantsByOwner).toHaveBeenCalled());
    await new Promise((resolve) => setTimeout(resolve, 50));
    const names = hostingApi.paymentInstructions.mock.calls.map(([name]) => name);
    expect(new Set(names)).toEqual(new Set(["bobby"]));
  });

  it("does not resume a suspended blog", async () => {
    hostingApi.tenantsByOwner.mockResolvedValue({
      tenants: [{ username: "alice", type: "blog", subscriptionStatus: "suspended", owner: "alice" }]
    });
    window.history.replaceState(null, "", "/hosting?resume=alice");
    renderWithQueryClient(<HostingSignup />);
    await waitFor(() => expect(hostingApi.tenantsByOwner).toHaveBeenCalled());
    await new Promise((r) => setTimeout(r, 50));
    expect(hostingApi.paymentInstructions).not.toHaveBeenCalled();
  });

  it("ignores a ?resume= for a name the user does not own (no reservation created)", async () => {
    hostingApi.tenantsByOwner.mockResolvedValue({ tenants: [] }); // alice owns nothing matching
    window.history.replaceState(null, "", "/hosting?resume=victim");
    renderWithQueryClient(<HostingSignup />);
    // Give the async owned-tenants check time to resolve, then assert no tenant was created and we
    // stayed on the first step.
    await waitFor(() => expect(hostingApi.tenantsByOwner).toHaveBeenCalled());
    expect(hostingApi.createTenant).not.toHaveBeenCalled();
    expect(screen.queryByRole("button", { name: "hosting.pay-hbd-oneclick" })).toBeNull();
  });

  it("fetches custom-domain (:domain) HBD instructions when the add-on is toggled", async () => {
    renderWithQueryClient(<HostingSignup />);
    fireEvent.click(screen.getByText("g.continue"));
    fireEvent.click(await screen.findByText("g.continue"));
    // Standard HBD instructions are fetched first (domain = false).
    await waitFor(() =>
      expect(hostingApi.paymentInstructions).toHaveBeenCalledWith("alice", 1, false)
    );
    // Toggle the custom-domain add-on -> instructions are re-fetched with domain = true so the
    // memo/price reflect the one-step :domain tier on the HBD rail (no steer to card).
    fireEvent.click(await screen.findByText("hosting.custom-domain-option"));
    await waitFor(() =>
      expect(hostingApi.paymentInstructions).toHaveBeenCalledWith("alice", 1, true)
    );
  });

  it.each([
    ["pro", true],
    ["standard", false]
  ])("after a custom-domain payment, offers domain setup only on the plan the blog is on (%s)", async (plan, offered) => {
    // A custom-domain payment that could not cover the difference for a running term is kept
    // as standard time; that blog cannot attach a domain, so the setup is not offered.
    hostingApi.paymentInstructions.mockImplementation(async (_u: string, _m: number, domain: boolean) =>
      domain ? { ...INSTRUCTIONS, amount: "3.000 HBD", memo: "blog:alice:domain" } : INSTRUCTIONS
    );
    hostingApi.tenant.mockResolvedValue({
      username: "alice",
      owner: "alice",
      subscriptionStatus: "active",
      subscriptionPlan: plan,
      subscriptionExpiresAt: "2026-08-16T00:00:00.000Z"
    });
    renderWithQueryClient(<HostingSignup />);
    fireEvent.click(screen.getByText("g.continue"));
    fireEvent.click(await screen.findByText("g.continue"));
    fireEvent.click(await screen.findByText("hosting.custom-domain-option"));
    await waitFor(() => expect(i18next.t).toHaveBeenCalledWith("hosting.pay-hbd-oneclick", { amount: "3.000" }));
    const payBtn = (await screen.findByRole("button", { name: "hosting.pay-hbd-oneclick" })) as HTMLButtonElement;
    await waitFor(() => expect(payBtn.disabled).toBe(false));
    fireEvent.click(payBtn);
    await screen.findByText("hosting.success-title");
    if (offered) {
      expect(await screen.findByText("custom-domain-manager")).toBeTruthy();
      expect(screen.queryByText("hosting.custom-domain-kept-standard")).toBeNull();
    } else {
      expect(await screen.findByText("hosting.custom-domain-kept-standard")).toBeTruthy();
      expect(screen.queryByText("custom-domain-manager")).toBeNull();
    }
  });

  it("offers only HBD for a custom domain on a running standard term", async () => {
    // A card product has a fixed price and cannot carry the premium for the
    // months left, so that case is paid in HBD, whose quote includes it.
    hostingApi.paymentMethods.mockResolvedValue({
      hbd: { enabled: true, monthly: "2.000", account: "ecency.hosting" },
      x402: { enabled: false, monthly: "2.000" },
      card: { enabled: true, monthlyUsdCents: 200 }
    });
    hostingApi.createTenant.mockRejectedValue(new Error("Username already registered"));
    hostingApi.tenant.mockResolvedValue({
      username: "alice",
      owner: "alice",
      subscriptionStatus: "active",
      subscriptionPlan: "standard",
      subscriptionExpiresAt: new Date(Date.now() + 300 * 86400000).toISOString()
    });
    renderWithQueryClient(<HostingSignup />);
    fireEvent.click(screen.getByText("g.continue"));
    fireEvent.click(await screen.findByText("g.continue"));

    expect(await screen.findByText("hosting.pay-card")).toBeTruthy();
    fireEvent.click(await screen.findByText("hosting.custom-domain-option"));
    await waitFor(() => expect(screen.queryByText("hosting.pay-card")).toBeNull());
    expect(screen.getByText("hosting.custom-domain-upgrade-hbd-only")).toBeTruthy();
    // Turning the add-on off offers card again.
    fireEvent.click(screen.getByText("hosting.custom-domain-option"));
    expect(await screen.findByText("hosting.pay-card")).toBeTruthy();
  });

  it("keeps card for a custom domain on a new or expired blog", async () => {
    hostingApi.paymentMethods.mockResolvedValue({
      hbd: { enabled: true, monthly: "2.000", account: "ecency.hosting" },
      x402: { enabled: false, monthly: "2.000" },
      card: { enabled: true, monthlyUsdCents: 200 }
    });
    hostingApi.createTenant.mockRejectedValue(new Error("Username already registered"));
    hostingApi.tenant.mockResolvedValue({
      username: "alice",
      owner: "alice",
      subscriptionStatus: "expired",
      subscriptionPlan: "standard",
      subscriptionExpiresAt: "2026-08-01T00:00:00.000Z"
    });
    renderWithQueryClient(<HostingSignup />);
    fireEvent.click(screen.getByText("g.continue"));
    fireEvent.click(await screen.findByText("g.continue"));
    fireEvent.click(await screen.findByText("hosting.custom-domain-option"));
    expect(await screen.findByText("hosting.pay-card")).toBeTruthy();
    expect(screen.queryByText("hosting.custom-domain-upgrade-hbd-only")).toBeNull();
  });

  it("shows the quoted amount, premium for the current term included, on the pay button", async () => {
    // An active standard blog with time left: the add-on quote carries the
    // premium for the months left, so the label must show what is sent.
    hostingApi.paymentInstructions.mockImplementation(async (_u: string, _m: number, domain: boolean) =>
      domain
        ? { ...INSTRUCTIONS, amount: "15.000 HBD", memo: "blog:alice:domain", upgradePremium: "12.000 HBD" }
        : INSTRUCTIONS
    );
    renderWithQueryClient(<HostingSignup />);
    fireEvent.click(screen.getByText("g.continue"));
    fireEvent.click(await screen.findByText("g.continue"));
    fireEvent.click(await screen.findByText("hosting.custom-domain-option"));

    await waitFor(() =>
      expect(i18next.t).toHaveBeenCalledWith("hosting.pay-hbd-oneclick", { amount: "15.000" })
    );
    expect(i18next.t).toHaveBeenCalledWith("hosting.custom-domain-term-premium", { amount: "12.000" });
    expect(await screen.findByText("hosting.custom-domain-term-premium")).toBeTruthy();
  });

  it("broadcasts the exact transfer and advances to success", async () => {
    renderWithQueryClient(<HostingSignup />);

    // Username step (username pre-filled with the active account) -> configure -> payment.
    fireEvent.click(screen.getByText("g.continue"));
    fireEvent.click(await screen.findByText("g.continue")); // configure step's Continue

    // The one-click button appears once payment instructions load and enable it.
    const payBtn = (await screen.findByRole("button", {
      name: "hosting.pay-hbd-oneclick"
    })) as HTMLButtonElement;
    await waitFor(() => expect(payBtn.disabled).toBe(false));

    fireEvent.click(payBtn);

    await waitFor(() =>
      expect(mutateAsync).toHaveBeenCalledWith({
        to: INSTRUCTIONS.to,
        amount: INSTRUCTIONS.amount,
        memo: INSTRUCTIONS.memo
      })
    );
    // Poll saw an active tenant -> success screen (findByText throws if absent).
    await screen.findByText("hosting.success-title");

    // The primary action lands the owner on their site with setup pending and
    // the session carried as a FRAGMENT token, attached at CLICK time only: the
    // at-rest href must stay credential-free ("Copy link address" on the most
    // prominent button must never yield a bearer).
    const customize = screen.getByText("hosting.customize-your-blog") as HTMLAnchorElement;
    expect(customize.getAttribute("href")).toBe("https://alice.blogs.ecency.com/?setup=1");
    const open = vi.spyOn(window, "open").mockImplementation(() => null);
    // Let the mount mint land, then make any FURTHER mint hang: the re-mint
    // a click triggers must not hand the second click a code again.
    await waitFor(() => expect(hostingApi.mintHandoff).toHaveBeenCalledWith("tok-alice"));
    hostingApi.mintHandoff.mockReturnValue(new Promise(() => {}));
    // The minted code resolves asynchronously into state, so retry the click
    // until it lands. Only the one-time code travels in the URL; the bearer
    // stays out of it entirely.
    await waitFor(() => {
      fireEvent.click(customize);
      expect(open).toHaveBeenCalledWith(
        "https://alice.blogs.ecency.com/?setup=1#hc=hand-off-code-1234567890abcdef",
        "_blank",
        "noopener,noreferrer"
      );
    });

    // The click consumed the code (the instance's exchange deletes it): an
    // immediate second click must not replay it, only re-mint for later.
    open.mockClear();
    fireEvent.click(customize);
    expect(open).not.toHaveBeenCalled();
    // The tokened URL replaced the default navigation; the clean href never
    // gained the fragment.
    expect(customize.getAttribute("href")).toBe("https://alice.blogs.ecency.com/?setup=1");
  });

  it("never opens a code past its server TTL", async () => {
    // A stalled refresh must not leave a dead code clickable: the click takes
    // the fallback navigation and mints a replacement instead.
    hostingApi.mintHandoff.mockResolvedValue({
      code: "expired-code",
      username: "alice",
      expiresAt: new Date(Date.now() - 1000).toISOString()
    });
    hostingApi.tenantsByOwner.mockResolvedValue({ tenants: [] });
    renderWithQueryClient(<HostingSignup />);
    fireEvent.click(screen.getByText("g.continue"));
    fireEvent.click(await screen.findByText("g.continue"));
    const payBtn = (await screen.findByRole("button", {
      name: "hosting.pay-hbd-oneclick"
    })) as HTMLButtonElement;
    await waitFor(() => expect(payBtn.disabled).toBe(false));
    fireEvent.click(payBtn);
    await screen.findByText("hosting.success-title");
    await waitFor(() => expect(hostingApi.mintHandoff).toHaveBeenCalled());

    const customize = screen.getByText("hosting.customize-your-blog") as HTMLAnchorElement;
    const open = vi.spyOn(window, "open").mockImplementation(() => null);
    fireEvent.click(customize);
    expect(open).not.toHaveBeenCalled();
  });

  it("falls back to the credential-free href when minting fails", async () => {
    // The hosting API is down: no code means the default navigation, never a
    // bearer smuggled back into the URL as a substitute.
    hostingApi.mintHandoff.mockRejectedValue(new Error("api down"));
    hostingApi.tenantsByOwner.mockResolvedValue({ tenants: [] });
    renderWithQueryClient(<HostingSignup />);
    fireEvent.click(screen.getByText("g.continue"));
    fireEvent.click(await screen.findByText("g.continue"));
    const payBtn = (await screen.findByRole("button", {
      name: "hosting.pay-hbd-oneclick"
    })) as HTMLButtonElement;
    await waitFor(() => expect(payBtn.disabled).toBe(false));
    fireEvent.click(payBtn);
    await screen.findByText("hosting.success-title");
    await waitFor(() => expect(hostingApi.mintHandoff).toHaveBeenCalled());

    const customize = screen.getByText("hosting.customize-your-blog") as HTMLAnchorElement;
    expect(customize.getAttribute("href")).toBe("https://alice.blogs.ecency.com/?setup=1");
    const open = vi.spyOn(window, "open").mockImplementation(() => null);
    fireEvent.click(customize);
    expect(open).not.toHaveBeenCalled();
  });

  it("falls back to a plain setup intent when no access token is stored", async () => {
    mocks.accessToken = undefined;
    hostingApi.tenantsByOwner.mockResolvedValue({ tenants: [] });
    renderWithQueryClient(<HostingSignup />);
    fireEvent.click(screen.getByText("g.continue"));
    fireEvent.click(await screen.findByText("g.continue"));
    const payBtn = (await screen.findByRole("button", {
      name: "hosting.pay-hbd-oneclick"
    })) as HTMLButtonElement;
    await waitFor(() => expect(payBtn.disabled).toBe(false));
    fireEvent.click(payBtn);
    await screen.findByText("hosting.success-title");
    const customize = screen.getByText("hosting.customize-your-blog") as HTMLAnchorElement;
    expect(customize.getAttribute("href")).toBe("https://alice.blogs.ecency.com/?setup=1");
    // Without a token the click takes the default navigation (no window.open).
    const open = vi.spyOn(window, "open").mockImplementation(() => null);
    fireEvent.click(customize);
    expect(open).not.toHaveBeenCalled();
  });

  it("offers the instance-side OAuth fallback for Hivesigner sessions", async () => {
    // A hivesigner login's at-rest href carries the login hint (safe, not a
    // credential), so a middle-click or a failed token read still lands the
    // owner in a login flow instead of stranding them logged out. Hivesigner
    // logins have no one-click pay button, so the flow is driven as keychain
    // and the login type flips before the success render computes the href.
    mocks.accessToken = undefined;
    hostingApi.tenantsByOwner.mockResolvedValue({ tenants: [] });
    renderWithQueryClient(<HostingSignup />);
    fireEvent.click(screen.getByText("g.continue"));
    fireEvent.click(await screen.findByText("g.continue"));
    const payBtn = (await screen.findByRole("button", {
      name: "hosting.pay-hbd-oneclick"
    })) as HTMLButtonElement;
    await waitFor(() => expect(payBtn.disabled).toBe(false));
    fireEvent.click(payBtn);
    mocks.authLoginType = "hivesigner";
    await screen.findByText("hosting.success-title");
    const customize = screen.getByText("hosting.customize-your-blog") as HTMLAnchorElement;
    expect(customize.getAttribute("href")).toBe(
      "https://alice.blogs.ecency.com/?setup=1&login=hivesigner"
    );
  });

  it("does not broadcast until the user clicks pay (no accidental transfer)", async () => {
    renderWithQueryClient(<HostingSignup />);
    fireEvent.click(screen.getByText("g.continue"));
    fireEvent.click(await screen.findByText("g.continue"));
    await screen.findByText("hosting.pay-hbd-oneclick");
    expect(mutateAsync).not.toHaveBeenCalled();
  });

  it("resumes a pending payment left by a redirect and shows success once active", async () => {
    // A redirecting signer (or reload) left a marker; on mount we poll and confirm activation.
    sessionStorage.setItem(
      "ecency:hosting:pending-hbd",
      JSON.stringify({ tenant: "alice", blogUrl: "https://alice.blogs.ecency.com", baseline: null })
    );
    renderWithQueryClient(<HostingSignup />);
    await screen.findByText("hosting.success-title");
    // Marker is cleared after a successful resume.
    expect(sessionStorage.getItem("ecency:hosting:pending-hbd")).toBeNull();
  });

  it("after returning from a redirecting wallet, offers domain setup when the blog is on the custom-domain plan", async () => {
    // The add-on choice does not survive the redirect; the blog's plan decides.
    hostingApi.tenant.mockResolvedValue({
      username: "alice",
      owner: "alice",
      subscriptionStatus: "active",
      subscriptionPlan: "pro",
      subscriptionExpiresAt: "2026-08-16T00:00:00.000Z"
    });
    sessionStorage.setItem(
      "ecency:hosting:pending-hbd",
      JSON.stringify({ tenant: "alice", blogUrl: "https://alice.blogs.ecency.com", baseline: null })
    );
    renderWithQueryClient(<HostingSignup />);
    await screen.findByText("hosting.success-title");
    expect(await screen.findByText("custom-domain-manager")).toBeTruthy();
  });

  it("keeps the locked add-on on when the owner logs out and back in on the page", async () => {
    hostingApi.createTenant.mockRejectedValue(new Error("Username already registered"));
    hostingApi.tenant.mockResolvedValue({
      username: "alice",
      owner: "alice",
      subscriptionStatus: "active",
      subscriptionPlan: "pro",
      customDomain: "blog.alice.example",
      subscriptionExpiresAt: new Date(Date.now() + 40 * 86400000).toISOString()
    });
    const view = renderWithQueryClient(<HostingSignup />);
    fireEvent.click(screen.getByText("g.continue"));
    fireEvent.click(await screen.findByText("g.continue"));
    await screen.findByText("hosting.custom-domain-plan-renewal");
    mocks.activeUser = null;
    view.rerender(<HostingSignup />);
    mocks.activeUser = { username: "alice" };
    view.rerender(<HostingSignup />);
    // Back as the owner: the add-on is on again, so the card product and price are the plan's.
    expect(await screen.findByText("hosting.custom-domain-added")).toBeTruthy();
  });

  it("after a redirect for a community payment, reads and sets up the community that was paid for", async () => {
    hostingApi.tenant.mockImplementation(async (name: string) =>
      name === "hive-123456"
        ? { username: "hive-123456", owner: "alice", subscriptionStatus: "active", subscriptionPlan: "pro", subscriptionExpiresAt: "2026-08-16T00:00:00.000Z" }
        : { username: name, owner: name, subscriptionStatus: "active", subscriptionPlan: "standard", subscriptionExpiresAt: "2026-08-16T00:00:00.000Z" }
    );
    sessionStorage.setItem(
      "ecency:hosting:pending-hbd",
      JSON.stringify({ tenant: "hive-123456", blogUrl: "https://hive-123456.blogs.ecency.com", baseline: null })
    );
    renderWithQueryClient(<HostingSignup />);
    await screen.findByText("hosting.success-title");
    // The community's plan decides, not the owner's personal blog the form still names.
    expect(await screen.findByText("manager-target:hive-123456")).toBeTruthy();
    expect(hostingApi.tenant).toHaveBeenCalledWith("hive-123456");
  });

  it("after a redirect for a gift to someone else's blog, offers no domain setup", async () => {
    hostingApi.tenant.mockResolvedValue({
      username: "bob",
      owner: "bob",
      subscriptionStatus: "active",
      subscriptionPlan: "pro",
      subscriptionExpiresAt: "2026-08-16T00:00:00.000Z"
    });
    sessionStorage.setItem(
      "ecency:hosting:pending-hbd",
      JSON.stringify({ tenant: "bob", blogUrl: "https://bob.blogs.ecency.com", baseline: null })
    );
    renderWithQueryClient(<HostingSignup />);
    await screen.findByText("hosting.success-title");
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByText("custom-domain-manager")).toBeNull();
  });

  it("lifts a lock held only by time left once that time has passed", async () => {
    // No domain: the blog is on the plan only while its term runs; past expiry it renews as standard.
    hostingApi.createTenant.mockRejectedValue(new Error("Username already registered"));
    hostingApi.tenant.mockResolvedValue({
      username: "alice",
      owner: "alice",
      subscriptionStatus: "active",
      subscriptionPlan: "pro",
      customDomain: null,
      subscriptionExpiresAt: new Date(Date.now() + 1500).toISOString()
    });
    renderWithQueryClient(<HostingSignup />);
    fireEvent.click(screen.getByText("g.continue"));
    fireEvent.click(await screen.findByText("g.continue"));
    await screen.findByText("hosting.custom-domain-plan-renewal");
    await waitFor(() => expect(screen.queryByText("hosting.custom-domain-plan-renewal")).toBeNull(), { timeout: 4000 });
    const toggle = screen.getByText("hosting.custom-domain-option").closest("button") as HTMLButtonElement;
    expect(toggle.disabled).toBe(false);
  });

  it("does not lift the lock while a payment is in flight", async () => {
    hostingApi.createTenant.mockRejectedValue(new Error("Username already registered"));
    hostingApi.tenant.mockResolvedValue({
      username: "alice",
      owner: "alice",
      subscriptionStatus: "active",
      subscriptionPlan: "pro",
      customDomain: null,
      subscriptionExpiresAt: new Date(Date.now() + 1500).toISOString()
    });
    mutateAsync.mockImplementation(() => new Promise(() => {})); // the broadcast never settles
    renderWithQueryClient(<HostingSignup />);
    fireEvent.click(screen.getByText("g.continue"));
    fireEvent.click(await screen.findByText("g.continue"));
    await screen.findByText("hosting.custom-domain-plan-renewal");
    const payBtn = (await screen.findByRole("button", { name: "hosting.pay-hbd-oneclick" })) as HTMLButtonElement;
    await waitFor(() => expect(payBtn.disabled).toBe(false));
    fireEvent.click(payBtn);
    await new Promise((r) => setTimeout(r, 2500));
    // Past expiry, but the payment is still out: the add-on and its note stay as paid for.
    expect(screen.getByText("hosting.custom-domain-plan-renewal")).toBeTruthy();
  });

  it("keeps the lock when the blog was renewed elsewhere before the old expiry", async () => {
    hostingApi.createTenant.mockRejectedValue(new Error("Username already registered"));
    const first = {
      username: "alice",
      owner: "alice",
      subscriptionStatus: "active" as const,
      subscriptionPlan: "pro" as const,
      customDomain: null,
      subscriptionExpiresAt: new Date(Date.now() + 1500).toISOString()
    };
    hostingApi.tenant.mockResolvedValue(first);
    renderWithQueryClient(<HostingSignup />);
    fireEvent.click(screen.getByText("g.continue"));
    fireEvent.click(await screen.findByText("g.continue"));
    await screen.findByText("hosting.custom-domain-plan-renewal");
    // A gift or another tab renewed it meanwhile: a month more on the plan.
    hostingApi.tenant.mockResolvedValue({ ...first, subscriptionExpiresAt: new Date(Date.now() + 30 * 86400000).toISOString() });
    await new Promise((r) => setTimeout(r, 2500));
    expect(screen.getByText("hosting.custom-domain-plan-renewal")).toBeTruthy();
  });

  it("after a community payment resumes, offers its setup only to the community's owner", async () => {
    hostingApi.tenant.mockResolvedValue({
      username: "hive-123456", owner: "carol", subscriptionStatus: "active", subscriptionPlan: "pro",
      subscriptionExpiresAt: "2026-08-16T00:00:00.000Z"
    });
    sessionStorage.setItem(
      "ecency:hosting:pending-hbd",
      JSON.stringify({ tenant: "hive-123456", blogUrl: "https://hive-123456.blogs.ecency.com", baseline: null })
    );
    renderWithQueryClient(<HostingSignup />);
    await screen.findByText("hosting.success-title");
    await new Promise((r) => setTimeout(r, 50));
    // alice paid (a gift) but carol owns the community.
    expect(screen.queryByText("custom-domain-manager")).toBeNull();
  });

  it("does not offer domain setup when the plan cannot be read", async () => {
    hostingApi.tenant.mockResolvedValueOnce({
      username: "alice",
      owner: "alice",
      subscriptionStatus: "active",
      subscriptionPlan: "standard",
      subscriptionExpiresAt: "2026-08-16T00:00:00.000Z"
    });
    hostingApi.tenant.mockRejectedValue(new Error("network"));
    sessionStorage.setItem(
      "ecency:hosting:pending-hbd",
      JSON.stringify({ tenant: "alice", blogUrl: "https://alice.blogs.ecency.com", baseline: null })
    );
    renderWithQueryClient(<HostingSignup />);
    await screen.findByText("hosting.success-title");
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByText("custom-domain-manager")).toBeNull();
  });

  it("renews a blog that has a custom domain on the custom-domain plan, add-on locked on", async () => {
    // #2137: such a blog renews at the custom-domain rate whatever is chosen, so the page
    // shows that price and says how to go back to standard.
    hostingApi.createTenant.mockRejectedValue(new Error("Username already registered"));
    hostingApi.tenant.mockResolvedValue({
      username: "alice",
      owner: "alice",
      subscriptionStatus: "active",
      subscriptionPlan: "pro",
      customDomain: "blog.alice.example",
      subscriptionExpiresAt: new Date(Date.now() + 40 * 86400000).toISOString()
    });
    renderWithQueryClient(<HostingSignup />);
    fireEvent.click(screen.getByText("g.continue"));
    fireEvent.click(await screen.findByText("g.continue"));
    expect(await screen.findByText("hosting.custom-domain-plan-renewal")).toBeTruthy();
    // The domain is already set: no "add and verify it after checkout" line.
    expect(screen.queryByText("hosting.custom-domain-included-note")).toBeNull();
    const toggle = screen.getByText("hosting.custom-domain-option").closest("button") as HTMLButtonElement;
    expect(toggle.disabled).toBe(true);
    await waitFor(() => expect(hostingApi.paymentInstructions).toHaveBeenCalledWith("alice", 1, true));
  });

  it("locks the one-click button after a broadcast whose activation times out (no duplicate send)", async () => {
    hostingApi.tenant.mockResolvedValue({
      username: "alice",
      owner: "alice",
      subscriptionStatus: "inactive",
      subscriptionExpiresAt: null
    });
    renderWithQueryClient(<HostingSignup />);
    fireEvent.click(screen.getByText("g.continue"));
    fireEvent.click(await screen.findByText("g.continue"));
    const payBtn = (await screen.findByRole("button", {
      name: "hosting.pay-hbd-oneclick"
    })) as HTMLButtonElement;
    await waitFor(() => expect(payBtn.disabled).toBe(false));

    vi.useFakeTimers();
    fireEvent.click(payBtn);
    // Broadcast resolves, then pollActivation loops 15×3s and times out.
    await vi.advanceTimersByTimeAsync(15 * 3000 + 200);
    vi.useRealTimers();

    expect(mutateAsync).toHaveBeenCalledTimes(1);
    // paying stays true -> button remains disabled so the same transfer can't be sent again.
    expect(payBtn.disabled).toBe(true);
  });

  it("falls back to manual (no one-click) for a redirecting login like HiveSigner", async () => {
    mocks.authLoginType = "hivesigner";
    renderWithQueryClient(<HostingSignup />);
    fireEvent.click(screen.getByText("g.continue"));
    fireEvent.click(await screen.findByText("g.continue"));
    // Manual path is shown; the in-page one-click button is not offered (it would be abandoned by
    // the HiveSigner page redirect mid-transfer).
    await screen.findByText("hosting.ive-paid");
    expect(screen.queryByText("hosting.pay-hbd-oneclick")).toBeNull();
  });
});

describe("HostingSignup customize step", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.activeUser = { username: "alice" };
    sessionStorage.clear();
    localStorage.clear();
    window.history.replaceState(null, "", "/");
    mocks.authLoginType = "keychain";
    hostingApi.paymentMethods.mockResolvedValue({
      hbd: { enabled: true, monthly: "2.000", account: "ecency.hosting" },
      x402: { enabled: false, monthly: "2.000" },
      card: { enabled: false, monthlyUsdCents: 200 }
    });
    hostingApi.templates.mockResolvedValue({
      templates: [
        {
          id: "medium",
          name: "Medium",
          tagline: "Clean",
          isDefault: true,
          colors: { background: "#fff", surface: "#fafafa", accent: "#111", text: "#111" },
          headingStyle: "serif"
        },
        {
          id: "magazine",
          name: "Magazine",
          tagline: "Editorial",
          isDefault: false,
          colors: { background: "#faf8f5", surface: "#f5f2ed", accent: "#8b4513", text: "#2c2825" },
          headingStyle: "serif"
        }
      ]
    });
    hostingApi.createTenant.mockResolvedValue({
      tenant: {
        username: "alice",
        subscriptionStatus: "inactive",
        blogUrl: "https://alice.blogs.ecency.com"
      }
    });
    hostingApi.paymentInstructions.mockResolvedValue(INSTRUCTIONS);
  });

  it("sends the chosen template and accent with tenant creation", async () => {
    renderWithQueryClient(<HostingSignup />);
    fireEvent.click(screen.getByText("g.continue"));

    // Pick the Magazine card once the catalog loads.
    fireEvent.click(await screen.findByRole("radio", { name: /Magazine/ }));
    // Pick an accent via the free field.
    fireEvent.change(screen.getByLabelText("hosting.accent-label"), {
      target: { value: "#ff6600" }
    });
    fireEvent.click(screen.getByText("g.continue"));

    await waitFor(() => expect(hostingApi.createTenant).toHaveBeenCalled());
    const config = hostingApi.createTenant.mock.calls[0][2];
    expect(config.styleTemplate).toBe("magazine");
    expect(config.accent).toBe("#ff6600");
  });

  it("skipping every choice produces a creation payload with no style overrides", async () => {
    renderWithQueryClient(<HostingSignup />);
    fireEvent.click(screen.getByText("g.continue"));
    await screen.findByRole("radio", { name: /Medium/ });
    fireEvent.click(screen.getByText("g.continue"));

    await waitFor(() => expect(hostingApi.createTenant).toHaveBeenCalled());
    const config = hostingApi.createTenant.mock.calls[0][2];
    expect(config.styleTemplate).toBeUndefined();
    expect(config.accent).toBeUndefined();
    expect(config.fontPreset).toBeUndefined();
  });

  it("an invalid accent blocks Continue until fixed or cleared", async () => {
    renderWithQueryClient(<HostingSignup />);
    fireEvent.click(screen.getByText("g.continue"));
    await screen.findByRole("radio", { name: /Medium/ });

    fireEvent.change(screen.getByLabelText("hosting.accent-label"), {
      target: { value: "not-a-color" }
    });
    expect(screen.getByText("hosting.accent-invalid")).toBeTruthy();
    fireEvent.click(screen.getByText("g.continue"));
    expect(hostingApi.createTenant).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText("hosting.accent-label"), {
      target: { value: "#0af" }
    });
    fireEvent.click(screen.getByText("g.continue"));
    await waitFor(() => expect(hostingApi.createTenant).toHaveBeenCalled());
    expect(hostingApi.createTenant.mock.calls[0][2].accent).toBe("#0af");
  });

  it("keeps working as a plain form when the catalog cannot load", async () => {
    hostingApi.templates.mockRejectedValue(new Error("down"));
    renderWithQueryClient(<HostingSignup />);
    fireEvent.click(screen.getByText("g.continue"));

    await screen.findByText("hosting.template-load-failed");
    fireEvent.click(screen.getByText("g.continue"));
    await waitFor(() => expect(hostingApi.createTenant).toHaveBeenCalled());
    expect(hostingApi.createTenant.mock.calls[0][2].styleTemplate).toBeUndefined();
  });
});

describe("HostingSignup customize step: coverage the mutation review demanded", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.activeUser = { username: "alice" };
    sessionStorage.clear();
    localStorage.clear();
    window.history.replaceState(null, "", "/");
    mocks.authLoginType = "keychain";
    mocks.profiles = {};
    // The global SDK mock resolves account queries to undefined; the prefill tests need a
    // controllable profile per name.
    vi.mocked(getAccountFullQueryOptions as any).mockImplementation((username: string) => ({
      queryKey: ["spec-account", username],
      queryFn: async () => mocks.profiles[username] ?? null
    }));
    hostingApi.paymentMethods.mockResolvedValue({
      hbd: { enabled: true, monthly: "2.000", account: "ecency.hosting" },
      x402: { enabled: false, monthly: "2.000" },
      card: { enabled: false, monthlyUsdCents: 200 }
    });
    hostingApi.templates.mockResolvedValue({
      templates: [
        {
          id: "medium",
          name: "Medium",
          tagline: "Clean",
          isDefault: true,
          colors: { background: "#fff", surface: "#fafafa", accent: "#111", text: "#111" },
          headingStyle: "serif"
        },
        {
          id: "magazine",
          name: "Magazine",
          tagline: "Editorial",
          isDefault: false,
          colors: { background: "#faf8f5", surface: "#f5f2ed", accent: "#8b4513", text: "#2c2825" },
          headingStyle: "serif"
        }
      ]
    });
    hostingApi.createTenant.mockResolvedValue({
      tenant: {
        username: "alice",
        subscriptionStatus: "inactive",
        blogUrl: "https://alice.blogs.ecency.com"
      }
    });
    hostingApi.paymentInstructions.mockResolvedValue(INSTRUCTIONS);
    hostingApi.tenant.mockResolvedValue({
      username: "alice",
      owner: "alice",
      subscriptionStatus: "active",
      subscriptionExpiresAt: "2026-08-16T00:00:00.000Z"
    });
    mutateAsync.mockResolvedValue({ id: "tx1" });
  });

  it("a chosen font preset reaches the creation payload", async () => {
    renderWithQueryClient(<HostingSignup />);
    fireEvent.click(screen.getByText("g.continue"));
    await screen.findByRole("radio", { name: /Medium/ });

    fireEvent.change(screen.getByLabelText("hosting.fonts-label"), {
      target: { value: "technical" }
    });
    fireEvent.click(screen.getByText("g.continue"));

    await waitFor(() => expect(hostingApi.createTenant).toHaveBeenCalled());
    expect(hostingApi.createTenant.mock.calls[0][2].fontPreset).toBe("technical");
  });

  it("restores a saved draft for the name and clears it after success", async () => {
    localStorage.setItem(
      "ecency:hosting:customize:alice",
      JSON.stringify({ styleTemplate: "magazine", accent: "#0af", fontPreset: null })
    );
    renderWithQueryClient(<HostingSignup />);
    fireEvent.click(screen.getByText("g.continue"));
    await screen.findByRole("radio", { name: /Magazine/ });

    // The draft restored into the pickers and flows into the payload untouched.
    fireEvent.click(screen.getByText("g.continue"));
    await waitFor(() => expect(hostingApi.createTenant).toHaveBeenCalled());
    const config = hostingApi.createTenant.mock.calls[0][2];
    expect(config.styleTemplate).toBe("magazine");
    expect(config.accent).toBe("#0af");

    // Pay via one-click HBD and reach success: the draft has served its purpose.
    const payBtn = (await screen.findByRole("button", {
      name: "hosting.pay-hbd-oneclick"
    })) as HTMLButtonElement;
    await waitFor(() => expect(payBtn.disabled).toBe(false));
    fireEvent.click(payBtn);
    await screen.findByText("hosting.success-title");
    // The cleanup runs in an effect after the success commit; on a slow CI
    // runner the paint can beat the effect, so poll rather than read once.
    await waitFor(() =>
      expect(localStorage.getItem("ecency:hosting:customize:alice")).toBeNull()
    );
  });

  it("prefills empty identity from the profile and takes it back out on a name change", async () => {
    mocks.profiles.alice = { profile: { name: "Alice W", about: "Alice writes here" } };
    renderWithQueryClient(<HostingSignup />);
    fireEvent.click(screen.getByText("g.continue"));

    // Prefilled from alice's profile into the EMPTY fields.
    await waitFor(() =>
      expect(
        (screen.getByPlaceholderText("hosting.blog-title-placeholder") as HTMLInputElement).value
      ).toBe("Alice W")
    );

    // Change the name: the planted identity must not ride into bob's tenant.
    fireEvent.click(screen.getByText("g.back"));
    fireEvent.change(screen.getByPlaceholderText("yourname"), { target: { value: "bob" } });
    fireEvent.click(screen.getByText("g.continue"));
    await waitFor(() =>
      expect(
        (screen.getByPlaceholderText("hosting.blog-title-placeholder") as HTMLInputElement).value
      ).not.toBe("Alice W")
    );
    fireEvent.click(screen.getByText("g.continue"));
    await waitFor(() => expect(hostingApi.createTenant).toHaveBeenCalled());
    expect(hostingApi.createTenant.mock.calls[0][2].title).not.toBe("Alice W");
  });

  it("re-customizing after an abandoned reservation re-sends creation with the new look", async () => {
    // First visit: reserve with the default look, then abandon before paying (payment has
    // no back button, so the real re-entry path is a fresh page load with the draft).
    const first = renderWithQueryClient(<HostingSignup />);
    fireEvent.click(screen.getByText("g.continue"));
    await screen.findByRole("radio", { name: /Medium/ });
    fireEvent.click(screen.getByText("g.continue"));
    await waitFor(() => expect(hostingApi.createTenant).toHaveBeenCalledTimes(1));
    first.unmount();

    // Second visit: the draft restores the step; pick a different look and continue.
    renderWithQueryClient(<HostingSignup />);
    fireEvent.click(screen.getByText("g.continue"));
    fireEvent.click(await screen.findByRole("radio", { name: /Magazine/ }));
    fireEvent.click(screen.getByText("g.continue"));

    // The reservation is re-sent with the NEW config; the server refreshes the unpaid
    // reservation so the look on screen is the look that activates.
    await waitFor(() => expect(hostingApi.createTenant).toHaveBeenCalledTimes(2));
    expect(hostingApi.createTenant.mock.calls[1][2].styleTemplate).toBe("magazine");
  });
});

describe("HostingSignup reservation grace notice", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.activeUser = { username: "alice" };
    sessionStorage.clear();
    localStorage.clear();
    window.history.replaceState(null, "", "/");
    mocks.authLoginType = "keychain";
    mocks.profiles = {};
    hostingApi.templates.mockResolvedValue({ templates: [] });
    hostingApi.createTenant.mockResolvedValue({
      tenant: {
        username: "alice",
        subscriptionStatus: "inactive",
        blogUrl: "https://alice.blogs.ecency.com"
      }
    });
    hostingApi.paymentInstructions.mockResolvedValue(INSTRUCTIONS);
  });

  it("states the window on the payment step for a fresh reservation", async () => {
    hostingApi.paymentMethods.mockResolvedValue({
      hbd: { enabled: true, monthly: "2.000", account: "ecency.hosting" },
      x402: { enabled: false, monthly: "2.000" },
      card: { enabled: false, monthlyUsdCents: 200 },
      reservation: { graceDays: 7 }
    });
    renderWithQueryClient(<HostingSignup />);
    fireEvent.click(screen.getByText("g.continue"));
    fireEvent.click(await screen.findByText("g.continue"));
    await screen.findByText("hosting.reservation-grace");
  });

  it("stays silent when the API does not report a window", async () => {
    hostingApi.paymentMethods.mockResolvedValue({
      hbd: { enabled: true, monthly: "2.000", account: "ecency.hosting" },
      x402: { enabled: false, monthly: "2.000" },
      card: { enabled: false, monthlyUsdCents: 200 }
    });
    renderWithQueryClient(<HostingSignup />);
    fireEvent.click(screen.getByText("g.continue"));
    fireEvent.click(await screen.findByText("g.continue"));
    await screen.findAllByText("hosting.term-months");
    expect(screen.queryByText("hosting.reservation-grace")).toBeNull();
  });
});

describe("HostingSignup reservation grace notice: renewals stay silent", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.activeUser = { username: "alice" };
    sessionStorage.clear();
    localStorage.clear();
    window.history.replaceState(null, "", "/");
    mocks.authLoginType = "keychain";
    mocks.profiles = {};
    hostingApi.templates.mockResolvedValue({ templates: [] });
    hostingApi.paymentMethods.mockResolvedValue({
      hbd: { enabled: true, monthly: "2.000", account: "ecency.hosting" },
      x402: { enabled: false, monthly: "2.000" },
      card: { enabled: false, monthlyUsdCents: 200 },
      reservation: { graceDays: 7 }
    });
    hostingApi.paymentInstructions.mockResolvedValue(INSTRUCTIONS);
  });

  it("an expired tenant renewing is NOT told the name will be released", async () => {
    // The sweep only reclaims inactive rows with no payments; an expired tenant's
    // name is safe, so the reservation notice would be false and alarming.
    hostingApi.createTenant.mockRejectedValue(new Error("Username already registered"));
    hostingApi.tenant.mockResolvedValue({
      username: "alice",
      owner: "alice",
      subscriptionStatus: "expired",
      subscriptionExpiresAt: "2026-08-01T00:00:00.000Z"
    });

    renderWithQueryClient(<HostingSignup />);
    fireEvent.click(screen.getByText("g.continue"));
    fireEvent.click(await screen.findByText("g.continue"));

    await screen.findAllByText("hosting.term-months");
    expect(screen.queryByText("hosting.reservation-grace")).toBeNull();
  });

  describe("self-host branch", () => {
    // Own setup rather than inherited: the enclosing beforeEach only clears
    // calls, so a focused or reordered run would otherwise reach these tests
    // with composeConfig returning undefined.
    beforeEach(() => {
      hostingApi.composeConfig.mockResolvedValue({
        config: { version: 1, configuration: { general: {}, instanceConfiguration: {} } }
      });
      hostingApi.health.mockResolvedValue({ version: "untagged", sha: "abc1234def" });
      hostingApi.templates.mockResolvedValue({ templates: [] });
    });

    // The whole point of this branch is that it is free and reserves nothing.
    // Every test here therefore asserts what was NOT called as much as what was.
    async function reachCustomizeStep() {
      renderWithQueryClient(<HostingSignup />);
      fireEvent.click(screen.getByText("g.continue"));
      await screen.findByText("hosting.destination-label");
    }

    it("defaults to managed, so the paid flow is unchanged", async () => {
      await reachCustomizeStep();
      // Continue (not the download button) is what a reader sees by default.
      expect(screen.getByText("g.continue")).toBeTruthy();
      expect(screen.queryByText("hosting.download-bundle")).toBeNull();
    });

    it("composes a config and downloads a bundle WITHOUT creating a tenant", async () => {
      const click = vi.fn();
      const created: HTMLAnchorElement[] = [];
      const realCreate = document.createElement.bind(document);
      vi.spyOn(document, "createElement").mockImplementation(((tag: string) => {
        const element = realCreate(tag);
        if (tag === "a") {
          (element as HTMLAnchorElement).click = click;
          created.push(element as HTMLAnchorElement);
        }
        return element;
      }) as typeof document.createElement);
      const objectUrl = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:bundle");
      vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});

      try {
        await reachCustomizeStep();
        fireEvent.click(screen.getByText("hosting.destination-self"));
        fireEvent.click(await screen.findByText("hosting.download-bundle"));

        await waitFor(() => expect(click).toHaveBeenCalled());

        // The composed document is asked for by name, with no owner for a blog.
        expect(hostingApi.composeConfig).toHaveBeenCalledWith(
          "alice",
          expect.objectContaining({ theme: "system" }),
          undefined
        );
        // A reservation would take the name and start a payment clock.
        expect(hostingApi.createTenant).not.toHaveBeenCalled();
        expect(hostingApi.paymentInstructions).not.toHaveBeenCalled();

        // An actual archive was handed to the browser under a useful name.
        expect(objectUrl).toHaveBeenCalledWith(expect.any(Blob));
        const anchor = created.at(-1)!;
        expect(anchor.getAttribute("download")).toBe("ecency-blog-alice.zip");
        // Still on customize: nothing advanced to payment.
        expect(screen.queryByText("hosting.term-months")).toBeNull();
      } finally {
        vi.restoreAllMocks();
      }
    });

    it("pins the tag from the platform's own build, not a guess", async () => {
      hostingApi.health.mockResolvedValue({ version: "untagged", sha: "9f8e7d6c5b4a" });
      const realCreate = document.createElement.bind(document);
      // The anchor is neutered: a real click on a blob: href makes jsdom
      // attempt a navigation it does not implement.
      vi.spyOn(document, "createElement").mockImplementation(((tag: string) => {
        const element = realCreate(tag);
        if (tag === "a") (element as HTMLAnchorElement).click = vi.fn();
        return element;
      }) as typeof document.createElement);
      const objectUrl = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:bundle");
      vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});

      try {
        await reachCustomizeStep();
        fireEvent.click(screen.getByText("hosting.destination-self"));
        fireEvent.click(await screen.findByText("hosting.download-bundle"));
        await waitFor(() => expect(objectUrl).toHaveBeenCalled());

        // jsdom's Blob has no arrayBuffer(), so read it the way a browser
        // without that method would.
        const blob = objectUrl.mock.calls[0][0] as Blob;
        const archive = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(new TextDecoder().decode(reader.result as ArrayBuffer));
          reader.onerror = () => reject(reader.error);
          reader.readAsArrayBuffer(blob);
        });

        // The 7-character prefix of the running build, not a moving tag.
        expect(archive).toContain("TAG=sha-9f8e7d6");
        expect(archive).not.toContain("TAG=latest");
      } finally {
        vi.restoreAllMocks();
      }
    });

    it("surfaces a failure instead of downloading a bundle pinned to nothing", async () => {
      hostingApi.health.mockRejectedValue(new Error("offline"));

      await reachCustomizeStep();
      fireEvent.click(screen.getByText("hosting.destination-self"));
      fireEvent.click(await screen.findByText("hosting.download-bundle"));

      expect(await screen.findByText("hosting.self-host-tag-failed")).toBeTruthy();
      expect(hostingApi.createTenant).not.toHaveBeenCalled();
    });

    it("refuses a build id that is not a commit sha", async () => {
      // An API built without GIT_SHA answers the literal "unknown", and
      // sha-unknown is a tag that cannot be pulled: the bundle would look
      // fine and fail on the user's first `docker compose up`.
      const objectUrl = vi.spyOn(URL, "createObjectURL");
      hostingApi.health.mockResolvedValue({ version: "untagged", sha: "unknown" });

      try {
        await reachCustomizeStep();
        fireEvent.click(screen.getByText("hosting.destination-self"));
        fireEvent.click(await screen.findByText("hosting.download-bundle"));

        expect(await screen.findByText("hosting.self-host-tag-failed")).toBeTruthy();
        expect(objectUrl).not.toHaveBeenCalled();
      } finally {
        vi.restoreAllMocks();
      }
    });
  });
});
