import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import i18next from "i18next";

import { CustomDomainManager } from "@/features/hosting-signup/custom-domain-manager";

// A failed verify used to show one generic hint (about a Cloudflare proxy) whatever was wrong,
// and an owner whose DNS host kept A, AAAA and TXT records beside the CNAME retried for a day.
// The hosting API now says why, and the form must say it too. i18next is echoed (key only), so
// the interpolated values are read from its calls.

const VERIFICATION = {
  type: "CNAME",
  name: "blog.example.com",
  value: "alice.blogs.ecency.com",
  instructions: ""
};

function respond(body: unknown, status = 200) {
  return Promise.resolve(new Response(JSON.stringify(body), { status }));
}

async function verifyWith(answer: unknown) {
  const fetchMock = vi
    .fn()
    .mockImplementationOnce(() => respond({ verification: VERIFICATION }, 201))
    .mockImplementationOnce(() => respond(answer));
  vi.stubGlobal("fetch", fetchMock);

  render(<CustomDomainManager username="alice" />);
  fireEvent.change(screen.getByPlaceholderText("blog.yoursite.com"), {
    target: { value: "blog.example.com" }
  });
  fireEvent.click(screen.getByRole("button", { name: "custom-domain.add" }));
  fireEvent.click(await screen.findByRole("button", { name: "custom-domain.verify" }));
}

const paramsFor = (key: string) =>
  vi.mocked(i18next.t).mock.calls.find((call) => call[0] === key)?.[1];

describe("CustomDomainManager verify failure", () => {
  beforeEach(() => {
    vi.mocked(i18next.t).mockClear();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("names the records that hide the CNAME and says to remove them", async () => {
    await verifyWith({
      verified: false,
      reason: "other_records",
      records: [
        { type: "A", value: "203.0.113.7" },
        { type: "TXT", value: "v=spf1 -all" }
      ]
    });

    expect(await screen.findByText("custom-domain.verify-other-records")).toBeTruthy();
    expect(paramsFor("custom-domain.verify-other-records")).toEqual({
      domain: "blog.example.com",
      records: "A 203.0.113.7, TXT v=spf1 -all",
      target: "alice.blogs.ecency.com"
    });
    expect(screen.queryByText("custom-domain.pending")).toBeNull();
  });

  it("names where a wrong CNAME points and where it should point", async () => {
    await verifyWith({
      verified: false,
      reason: "wrong_target",
      records: [{ type: "CNAME", value: "bob.blogs.ecency.com" }]
    });

    expect(await screen.findByText("custom-domain.verify-wrong-target")).toBeTruthy();
    expect(paramsFor("custom-domain.verify-wrong-target")).toEqual({
      domain: "blog.example.com",
      records: "bob.blogs.ecency.com",
      target: "alice.blogs.ecency.com"
    });
  });

  it.each([
    ["no_record", "custom-domain.verify-no-record"],
    ["lookup_failed", "custom-domain.verify-lookup-failed"]
  ])("shows the %s message", async (reason, key) => {
    await verifyWith({ verified: false, reason });

    expect(await screen.findByText(key)).toBeTruthy();
  });

  it("does not show an empty record list when no usable records came back", async () => {
    await verifyWith({ verified: false, reason: "other_records", records: [null, { type: 1 }] });

    expect(await screen.findByText("custom-domain.verify-no-record")).toBeTruthy();
  });

  it("falls back to the general hint when the API gives no reason it knows", async () => {
    // A hosting API older than this form, or a reason added later, must still say something.
    await verifyWith({ verified: false, reason: "something_new" });

    expect(await screen.findByText("custom-domain.pending")).toBeTruthy();
  });
});
