import "@testing-library/jest-dom";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import i18next from "i18next";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useActiveAccount } from "@/core/hooks/use-active-account";
import { useGlobalStore } from "@/core/global-store";
import { Preferences } from "@/app/(dynamicPages)/profile/[username]/settings/_preferences";
import { mockActiveUser, renderWithQueryClient } from "@/specs/test-utils";

const error = vi.hoisted(() => vi.fn());
vi.mock("@/features/shared", () => ({ error, success: vi.fn() }));
vi.mock("@/api/queries", () => ({ useClientTheme: () => ["day", vi.fn()] }));
vi.mock("@/api/mutations", () => ({
  useUpdateNotificationsSettings: () => ({ mutateAsync: vi.fn() })
}));
vi.mock("@/api/notifications-settings", () => ({
  getWebNotificationsSettingsQueryOptions: () => ({ queryKey: ["settings"], queryFn: () => ({}) })
}));

describe("the currency in the settings", () => {
  beforeEach(() => {
    vi.mocked(useActiveAccount).mockReturnValue({
      activeUser: mockActiveUser({ username: "alice" }),
      username: "alice"
    } as unknown as ReturnType<typeof useActiveAccount>);
  });

  it("says so when it could not be changed", async () => {
    useGlobalStore.setState({
      setCurrency: vi.fn(async () => {
        throw new Error("no rate");
      })
    });
    renderWithQueryClient(<Preferences />);
    const label = screen.getByText(i18next.t("preferences.currency"));
    fireEvent.change(label.parentElement!.querySelector("select")!, { target: { value: "EUR" } });
    await waitFor(() => expect(error).toHaveBeenCalledWith("no rate", expect.anything()));
  });
});
