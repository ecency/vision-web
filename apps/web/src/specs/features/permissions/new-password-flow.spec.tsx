import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { useActiveAccount } from "@/core/hooks/use-active-account";

const h = vi.hoisted(() => ({
  account: undefined as unknown,
  downloads: 0,
  confirm: undefined as any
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
vi.mock("@/utils/master-password", () => ({ generateMasterPassword: () => "P5new" }));
vi.mock("@/features/wallet", () => ({ useDownloadKeys: () => () => void h.downloads++ }));
vi.mock(
  "@/app/(dynamicPages)/profile/[username]/permissions/_components/add-keys-steps/step-4-confirm",
  () => ({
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
    onHide.mockReset();
    vi.mocked(useActiveAccount).mockReturnValue({ activeUser: { username: "alice" } } as never);
    h.account = {
      owner: auth(["OLD_OWNER"]),
      active: auth(["OLD_ACTIVE"]),
      posting: auth(["OLD_POSTING"]),
      memo_key: "OLD_MEMO"
    };
  });
  const open = () => render(<ManageKeysDialog show={true} onHide={onHide} initialMode="password" />);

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

  it("opens the user's own mail app with a copy", () => {
    const openWindow = vi.spyOn(window, "open").mockReturnValue(null);
    open();
    fireEvent.click(screen.getByText("permissions.new-password.email"));
    const [url, target] = openWindow.mock.calls[0];
    expect(String(url)).toMatch(/^mailto:\?subject=.+&body=.+/);
    // Not in place of this page: the password on it would be gone.
    expect(target).toBe("_blank");
    openWindow.mockRestore();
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
