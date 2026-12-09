import React from "react";
import "@testing-library/jest-dom";
import { describe, expect, it, vi } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";

vi.mock("@/core/hooks/use-active-account", () => ({
  useActiveAccount: () => ({ activeUser: null })
}));
vi.mock("@ecency/sdk", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@ecency/sdk")>()),
  getSearchAccountsByUsernameQueryOptions: (q: string) => ({ queryKey: ["search", q] })
}));
vi.mock("@tanstack/react-query", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@tanstack/react-query")>()),
  useQuery: () => ({ data: ["alice"], isLoading: false })
}));
vi.mock("@/features/shared/user-avatar", () => ({ UserAvatar: () => null }));

import { SearchByUsername } from "@/features/shared/search-by-username";

describe("SearchByUsername suggestions", () => {
  it("reopens on focus after a click outside closed the list", async () => {
    render(
      <div>
        <span>outside</span>
        <SearchByUsername setUsername={() => {}} />
      </div>
    );
    const input = screen.getByRole("textbox");
    fireEvent.focus(input);
    expect(await screen.findByText("alice")).toBeInTheDocument();

    fireEvent.mouseDown(screen.getByText("outside"));
    await waitFor(() => expect(screen.queryByText("alice")).toBeNull());

    fireEvent.blur(input);
    fireEvent.focus(input);
    expect(await screen.findByText("alice")).toBeInTheDocument();
  });
});
