import { fireEvent, screen, waitFor } from "@testing-library/react";
import React from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useActiveAccount } from "@/core/hooks/use-active-account";
import { mockActiveUser, renderWithQueryClient } from "@/specs/test-utils";

const feedback = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn() }));
const chatSessionFetch = vi.hoisted(() => vi.fn());
vi.mock("@/features/shared", () => feedback);
vi.mock("@/features/chat/chat-session", async () => ({
  ...(await vi.importActual<object>("@/features/chat/chat-session")),
  chatSessionFetch
}));

import { DmPrivacySettings } from "@/app/(dynamicPages)/profile/[username]/settings/_dm-privacy";

const reply = (status: number, body: object) => new Response(JSON.stringify(body), { status });
const choose = async (value: string) =>
  fireEvent.change(await screen.findByRole("combobox"), { target: { value } });

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.mocked(useActiveAccount).mockReturnValue({
    activeUser: mockActiveUser({ username: "alice" }),
    username: "alice"
  } as never);
});
afterEach(() => void vi.restoreAllMocks());

it("says so when the choice of who may write was not saved", async () => {
  chatSessionFetch.mockImplementation(async (_url: string, init?: RequestInit) =>
    init?.method === "PUT" ? reply(502, { error: "down" }) : reply(200, { privacy: "all" })
  );
  renderWithQueryClient(<DmPrivacySettings />);
  await choose("none");
  await waitFor(() => expect(feedback.error).toHaveBeenCalledWith("settings.dm-privacy-failed"));
  expect(feedback.success).not.toHaveBeenCalled();
});
