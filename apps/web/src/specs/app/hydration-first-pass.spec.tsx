import React from "react";
import { act } from "@testing-library/react";
import { hydrateRoot } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";

// What the server sent has to be what the first pass in the browser renders, or React throws the
// server's page away and builds it again (#2305).

const h = vi.hoisted(() => ({ faqReady: false }));
vi.mock("next/navigation", () => ({ useParams: () => ({ username: "%40alice" }) }));
vi.mock("next/link", () => ({
  default: ({ href, children }: React.PropsWithChildren<{ href: string }>) => (
    <a href={href}>{children}</a>
  )
}));
vi.mock("@/core/hooks/use-active-account", () => ({
  useActiveAccount: () => ({ activeUser: null })
}));
vi.mock("@/features/i18n/use-faq-translations", () => ({ useFaqTranslations: () => h.faqReady }));
vi.mock("@tanstack/react-query", async () => ({
  ...(await vi.importActual<object>("@tanstack/react-query")),
  useQuery: () => ({ data: undefined, isPending: true })
}));
vi.mock(
  "@/app/(dynamicPages)/profile/[username]/wallet/_components/profile-wallet-summary",
  () => ({
    // The balances are in the browser's cache already when React gets here.
    ProfileWalletSummary: () => <b>{typeof window === "undefined" ? "no balance yet" : "12.5"}</b>
  })
);

import { FaqCategory } from "@/app/(staticPages)/faq/_components/faq-category";
import { PointsBasicInfo } from "@/app/perks/points/_components/points-basic-info";
import { ProfileWalletSummaryWrapper } from "@/app/(dynamicPages)/profile/[username]/wallet/_components/profile-wallet-summary-wrapper";
import i18next from "i18next";
import enUS from "@/features/i18n/locales/en-US.json";

function onServer(element: React.ReactElement) {
  vi.stubGlobal("window", undefined);
  try {
    return renderToString(element);
  } finally {
    vi.unstubAllGlobals();
  }
}

async function hydrate(element: React.ReactElement) {
  const container = document.createElement("div");
  container.innerHTML = onServer(element);
  document.body.appendChild(container);
  const mismatch = vi.fn();
  await act(async () => {
    hydrateRoot(container, element, { onRecoverableError: mismatch });
  });
  return { container, mismatch };
}

afterEach(() => {
  document.body.innerHTML = "";
  vi.restoreAllMocks();
});

describe("first pass in the browser", () => {
  it("the help page's list of topics", async () => {
    const { container, mismatch } = await hydrate(
      <FaqCategory categoryTitle="About" contentList={["what-is-points"]} />
    );
    expect(mismatch).not.toHaveBeenCalled();
    // and the interactive list has taken over
    expect(container.querySelectorAll("button").length).toBeGreaterThan(0);
  });

  it("the wallet summary with balances in the cache", async () => {
    const { container, mismatch } = await hydrate(<ProfileWalletSummaryWrapper />);
    expect(mismatch).not.toHaveBeenCalled();
    expect(container.textContent).toContain("12.5");
  });

  it("the Points page has no paragraph inside a paragraph", () => {
    h.faqReady = true;
    vi.spyOn(i18next, "t").mockImplementation(((key: string) =>
      key === "static.faq.what-is-points-body" ? "<p>one</p><p>two</p>" : key) as never);
    const parsed = document.createElement("div");
    parsed.innerHTML = renderToString(<PointsBasicInfo />);
    // A browser closes the outer paragraph where the inner one starts, which leaves an empty one.
    expect([...parsed.querySelectorAll("p")].map((p) => p.textContent)).toEqual(["one", "two"]);
  });
});

describe("help texts", () => {
  it("have no picture without a valid address", () => {
    const pictures = JSON.stringify(enUS).match(/<img[^>]*>/g) ?? [];
    expect(pictures.filter((tag) => !/src=\\"https:\/\//.test(tag))).toEqual([]);
  });
});
