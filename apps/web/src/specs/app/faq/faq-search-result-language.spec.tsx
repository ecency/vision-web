import { describe, expect, it, vi } from "vitest";
import "@testing-library/jest-dom/vitest";
import { act, render, screen } from "@testing-library/react";
import i18next from "i18next";

vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams("") }));
vi.mock("@/app/(staticPages)/faq/_components/faq-category", () => ({
  FaqCategory: ({ categoryTitle }: { categoryTitle: string }) => <h2>{categoryTitle}</h2>
}));
vi.mock("@/app/(staticPages)/faq/utils", () => ({ searchWithinFaq: () => [] }));

import { useGlobalStore } from "@/core/global-store";
import { FaqSearchResult } from "@/app/(staticPages)/faq/_components/faq-search-result";

/*
  PR #2249 review: a language switch no longer re-mounts the page, so FAQ
  category titles must re-render in place when the store language changes.
*/
describe("FaqSearchResult language switch", () => {
  it("re-renders category titles in the new language without a re-mount", () => {
    const t = vi.spyOn(i18next, "t").mockImplementation(((key: string) => key) as any);
    render(<FaqSearchResult />);
    expect(screen.getByText("static.faq.about-ecency")).toBeInTheDocument();
    t.mockImplementation(((key: string) => `es:${key}`) as any);
    act(() => useGlobalStore.setState({ lang: "es-ES" } as any));
    expect(screen.getByText("es:static.faq.about-ecency")).toBeInTheDocument();
    t.mockRestore();
  });
});
