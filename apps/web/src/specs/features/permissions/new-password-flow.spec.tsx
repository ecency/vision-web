import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import i18next from "i18next";
import { useActiveAccount } from "@/core/hooks/use-active-account";

const h = vi.hoisted(() => ({
  account: undefined as unknown,
  downloads: 0,
  confirm: undefined as any,
  password: "P5new",
  isMobile: false
}));

vi.mock("@/core/hooks/use-active-account");
vi.mock("@tanstack/react-query", async () => ({
  ...(await vi.importActual<Record<string, unknown>>("@tanstack/react-query")),
  useQuery: (opts: { select?: (a: unknown) => unknown }) => ({
    data: h.account && opts.select ? opts.select(h.account) : h.account
  }),
  useQueryClient: () => ({})
}));
vi.mock("@ecency/sdk", async () => ({ ...(await vi.importActual<object>("@ecency/sdk")) }));
vi.mock("@/utils/master-password", () => ({ generateMasterPassword: () => h.password }));
vi.mock("@/utils/is-mobile", () => ({ useIsMobile: () => h.isMobile }));
vi.mock("@/features/wallet", () => ({ useDownloadKeys: () => () => void h.downloads++ }));
vi.mock(
  "@/app/(dynamicPages)/profile/[username]/permissions/_components/add-keys-steps/step-4-confirm",
  () => ({
    PasswordBox: ({ password }: { password: string }) => <p>{password}</p>,
    Step4Confirm: (props: unknown) => {
      h.confirm = props;
      return <p>confirm step</p>;
    }
  })
);

import { ManageKeysDialog } from "@/app/(dynamicPages)/profile/[username]/permissions/_components/manage-keys-dialog";

const auth = (keys: string[], weight_threshold = 1) => ({
  weight_threshold,
  account_auths: [["ecency.app", 1]],
  key_auths: keys.map((k) => [k, 1])
});
const next = () => screen.getByText("g.continue").closest("button")!;
const tickSaved = () => fireEvent.click(screen.getByLabelText("permissions.new-password.saved"));

describe("creating a new password", () => {
  const onHide = vi.fn();
  beforeEach(() => {
    h.downloads = 0;
    h.confirm = undefined;
    h.password = "P5new";
    h.isMobile = false;
    onHide.mockReset();
    vi.mocked(useActiveAccount).mockReturnValue({ activeUser: { username: "alice" } } as never);
    h.account = {
      owner: auth(["OLD_OWNER"]),
      active: auth(["OLD_ACTIVE"]),
      posting: auth(["OLD_POSTING"]),
      memo_key: "OLD_MEMO"
    };
  });
  const open = () =>
    render(<ManageKeysDialog show={true} onHide={onHide} initialMode="password" />);

  it("goes on only when the user says it is saved, and downloads the file", () => {
    open();
    expect(screen.getByText("P5new")).toBeTruthy();
    expect(next().disabled).toBe(true);
    tickSaved();
    fireEvent.click(next());
    expect(h.downloads).toBe(1);
    expect(screen.getByText("confirm step")).toBeTruthy();
  });

  it("replaces every key of the old password without asking about keys", () => {
    open();
    tickSaved();
    fireEvent.click(next());
    expect(h.confirm.keysToRevokeByAuthority).toEqual({
      owner: ["OLD_OWNER"],
      active: ["OLD_ACTIVE"],
      posting: ["OLD_POSTING"],
      memo: []
    });
    expect(h.confirm.replacesPassword).toBe(true);
  });

  it("shows the keys when there are more, all ticked, and keeps one that is unticked", () => {
    h.account = { ...(h.account as object), active: auth(["OLD_ACTIVE", "WALLET_KEY"]) };
    open();
    tickSaved();
    fireEvent.click(next());
    const boxes = screen.getAllByRole<HTMLInputElement>("checkbox");
    expect(boxes.map((box) => box.checked)).toEqual([true, true, true, true]);
    fireEvent.click(boxes[2]);
    fireEvent.click(screen.getByText("permissions.add-keys.step3.next-with-revoke"));
    expect(h.confirm.keysToRevokeByAuthority).toEqual({
      owner: ["OLD_OWNER"],
      active: ["OLD_ACTIVE"],
      posting: ["OLD_POSTING"],
      memo: []
    });
  });

  it("does not go on before the keys of the account are known", () => {
    h.account = undefined;
    open();
    tickSaved();
    expect(next().disabled).toBe(true);
  });

  it("asks again whether it is saved when it is another one", () => {
    open();
    tickSaved();
    expect(next().disabled).toBe(false);
    h.password = "P5other";
    fireEvent.click(screen.getByLabelText("permissions.add-keys.step2.regenerate"));
    expect(screen.getByText("P5other")).toBeTruthy();
    expect(next().disabled).toBe(true);
  });

  it("keeps what was unticked after a step back, until the account has another key", () => {
    h.account = { ...(h.account as object), active: auth(["OLD_ACTIVE", "WALLET_KEY"]) };
    const { rerender } = open();
    tickSaved();
    fireEvent.click(next());
    const ticks = () => screen.getAllByRole<HTMLInputElement>("checkbox").map((box) => box.checked);
    fireEvent.click(screen.getAllByRole("checkbox")[2]);
    fireEvent.click(screen.getByText("permissions.add-keys.step3.next-with-revoke"));
    act(() => h.confirm.onBack());
    expect(ticks()).toEqual([true, true, false, true]);

    fireEvent.click(screen.getByText("permissions.add-keys.step3.next-with-revoke"));
    h.account = { ...(h.account as object), posting: auth(["OLD_POSTING", "NEW_KEY"]) };
    rerender(<ManageKeysDialog show={true} onHide={onHide} initialMode="password" />);
    act(() => h.confirm.onBack());
    expect(ticks()).toEqual([true, true, true, true, true]);
  });

  describe("a copy by mail", () => {
    // The words are in the strings; what goes in and how it is put into an address is here.
    const parts = (url: unknown) => {
      const [, subject, body] = /^mailto:\?subject=([^&]+)&body=([^&]+)$/.exec(String(url))!;
      return [subject, body].map(decodeURIComponent);
    };
    beforeEach(() => {
      vi.spyOn(i18next, "t").mockImplementation(((key: string, values?: { password?: string }) =>
        values?.password ? `& ${values.password}?\nline 2` : key) as never);
    });
    afterEach(() => void vi.restoreAllMocks());

    it("opens the user's own mail app beside the page", () => {
      const openWindow = vi.spyOn(window, "open").mockReturnValue(null);
      open();
      fireEvent.click(screen.getByText("permissions.new-password.email"));
      const [url, target] = openWindow.mock.calls[0];
      expect(parts(url)).toEqual(["permissions.new-password.email-subject", "& P5new?\r\nline 2"]);
      // Not in place of this page: the password on it would be gone.
      expect(target).toBe("_blank");
    });

    it("leaves no empty tab behind on a phone", () => {
      h.isMobile = true;
      const assign = vi.fn();
      const openWindow = vi.spyOn(window, "open").mockReturnValue(null);
      vi.stubGlobal("location", { ...window.location, assign });
      open();
      fireEvent.click(screen.getByText("permissions.new-password.email"));
      vi.unstubAllGlobals();
      expect(parts(assign.mock.calls[0][0])[1]).toContain("P5new");
      expect(openWindow).not.toHaveBeenCalled();
    });
  });

  it("can not be closed while the change is on its way", () => {
    open();
    tickSaved();
    fireEvent.click(next());
    h.confirm.onApplying(true);
    fireEvent.click(screen.getByLabelText("g.close"));
    expect(onHide).not.toHaveBeenCalled();
    expect(screen.getByText("confirm step")).toBeTruthy();
    h.confirm.onApplying(false);
    fireEvent.click(screen.getByLabelText("g.close"));
    expect(onHide).toHaveBeenCalledOnce();
  });

  it("says that the new password works until the user closes it", () => {
    open();
    tickSaved();
    fireEvent.click(next());
    act(() => h.confirm.onSuccess());
    expect(screen.getByText("permissions.new-password.done-title")).toBeTruthy();
    expect(screen.getByText("P5new")).toBeTruthy();
    expect(onHide).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText("permissions.new-password.download-again"));
    expect(h.downloads).toBe(2);
    fireEvent.click(screen.getByText("g.close"));
    expect(onHide).toHaveBeenCalledOnce();
  });

  it("is offered first in the list of what can be done", () => {
    render(<ManageKeysDialog show={true} onHide={onHide} />);
    fireEvent.click(screen.getByText("permissions.new-password.title"));
    expect(screen.getByLabelText("permissions.new-password.saved")).toBeTruthy();
  });
});
