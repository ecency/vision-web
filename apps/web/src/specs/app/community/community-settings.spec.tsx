import { act, fireEvent, screen } from "@testing-library/react";
import "@testing-library/jest-dom";
import React from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useActiveAccount } from "@/core/hooks/use-active-account";
import { mockActiveUser, mockCommunity, renderWithQueryClient } from "@/specs/test-utils";

const chain = vi.hoisted(() => ({
  updateCommunity: vi.fn(),
  updateAccount: vi.fn(),
  beneficiary: undefined as object | undefined,
  isDown: false
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn() }),
  useParams: () => ({ community: "hive-123456" })
}));
vi.mock("@/features/shared", () => ({ error: vi.fn() }));
vi.mock("@/utils", async () => ({
  ...(await vi.importActual<object>("@/utils")),
  random: vi.fn(),
  getAccessToken: vi.fn(() => "mock-token"),
  getSdkAuthContext: vi.fn(() => ({}))
}));
vi.mock("@/api/mutations", () => ({
  useUpdateCommunity: () => ({ mutateAsync: chain.updateCommunity })
}));
vi.mock("@ecency/sdk", async () => ({
  ...(await vi.importActual<object>("@ecency/sdk")),
  getAccountFullQueryOptions: (name: string) => ({
    queryKey: ["account", name],
    queryFn: async () => {
      if (chain.isDown) throw new Error("no node");
      const profile = { beneficiary: chain.beneficiary };
      return { name, profile, posting_json_metadata: JSON.stringify({ profile }) };
    }
  }),
  getAccountsQueryOptions: ([name]: string[]) => ({
    queryKey: ["accounts", name],
    queryFn: async () => (name === "nobody-here" ? [] : [{ name }])
  }),
  useAccountUpdate: () => ({ mutateAsync: chain.updateAccount })
}));

import { CommunitySettingsDialog } from "@/app/(dynamicPages)/community/[community]/_components/community-settings";

const settle = () =>
  act(async () => void (await new Promise((resolve) => setTimeout(resolve, 30))));
const field = (name: string) => document.querySelector<HTMLInputElement>(`[name="${name}"]`)!;
const write = (name: string, value: string) => fireEvent.change(field(name), { target: { value } });
const save = async () => {
  await act(async () => void fireEvent.submit(document.querySelector("form")!));
  await settle();
};
const onHide = vi.fn();
const open = async (stored: object = {}) => {
  renderWithQueryClient(
    <CommunitySettingsDialog
      community={mockCommunity({
        name: "hive-123456",
        title: "Teas",
        about: "Tea",
        flag_text: "",
        ...stored
      })}
      onHide={onHide}
    />
  );
  await settle();
};

beforeEach(() => {
  vi.clearAllMocks();
  Object.assign(chain, { beneficiary: undefined, isDown: false });
  chain.updateAccount.mockResolvedValue({});
  chain.updateCommunity.mockResolvedValue({});
  document.body.innerHTML =
    '<div id="modal-overlay-container"></div><div id="modal-dialog-container"></div>';
  vi.mocked(useActiveAccount).mockReturnValue({
    activeUser: mockActiveUser({ username: "alice" }),
    username: "alice"
  } as never);
});

describe("the settings of a community", () => {
  it.each([
    ["title", "ab", "validation.min-length"],
    ["title", "#teas", "communities-create.title-prefix"],
    ["title", "t".repeat(21), "validation.max-length"],
    ["about", "a".repeat(121), "validation.max-length"],
    ["description", "a".repeat(1001), "validation.max-length"],
    ["rules", "a".repeat(1001), "validation.max-length"]
  ])(
    "with a refused %s like %j are not sent, and the field says why",
    async (name, value, message) => {
      await open();
      write(name, value);
      await save();
      expect(chain.updateCommunity).not.toHaveBeenCalled();
      expect(onHide).not.toHaveBeenCalled();
      expect(screen.getByText(message)).toBeInTheDocument();
      expect(field(name)).toHaveAttribute("aria-invalid", "true");
    }
  );

  it("are sent without blanks at the ends, and an emoji counts as one character", async () => {
    await open();
    write("title", ` ${"🍵".repeat(20)} `);
    write("about", "");
    write("rules", "Be kind\n");
    await save();
    expect(chain.updateCommunity).toHaveBeenCalledWith({
      payload: expect.objectContaining({ title: "🍵".repeat(20), about: "", flag_text: "Be kind" })
    });
    expect(onHide).toHaveBeenCalled();
  });

  it("show a text that was stored too long, for its owner to shorten", async () => {
    await open({ description: "a".repeat(1500) });
    expect(field("description")).toHaveValue("a".repeat(1500));
    await save();
    expect(chain.updateCommunity).not.toHaveBeenCalled();
    write("description", "All about tea");
    await save();
    expect(chain.updateCommunity).toHaveBeenCalledTimes(1);
  });

  describe("the default beneficiary", () => {
    const NAME = "defaultBeneficiaryUsername";
    const PERCENT = "defaultBeneficiaryReward";
    const as = (username: string) =>
      vi.mocked(useActiveAccount).mockReturnValue({
        activeUser: mockActiveUser({ username }),
        username
      } as never);
    beforeEach(() => {
      as("hive-123456");
      chain.beneficiary = { account: "bob", weight: 500 };
    });

    it("is stored as the chain takes it", async () => {
      await open();
      write(NAME, " @Carol ");
      write(PERCENT, "5.1");
      await save();
      expect(chain.updateAccount).toHaveBeenCalledWith({
        profile: { beneficiary: { account: "carol", weight: 510 } }
      });
      expect(onHide).toHaveBeenCalled();
    });

    it("is taken away when its owner empties the field", async () => {
      await open();
      expect(field(NAME)).toHaveValue("bob");
      write(NAME, "");
      await save();
      expect(chain.updateAccount).toHaveBeenCalledTimes(1);
      const [{ profile }] = chain.updateAccount.mock.calls[0];
      expect(JSON.parse(JSON.stringify(profile))).toEqual({});
      expect(profile).toHaveProperty("beneficiary", undefined);
      expect(onHide).toHaveBeenCalled();
    });

    it.each([
      ["there is none", false],
      ["it could not be read", true]
    ])("is left alone with an empty field when %s", async (_, isDown) => {
      Object.assign(chain, { beneficiary: undefined, isDown });
      await open();
      await save();
      expect(chain.updateCommunity).toHaveBeenCalledTimes(1);
      expect(chain.updateAccount).not.toHaveBeenCalled();
      expect(onHide).toHaveBeenCalled();
    });

    it.each([
      [NAME, "no name!", "validation.invalid-account-name"],
      [NAME, "nobody-here", "validation.account-not-found"],
      [PERCENT, "0", "validation.percent"],
      [PERCENT, "101", "validation.percent"],
      [PERCENT, "", "validation.percent"]
    ])("is not sent with the %s %j, and the field says why", async (name, value, message) => {
      await open();
      write(name, value);
      await save();
      expect(chain.updateAccount).not.toHaveBeenCalled();
      expect(chain.updateCommunity).not.toHaveBeenCalled();
      expect(screen.getByText(message)).toBeInTheDocument();
      expect(field(name)).toHaveAttribute("aria-invalid", "true");
    });

    it("does not keep another admin from saving the rest", async () => {
      as("alice");
      chain.beneficiary = { account: "No name!", weight: 50 };
      await open();
      await save();
      expect(chain.updateCommunity).toHaveBeenCalledTimes(1);
      expect(chain.updateAccount).not.toHaveBeenCalled();
      expect(onHide).toHaveBeenCalled();
    });
  });

  it("offer no language that is refused", async () => {
    await open();
    const languages = Array.from(document.querySelectorAll('[name="lang"] option'));
    expect(languages.map((option) => option.getAttribute("value"))).not.toContain("zu");
  });
});
