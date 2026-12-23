import { describe, it, expect, vi, beforeEach } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import "@testing-library/jest-dom";
import { useActiveAccount } from "@/core/hooks/use-active-account";

const ext = vi.hoisted(() => ({
  detected: [] as { id: string; name: string; icon: string }[]
}));

vi.mock("@/utils/hive-extensions", async () => {
  const actual = await vi.importActual<typeof import("@/utils/hive-extensions")>(
    "@/utils/hive-extensions"
  );
  return {
    ...actual,
    getDetectedExtensions: () => ext.detected,
    hasAnyHiveExtension: () => ext.detected.length > 0,
    setPreferredExtensionId: vi.fn()
  };
});
vi.mock("@/core/hooks/use-active-account");
vi.mock("@ecency/sdk/wallets", () => ({
  deriveHiveKeys: vi.fn(),
  detectHiveKeyDerivation: () =>
    new Promise((resolve) => setTimeout(() => resolve("master-password"), 200))
}));
vi.mock("@/utils/client", () => ({ shouldUseKeychainMobile: vi.fn(() => false) }));
vi.mock("@/utils/keychain", () => ({ isInAppBrowser: vi.fn(() => false) }));
vi.mock("@/utils/user-token", () => ({ getLoginType: vi.fn(() => "keychain") }));
vi.mock("@/utils", () => ({
  useIsMobile: vi.fn(() => false),
  random: vi.fn(),
  getAccessToken: vi.fn(() => "mock-token")
}));
vi.mock("next/image", () => ({
  __esModule: true,
  default: (props: any) => <img {...props} />
}));

import { PrivateKey } from "@ecency/sdk";
import { KeyOrHot } from "@/features/shared/key-or-hot";

describe("KeyOrHot - owner authority", () => {
  beforeEach(() => {
    (useActiveAccount as any).mockReturnValue({ activeUser: { username: "alice" } });
    ext.detected = [
      { id: "keychain", name: "Keychain", icon: "/assets/keychain.png" },
      { id: "hive-keeper", name: "Hive Keeper", icon: "/assets/keeper.svg" }
    ];
  });

  it("offers the extension button for active authority", () => {
    render(<KeyOrHot inProgress={false} onKey={vi.fn()} onKc={vi.fn()} authority="active" />);
    expect(screen.getByText("key-or-hot.with-extension")).toBeInTheDocument();
    expect(screen.queryByText("key-or-hot.owner-key-only")).not.toBeInTheDocument();
  });

  it("hides every extension for owner authority and explains why", () => {
    render(<KeyOrHot inProgress={false} onKey={vi.fn()} onKc={vi.fn()} authority="owner" />);
    expect(screen.queryByText("key-or-hot.with-extension")).not.toBeInTheDocument();
    expect(screen.getByText("key-or-hot.owner-key-only")).toBeInTheDocument();
  });
});

describe("KeyOrHot - while an operation is being sent", () => {
  beforeEach(() => {
    (useActiveAccount as any).mockReturnValue({ activeUser: { username: "alice" } });
  });

  it.each(["one extension", "several extensions", "the open chooser"])(
    "no button can send it a second time: %s",
    (state) => {
      ext.detected = [
        { id: "keychain", name: "Keychain", icon: "/assets/keychain.png" },
        { id: "hive-keeper", name: "Hive Keeper", icon: "/assets/keeper.svg" }
      ].slice(0, state === "one extension" ? 1 : 2);
      const handlers = { onKey: vi.fn(), onKc: vi.fn(), onHot: vi.fn() };
      const { rerender } = render(<KeyOrHot inProgress={false} {...handlers} />);
      if (state === "the open chooser") {
        fireEvent.click(screen.getByText("key-or-hot.with-extension"));
      }
      for (const button of screen.getAllByRole("button")) expect(button).toBeEnabled();

      rerender(<KeyOrHot inProgress={true} {...handlers} />);
      for (const button of screen.getAllByRole("button")) expect(button).toBeDisabled();
    }
  );

  it("nor the MetaMask button", async () => {
    vi.mocked((await import("@/utils/user-token")).getLoginType).mockReturnValueOnce("metamask");
    render(<KeyOrHot inProgress={true} onKey={vi.fn()} onMetaMask={vi.fn()} />);
    expect(screen.getByRole("button")).toBeDisabled();
  });

  it("two quick clicks on Sign give the key once", async () => {
    const onKey = vi.fn();
    vi.spyOn(PrivateKey, "fromLogin").mockReturnValue({ toString: () => "wif" } as never);
    render(<KeyOrHot inProgress={false} onKey={onKey} />);
    // a password, so that the key is derived first, which takes a moment
    fireEvent.change(document.querySelector("input")!, { target: { value: "P5some-master-password" } });
    const sign = screen.getByText("key-or-hot.sign").closest("button")!;
    fireEvent.click(sign);
    await new Promise((resolve) => setTimeout(resolve, 100)); // the key is still being derived
    fireEvent.click(sign);
    await waitFor(() => expect(onKey).toHaveBeenCalled());
    await new Promise((resolve) => setTimeout(resolve, 500));
    expect(onKey).toHaveBeenCalledTimes(1);
  });

  it("a click while the first one is still being handled does nothing", async () => {
    let finish = () => {};
    const onKey = vi.fn(() => new Promise<void>((resolve) => (finish = resolve)));
    vi.spyOn(PrivateKey, "fromLogin").mockReturnValue({ toString: () => "wif" } as never);
    render(<KeyOrHot inProgress={false} onKey={onKey} />);
    fireEvent.change(document.querySelector("input")!, { target: { value: "P5some-master-password" } });
    const sign = screen.getByText("key-or-hot.sign").closest("button")!;
    fireEvent.click(sign);
    await waitFor(() => expect(onKey).toHaveBeenCalledTimes(1));
    fireEvent.click(sign); // the handler still reads the account
    await new Promise((resolve) => setTimeout(resolve, 400));
    expect(onKey).toHaveBeenCalledTimes(1);

    finish(); // and after it, for example a refused key, another one can be tried
    await new Promise((resolve) => setTimeout(resolve, 0));
    fireEvent.click(sign);
    await waitFor(() => expect(onKey).toHaveBeenCalledTimes(2));
  });
});
