import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import React from "react";
import { beforeEach, expect, it, vi } from "vitest";
import { useActiveAccount } from "@/core/hooks/use-active-account";
import { mockActiveUser, renderWithQueryClient } from "@/specs/test-utils";

const feedback = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn() }));
const updateAccount = vi.hoisted(() => vi.fn());
const profile = vi.hoisted(() => ({ name: "Bob", about: "tea", pinned: "old-post" }));
vi.mock("@/features/shared", () => ({ ...feedback, ImageUploadButton: () => null }));
vi.mock("@/utils", async () => ({
  ...(await vi.importActual<object>("@/utils")),
  getSdkAuthContext: vi.fn(() => ({})),
  getUser: vi.fn(() => undefined)
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("@/api/mutations", () => ({ useUpdateCommunity: () => ({ mutateAsync: vi.fn(async () => ({})) }) }));
vi.mock("@/app/(dynamicPages)/community/[community]/_components/community-settings/community-settings-advanced", () => ({
  CommunitySettingsAdvanced: () => null
}));
vi.mock("@/app/(dynamicPages)/community/[community]/_components/community-settings/community-settings-general-info", () => ({
  CommunitySettingsGeneralInfo: () => null
}));
vi.mock("@ecency/sdk", async () => ({
  ...(await vi.importActual<object>("@ecency/sdk")),
  getAccountFullQueryOptions: (username: string) => ({
    queryKey: ["account", username],
    queryFn: async () => ({
      name: username,
      profile,
      posting_json_metadata: JSON.stringify({ profile: { ...profile, beneficiary: { account: "bob", weight: 500 } } })
    })
  }),
  useAccountUpdate: () => ({ mutateAsync: updateAccount, isPending: false })
}));

import { CommunitySettingsDialog } from "@/app/(dynamicPages)/community/[community]/_components/community-settings";
import { ProfileEdit } from "@/app/(dynamicPages)/profile/[username]/settings/_edit";

const settle = () => act(async () => void (await new Promise((resolve) => setTimeout(resolve, 50))));
const unhandled: unknown[] = [];
const onUnhandled = (reason: unknown) => void unhandled.push(reason);
const submit = async () => {
  await act(async () => void fireEvent.submit(document.querySelector("form")!));
  await settle();
};

beforeEach(() => {
  vi.clearAllMocks();
  unhandled.length = 0;
  process.on("unhandledRejection", onUnhandled);
  document.body.innerHTML = '<div id="modal-overlay-container"></div><div id="modal-dialog-container"></div>';
  vi.mocked(useActiveAccount).mockReturnValue({
    activeUser: mockActiveUser({ username: "hive-1" }),
    username: "hive-1"
  } as never);
  return () => void process.off("unhandledRejection", onUnhandled);
});

it("a profile that could not be saved is reported, and no success", async () => {
  updateAccount.mockRejectedValue(new Error("no node"));
  renderWithQueryClient(<ProfileEdit />);
  await screen.findByDisplayValue("Bob");
  await submit();
  await waitFor(() => expect(feedback.error).toHaveBeenCalledTimes(1));
  expect(feedback.success).not.toHaveBeenCalled();
  expect(unhandled).toEqual([]);
});

it("saving the profile leaves the pinned post to the account", async () => {
  updateAccount.mockResolvedValue({});
  renderWithQueryClient(<ProfileEdit />);
  await screen.findByDisplayValue("Bob");
  await submit();
  expect(updateAccount).toHaveBeenCalledTimes(1);
  expect(updateAccount.mock.calls[0][0].profile).not.toHaveProperty("pinned");
});

it("saving the profile sends what was changed in the form, nothing else", async () => {
  updateAccount.mockResolvedValue({});
  renderWithQueryClient(<ProfileEdit />);
  fireEvent.change(await screen.findByDisplayValue("tea"), { target: { value: "" } });
  await submit();
  expect(updateAccount.mock.calls[0][0].profile).toEqual({ about: "" });
});

it("a default beneficiary of a community that could not be saved is reported", async () => {
  updateAccount.mockRejectedValue(new Error("no node"));
  const onHide = vi.fn();
  renderWithQueryClient(
    <CommunitySettingsDialog
      community={{ name: "hive-1", title: "Teas", about: "Tea", lang: "en", description: "", flag_text: "", is_nsfw: false } as never}
      onHide={onHide}
    />
  );
  await settle();
  await submit();
  expect(updateAccount).toHaveBeenCalledTimes(1);
  expect(feedback.error).toHaveBeenCalledTimes(1);
  expect(onHide).not.toHaveBeenCalled();
  expect(unhandled).toEqual([]);
});
