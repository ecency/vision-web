import { useState } from "react";
import { act, fireEvent, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithQueryClient } from "@/specs/test-utils";

interface DialogProps {
  username: string;
  resumePaymentIntent?: string;
  onHide: () => void;
  onPaid: (intent: string) => void;
  onSettled: () => void;
  onNotFound: () => void;
}
const h = vi.hoisted(() => ({ username: "alice", dialog: undefined as unknown }));
const dialog = () => h.dialog as DialogProps;

vi.mock("next/dynamic", () => ({
  default: (load: () => Promise<unknown>) =>
    String(load).includes("ProDialog")
      ? (props: DialogProps) => {
          h.dialog = props;
          const [openedFor] = useState(props.username);
          return <div data-testid="opened-for" title={openedFor}>dialog</div>;
        }
      : () => null
}));
vi.mock("next/link", () => ({ default: ({ children }: { children: React.ReactNode }) => <>{children}</> }));
vi.mock("next/image", () => ({ default: () => null }));
vi.mock("@/core/hooks/use-active-account", () => ({ useActiveAccount: () => ({ username: h.username }) }));
vi.mock("@/features/shared/login-required", () => ({
  LoginRequired: ({ children }: { children: React.ReactNode }) => <>{children}</>
}));
vi.mock("@/features/shared/boost", () => ({ BoostDialog: () => null }));
vi.mock("@/features/shared/purchase-qr", () => ({ PurchaseQrDialog: () => null }));
vi.mock("@/features/shared/navbar/navbar-perks-button", () => ({ PERKS_SEEN_KEY: "seen" }));
vi.mock("@/features/pro", () => ({ isProMember: () => false }));
vi.mock("@/app/perks/components", () => ({
  PerksBasicCard: (props: { children: React.ReactNode; onClick?: () => void }) => (
    <div onClick={props.onClick}>{props.children}</div>
  ),
  PerksPointsCard: () => null,
  PerksPointsSpinBanner: () => null,
  PerksPromoteCard: () => null,
  PerksQuestsSection: () => null
}));

import { PerksPage } from "@/app/perks/_page";

const open = () => fireEvent.click(screen.getByText("pro.perk-card-title"));

// A payment that went through is continued when the dialog is opened again: a
// new checkout would charge for it a second time.
describe("a Pro payment still being activated", () => {
  beforeEach(() => {
    h.username = "alice";
    h.dialog = undefined;
    sessionStorage.clear();
    window.history.replaceState({}, "", "/perks");
  });

  it("is resumed when the dialog is opened again", () => {
    renderWithQueryClient(<PerksPage />);
    open();
    expect(dialog().resumePaymentIntent).toBeUndefined();
    act(() => dialog().onPaid("pi_1"));
    act(() => dialog().onHide());
    expect(screen.queryByText("dialog")).toBeNull();
    open();
    expect(dialog().resumePaymentIntent).toBe("pi_1");
  });

  it("is resumed after a return from the bank, too", () => {
    window.history.replaceState({}, "", "/perks?pro=1&payment_intent=pi_2&redirect_status=succeeded");
    renderWithQueryClient(<PerksPage />);
    expect(dialog().resumePaymentIntent).toBe("pi_2");
    act(() => dialog().onPaid("pi_2"));
    act(() => dialog().onHide());
    open();
    expect(dialog().resumePaymentIntent).toBe("pi_2");
  });

  it("is resumed after the page was left and opened again", () => {
    const view = renderWithQueryClient(<PerksPage />);
    open();
    act(() => dialog().onPaid("pi_1"));
    view.unmount();
    renderWithQueryClient(<PerksPage />);
    open();
    expect(dialog().resumePaymentIntent).toBe("pi_1");
  });

  it("belongs to the account that paid, also after a return from the bank", () => {
    window.history.replaceState({}, "", "/perks?pro=1&buyer=bob&payment_intent=pi_2&redirect_status=succeeded");
    const view = renderWithQueryClient(<PerksPage />);
    expect(screen.queryByText("dialog")).toBeNull();
    expect(window.location.search).toBe("");
    h.username = "bob";
    view.rerender(<PerksPage />);
    open();
    expect(dialog().resumePaymentIntent).toBe("pi_2");
  });

  it("is kept while another account pays and settles in the same tab", () => {
    const view = renderWithQueryClient(<PerksPage />);
    open();
    act(() => dialog().onPaid("pi_1"));
    act(() => dialog().onHide());
    h.username = "bob";
    view.rerender(<PerksPage />);
    open();
    act(() => dialog().onPaid("pi_2"));
    act(() => dialog().onSettled());
    act(() => dialog().onHide());
    h.username = "alice";
    view.rerender(<PerksPage />);
    open();
    expect(dialog().resumePaymentIntent).toBe("pi_1");
  });

  it("is not replaced by, or kept from, a payment only the address names", () => {
    const view = renderWithQueryClient(<PerksPage />);
    open();
    act(() => dialog().onPaid("pi_1"));
    view.unmount();
    window.history.replaceState({}, "", "/perks?pro=1&buyer=alice&payment_intent=pi_x&redirect_status=succeeded");
    const again = renderWithQueryClient(<PerksPage />);
    expect(dialog().resumePaymentIntent).toBe("pi_1");
    again.unmount();

    sessionStorage.clear();
    window.history.replaceState({}, "", "/perks?pro=1&payment_intent=pi_x&redirect_status=succeeded");
    renderWithQueryClient(<PerksPage />);
    // Closed before its order was looked up, it is tried again.
    act(() => dialog().onHide());
    open();
    expect(dialog().resumePaymentIntent).toBe("pi_x");
    act(() => dialog().onNotFound());
    act(() => dialog().onHide());
    open();
    expect(dialog().resumePaymentIntent).toBeUndefined();
  });

  it("is still kept on the page when the browser refuses storage", () => {
    const refuse = () => {
      throw new Error("denied");
    };
    const set = vi.spyOn(Storage.prototype, "setItem").mockImplementation(refuse);
    const get = vi.spyOn(Storage.prototype, "getItem").mockImplementation(refuse);
    try {
      renderWithQueryClient(<PerksPage />);
      open();
      act(() => dialog().onPaid("pi_1"));
      act(() => dialog().onHide());
      open();
      expect(dialog().resumePaymentIntent).toBe("pi_1");
    } finally {
      set.mockRestore();
      get.mockRestore();
    }
  });

  it("survives a reload before its order is looked up, for the account that paid", () => {
    window.history.replaceState({}, "", "/perks?pro=1&buyer=bob&payment_intent=pi_2&redirect_status=succeeded");
    renderWithQueryClient(<PerksPage />).unmount();
    h.username = "bob";
    renderWithQueryClient(<PerksPage />);
    expect(dialog().resumePaymentIntent).toBe("pi_2");
  });

  it("is not made up for an account named like a property of every object", () => {
    h.username = "constructor";
    renderWithQueryClient(<PerksPage />);
    open();
    expect(dialog().resumePaymentIntent).toBeUndefined();
  });

  it("does not share an open dialog with another account", () => {
    const view = renderWithQueryClient(<PerksPage />);
    open();
    h.username = "bob";
    view.rerender(<PerksPage />);
    expect(screen.getByTestId("opened-for").title).toBe("bob");
  });

  it("is forgotten once it is settled", () => {
    renderWithQueryClient(<PerksPage />);
    open();
    act(() => dialog().onPaid("pi_1"));
    act(() => dialog().onSettled());
    act(() => dialog().onHide());
    open();
    expect(dialog().resumePaymentIntent).toBeUndefined();
  });

  it("is not handed to another account", () => {
    const view = renderWithQueryClient(<PerksPage />);
    open();
    act(() => dialog().onPaid("pi_1"));
    act(() => dialog().onHide());
    h.username = "bob";
    view.rerender(<PerksPage />);
    open();
    expect(dialog().resumePaymentIntent).toBeUndefined();
  });
});
