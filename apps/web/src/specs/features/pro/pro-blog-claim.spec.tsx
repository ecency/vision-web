import { describe, it, expect, vi, beforeEach } from "vitest";
import { screen, fireEvent, waitFor, act } from "@testing-library/react";
import { renderWithQueryClient } from "@/specs/test-utils";

// The Pro free-blog claim passes through the same customize step as the paid
// signup: template, accent, fonts and an identity prefilled from the profile.
// These specs pin the claim payload, since a field silently dropped here is a
// claimant staring at a default-looking blog they thought they had styled.

const mocks = vi.hoisted(() => ({
  accessToken: "tok-alice" as string | undefined,
  renewal: undefined as Promise<string | undefined> | undefined,
  templates: vi.fn(),
  tenant: vi.fn(),
  upgradeQuote: vi.fn()
}));

vi.mock("@/utils", () => ({
  getAccessToken: () => mocks.accessToken,
  ensureValidTokenWithin: async () => (mocks.renewal ? mocks.renewal : mocks.accessToken),
  random: vi.fn()
}));

vi.mock("@/features/hosting-signup/hosting-api", async () => {
  const actual = await vi.importActual<any>("@/features/hosting-signup/hosting-api");
  return {
    ...actual,
    hostingApi: {
      ...actual.hostingApi,
      templates: mocks.templates,
      tenant: mocks.tenant,
      upgradeQuote: mocks.upgradeQuote
    }
  };
});

import i18next from "i18next";
import { ProBlogClaim } from "@/features/pro/pro-blog-claim";
import { getAccountFullQueryOptions, QueryKeys } from "@ecency/sdk";

const TEMPLATES = [
  {
    id: "medium",
    name: "Medium",
    tagline: "Clean",
    isDefault: true,
    colors: { background: "#fff", surface: "#fafafa", accent: "#111", text: "#111" },
    headingStyle: "serif"
  },
  {
    id: "journal",
    name: "Journal",
    tagline: "Ink on paper",
    isDefault: false,
    colors: { background: "#faf8f4", surface: "#f2efe8", accent: "#9c4a1e", text: "#221d17" },
    headingStyle: "serif"
  }
];

describe("ProBlogClaim customize step", () => {
  let fetchSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    vi.clearAllMocks();
    mocks.accessToken = "tok-alice";
    mocks.renewal = undefined;
    mocks.templates.mockResolvedValue({ templates: TEMPLATES });
    // No blog yet: the probe 404s, so the customize form renders.
    mocks.tenant.mockRejectedValue(new Error("Tenant not found"));
    mocks.upgradeQuote.mockResolvedValue({ eligible: false, reason: "not_found" });
    vi.mocked(getAccountFullQueryOptions as any).mockImplementation(() => ({
      queryKey: QueryKeys.accounts.full("alice"),
      queryFn: async () => ({
        profile: { name: "Alice in Chains", about: "Notes from the chain" }
      })
    }));
    fetchSpy = vi.spyOn(globalThis, "fetch" as any).mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        created: true,
        tenant: { blogUrl: "https://alice.blogs.ecency.com" }
      })
    } as any);
  });

  it("prefills identity from the profile and sends the chosen customization", async () => {
    renderWithQueryClient(<ProBlogClaim username="alice" />);

    // Identity prefilled from the profile once it loads.
    await waitFor(() =>
      expect(screen.getByDisplayValue("Alice in Chains")).toBeTruthy()
    );
    expect(screen.getByDisplayValue("Notes from the chain")).toBeTruthy();

    // Pick a template card, a quick-pick accent and a font preset.
    fireEvent.click(await screen.findByRole("radio", { name: /Journal/ }));
    fireEvent.click(screen.getByRole("button", { name: "#0066cc" }));
    fireEvent.change(screen.getByLabelText("hosting.fonts-label"), {
      target: { value: "editorial" }
    });

    fireEvent.click(screen.getByRole("button", { name: "pro-blog.claim" }));

    await waitFor(() => expect(fetchSpy).toHaveBeenCalled());
    const [url, init] = fetchSpy.mock.calls[0];
    expect(url).toBe("/api/hosting/claim-blog");
    expect(JSON.parse((init as RequestInit).body as string)).toEqual({
      code: "tok-alice",
      title: "Alice in Chains",
      description: "Notes from the chain",
      styleTemplate: "journal",
      accent: "#0066cc",
      fontPreset: "editorial"
    });

    // Success shows the claimed blog link.
    await screen.findByText("pro-blog.claimed-title");
  });

  it("is busy while the token renews, then sends one claim with the renewed token", async () => {
    let renewed: (t: string) => void = () => {};
    mocks.renewal = new Promise((r) => (renewed = r));
    renderWithQueryClient(<ProBlogClaim username="alice" />);
    await waitFor(() => expect(screen.getByDisplayValue("Alice in Chains")).toBeTruthy());
    const button = screen.getByRole("button", { name: "pro-blog.claim" }) as HTMLButtonElement;
    await waitFor(() => expect(button.disabled).toBe(false));

    fireEvent.click(button);
    // Renewal pending: the button is busy, so a second click sends nothing.
    await waitFor(() => expect(button.disabled).toBe(true));
    fireEvent.click(button);
    expect(fetchSpy).not.toHaveBeenCalled();

    renewed("tok-renewed");
    await waitFor(() => expect(fetchSpy).toHaveBeenCalledTimes(1));
    expect(JSON.parse((fetchSpy.mock.calls[0][1] as RequestInit).body as string).code).toBe("tok-renewed");
    await screen.findByText("pro-blog.claimed-title");
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it("shows the manage pointer instead of the form when the blog already exists", async () => {
    // The claim endpoint returns an existing live tenant UNCHANGED, so a form
    // whose every field would be silently discarded must not render at all.
    mocks.tenant.mockResolvedValue({
      username: "alice",
      subscriptionStatus: "active",
      blogUrl: "https://alice.blogs.ecency.com"
    });
    renderWithQueryClient(<ProBlogClaim username="alice" />);

    await screen.findByText("pro-blog.already-title");
    expect(screen.queryByRole("button", { name: "pro-blog.claim" })).toBeNull();
    expect(screen.getByText("https://alice.blogs.ecency.com")).toBeTruthy();
  });

  it("offers the claim when the name is only reserved, not paid for", async () => {
    mocks.tenant.mockResolvedValue({
      username: "alice",
      subscriptionStatus: "inactive",
      blogUrl: "https://alice.blogs.ecency.com"
    });
    renderWithQueryClient(<ProBlogClaim username="alice" />);

    await waitFor(() => expect(screen.getByRole<HTMLButtonElement>("button", { name: "pro-blog.claim" }).disabled).toBe(false));
    expect(screen.queryByText("pro-blog.already-title")).toBeNull();
  });

  it("reports a raced claim as already existing, never as an applied customization", async () => {
    // The blog appeared between the probe and the click (another tab): the
    // endpoint returns it unchanged and flags created: false.
    fetchSpy.mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        created: false,
        tenant: { blogUrl: "https://alice.blogs.ecency.com" }
      })
    } as any);
    renderWithQueryClient(<ProBlogClaim username="alice" />);
    await waitFor(() =>
      expect(screen.getByDisplayValue("Alice in Chains")).toBeTruthy()
    );
    const button = screen.getByRole("button", {
      name: "pro-blog.claim"
    }) as HTMLButtonElement;
    await waitFor(() => expect(button.disabled).toBe(false));
    fireEvent.click(button);

    await screen.findByText("pro-blog.already-title");
    expect(screen.queryByText("pro-blog.claimed-title")).toBeNull();
  });

  it("degrades a stalled catalog to a failure instead of disabling the claim forever", async () => {
    mocks.templates.mockReturnValue(new Promise(() => {}));
    renderWithQueryClient(<ProBlogClaim username="alice" settleTimeoutMs={20} />);

    await screen.findByText("hosting.template-load-failed");
    const button = screen.getByRole("button", {
      name: "pro-blog.claim"
    }) as HTMLButtonElement;
    await waitFor(() => expect(button.disabled).toBe(false));
  });

  it("treats an empty template roster as a load failure, not a blank picker", async () => {
    mocks.templates.mockResolvedValue({ templates: [] });
    renderWithQueryClient(<ProBlogClaim username="alice" />);

    await screen.findByText("hosting.template-load-failed");
    const button = (await screen.findByRole("button", {
      name: "pro-blog.claim"
    })) as HTMLButtonElement;
    await waitFor(() => expect(button.disabled).toBe(false));
  });

  it("fails a stalled existence probe open to claimable", async () => {
    // The probe gates the claim the same way the catalog does, so it gets
    // the same bound. Letting a real-but-slow existing blog through is safe:
    // the endpoint answers created: false and the already-exists state shows.
    mocks.tenant.mockReturnValue(new Promise(() => {}));
    renderWithQueryClient(<ProBlogClaim username="alice" settleTimeoutMs={20} />);

    const button = (await screen.findByRole("button", {
      name: "pro-blog.claim"
    })) as HTMLButtonElement;
    await waitFor(() => expect(button.disabled).toBe(false));
  });

  it("blocks the claim until the catalog and prefill settle", async () => {
    // The claim is one-shot on the hosting side (an existing live tenant is
    // returned unchanged), so a quick click before the customization data
    // arrives would permanently lock in a default-looking config.
    mocks.templates.mockReturnValue(new Promise(() => {}));
    renderWithQueryClient(<ProBlogClaim username="alice" />);

    await waitFor(() =>
      expect(screen.getByDisplayValue("Alice in Chains")).toBeTruthy()
    );
    const button = screen.getByRole("button", {
      name: "pro-blog.claim"
    }) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    fireEvent.click(button);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("still claims with no customization when the catalog fails to load", async () => {
    mocks.templates.mockRejectedValue(new Error("down"));
    vi.mocked(getAccountFullQueryOptions as any).mockImplementation(() => ({
      queryKey: QueryKeys.accounts.full("alice"),
      queryFn: async () => ({ profile: {} })
    }));
    renderWithQueryClient(<ProBlogClaim username="alice" />);

    await screen.findByText("hosting.template-load-failed");
    fireEvent.click(screen.getByRole("button", { name: "pro-blog.claim" }));

    await waitFor(() => expect(fetchSpy).toHaveBeenCalled());
    const [, init] = fetchSpy.mock.calls[0];
    // Nothing chosen and nothing prefilled: the payload carries only the code,
    // so the claim degrades to exactly the pre-customize behavior.
    expect(JSON.parse((init as RequestInit).body as string)).toEqual({
      code: "tok-alice"
    });
  });
});

// The claimed Pro blog is a standard blog with a 12 month term. Adding a custom
// domain charges the prorated difference for the months left, as the hosting
// API quotes it, never the full $3 plan price (#2285).
// A claim endpoint answer, typed as the Response the component reads.
function claimResponse(body: unknown): Response {
  return { ok: true, status: 200, json: async () => body } as unknown as Response;
}

describe("ProBlogClaim custom domain upsell (#2285)", () => {
  async function claimJournal() {
    mocks.tenant.mockRejectedValue(new Error("Tenant not found"));
    mocks.templates.mockResolvedValue({ templates: TEMPLATES });
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      claimResponse({ created: true, tenant: { blogUrl: "https://alice.blogs.ecency.com" } })
    );
    renderWithQueryClient(<ProBlogClaim username="alice" />);
    fireEvent.click(await screen.findByRole("radio", { name: /Journal/ }));
    fireEvent.click(screen.getByRole("button", { name: "pro-blog.claim" }));
    await screen.findByText("pro-blog.claimed-title");
  }

  beforeEach(() => {
    vi.clearAllMocks();
    mocks.accessToken = "tok-alice";
    mocks.renewal = undefined;
    mocks.templates.mockResolvedValue({ templates: TEMPLATES });
    mocks.tenant.mockRejectedValue(new Error("Tenant not found"));
    mocks.upgradeQuote.mockResolvedValue({ eligible: false, reason: "not_found" });
    vi.mocked(getAccountFullQueryOptions).mockImplementation(
      ((name: string) => ({
        queryKey: QueryKeys.accounts.full(name),
        queryFn: async () => ({ profile: {} })
      })) as unknown as typeof getAccountFullQueryOptions
    );
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      claimResponse({ created: true, tenant: { blogUrl: "https://alice.blogs.ecency.com" } })
    );
  });

  it("quotes the server's prorated price for the claimed blog", async () => {
    mocks.upgradeQuote.mockResolvedValue({
      eligible: true,
      to: "ecency.hosting",
      amount: "12.000 HBD",
      memo: "upgrade:alice",
      remainingMonths: 12,
      perMonth: "1.000 HBD",
      expiresAt: null
    });
    await claimJournal();

    await screen.findByText(/hosting\.upgrade-domain-cost/);
    expect(mocks.upgradeQuote).toHaveBeenCalledWith("alice");
    expect(vi.mocked(i18next.t)).toHaveBeenCalledWith("hosting.upgrade-domain-cost", {
      amount: "12.000 HBD",
      months: 12,
      perMonth: "1.000 HBD"
    });
  });

  it("shows no price when the quote fails, never a guessed one", async () => {
    let settled = false;
    mocks.upgradeQuote.mockImplementation(() =>
      Promise.reject(new Error("down")).finally(() => {
        settled = true;
      })
    );
    await claimJournal();

    await waitFor(() => expect(settled).toBe(true));
    await act(async () => {});
    expect(screen.getByText("pro-blog.custom-domain-upsell")).toBeTruthy();
    expect(screen.queryByText(/hosting\.upgrade-domain-cost/)).toBeNull();
  });

  it("shows no price for a blog the API says cannot upgrade", async () => {
    let settled = false;
    mocks.upgradeQuote.mockImplementation(() =>
      Promise.resolve({ eligible: false, reason: "expired" }).finally(() => {
        settled = true;
      })
    );
    await claimJournal();

    await waitFor(() => expect(settled).toBe(true));
    await act(async () => {});
    expect(screen.getByText("pro-blog.custom-domain-upsell")).toBeTruthy();
    expect(screen.queryByText(/hosting\.upgrade-domain-cost/)).toBeNull();
  });

  it("never shows one account's claimed blog or price to another after a switch", async () => {
    mocks.upgradeQuote.mockResolvedValue({
      eligible: true,
      to: "ecency.hosting",
      amount: "12.000 HBD",
      memo: "upgrade:alice",
      remainingMonths: 12,
      perMonth: "1.000 HBD",
      expiresAt: null
    });
    const view = renderWithQueryClient(<ProBlogClaim username="alice" />);
    fireEvent.click(await screen.findByRole("radio", { name: /Journal/ }));
    fireEvent.click(screen.getByRole("button", { name: "pro-blog.claim" }));
    await screen.findByText(/hosting\.upgrade-domain-cost/);

    view.rerender(<ProBlogClaim username="bob" />);
    expect(screen.queryByText("pro-blog.claimed-title")).toBeNull();
    expect(screen.queryByText(/hosting\.upgrade-domain-cost/)).toBeNull();
    expect(mocks.upgradeQuote).not.toHaveBeenCalledWith("bob");

    // Bob claims too; his quote has not answered yet, so no price shows
    // (Alice's eligible quote must not stand in for it).
    mocks.upgradeQuote.mockImplementation(() => new Promise(() => {}));
    vi.mocked(globalThis.fetch).mockResolvedValue(
      claimResponse({ created: true, tenant: { blogUrl: "https://bob.blogs.ecency.com" } })
    );
    fireEvent.click(await screen.findByRole("radio", { name: /Journal/ }));
    fireEvent.click(screen.getByRole("button", { name: "pro-blog.claim" }));
    await screen.findByText("pro-blog.claimed-title");
    expect(screen.getByText("https://bob.blogs.ecency.com")).toBeTruthy();
    expect(screen.queryByText("https://alice.blogs.ecency.com")).toBeNull();
    expect(screen.queryByText(/hosting\.upgrade-domain-cost/)).toBeNull();
    await waitFor(() => expect(mocks.upgradeQuote).toHaveBeenLastCalledWith("bob"));
  });

  it("drops a claim that answers after the account switched", async () => {
    let answer: (v: Response) => void = () => {};
    vi.spyOn(globalThis, "fetch").mockImplementation(
      () => new Promise<Response>((resolve) => (answer = resolve))
    );
    const view = renderWithQueryClient(<ProBlogClaim username="alice" />);
    fireEvent.click(await screen.findByRole("radio", { name: /Journal/ }));
    fireEvent.click(screen.getByRole("button", { name: "pro-blog.claim" }));
    await waitFor(() => expect(globalThis.fetch).toHaveBeenCalled());

    view.rerender(<ProBlogClaim username="bob" />);
    await act(async () => {
      answer(
        claimResponse({ created: false, tenant: { blogUrl: "https://alice.blogs.ecency.com" } })
      );
    });
    expect(screen.queryByText("pro-blog.already-title")).toBeNull();
    expect(screen.queryByText("https://alice.blogs.ecency.com")).toBeNull();
  });

  it("keeps the English upsell free of a hardcoded price", async () => {
    const { default: en } = await import("@/features/i18n/locales/en-US.json");
    const upsell = (en as { "pro-blog": { "custom-domain-upsell": string } })["pro-blog"][
      "custom-domain-upsell"
    ];
    expect(upsell).not.toMatch(/\$\s*\d|\bHBD\b|\/mo\b/);
  });
});
