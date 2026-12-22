import { render, screen } from "@testing-library/react";
import React from "react";
import { expect, it, vi } from "vitest";
import "@testing-library/jest-dom";

vi.mock("@/utils", async () => ({
  ...(await vi.importActual<object>("@/utils")),
  random: vi.fn(),
  getAccessToken: vi.fn(() => "mock-token")
}));
vi.mock("@/core/entries/card-image-safely", () => ({ getEntryCardImageSafely: () => null }));
vi.mock("@/features/pro", () => ({ ProBadge: () => null }));
vi.mock("@/features/shared/tag", () => ({ TagLink: () => null }));
vi.mock("@/features/shared", () => ({
  EcencySourceBadge: () => null,
  EntryLink: ({ children }: { children: React.ReactNode }) => <a href="/post">{children}</a>,
  FormattedCurrency: ({ value }: { value: number }) => <>{value}</>,
  ProfileLink: () => null,
  UserAvatar: () => null
}));

import { SearchListItem } from "@/features/shared/search-list-item";

it("puts no link inside a link: a development server refuses to show such a row", () => {
  const res = { author: "bob", permlink: "tea", title: "Tea", body: "", payout: 4.2, total_votes: 38, children: 7 };
  const { container } = render(<SearchListItem res={res as any} />);
  expect(container.querySelector("a a")).toBeNull();
  ["4.2", "38", "7"].forEach((text) => expect(screen.getByText(text).closest("a")).toHaveAttribute("href", "/post"));
});
