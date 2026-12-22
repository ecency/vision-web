import { act, fireEvent, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useActiveAccount } from "@/core/hooks/use-active-account";
import { renderWithQueryClient } from "@/specs/test-utils";

// The code people scan must be for the account named in the field.
const qr = vi.hoisted(() => ({ compiled: [] as Array<{ url: string; finish: () => void }> }));
vi.mock("qrcode", () => ({
  default: {
    toDataURL: (url: string) =>
      new Promise((resolve) => qr.compiled.push({ url, finish: () => resolve(`data:image/png,${encodeURIComponent(url)}`) }))
  }
}));
vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams() }));
vi.mock("next/image", async () => {
  const React = await import("react");
  return {
    default: React.forwardRef<HTMLImageElement, { style?: object }>(function QrImage({ style }, ref) {
      return <img ref={ref} style={style} data-testid="qr" alt="" />;
    })
  };
});
vi.mock("@/features/shared/user-avatar", () => ({ UserAvatar: () => null }));
vi.mock("@ecency/sdk", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@ecency/sdk")>()),
  getSearchAccountsByUsernameQueryOptions: (q: string) => ({ queryKey: ["s", q], queryFn: async () => [] })
}));

import { PurchaseTypes } from "@/features/shared/purchase-qr/purchase-types";
import { PurchaseQrBuilder } from "@/features/shared/purchase-qr/purchase-qr-builder";

const shownFor = () => {
  const src = decodeURIComponent((screen.getByTestId("qr") as HTMLImageElement).src.split(",")[1] ?? "");
  return src ? new URL(src).searchParams.get("username") : null;
};
const field = () => screen.getAllByRole("textbox")[0] as HTMLInputElement;
const finish = async (codes = qr.compiled.splice(0)) => {
  await act(async () => codes.forEach((code) => code.finish()));
};

describe("PurchaseQrBuilder", () => {
  beforeEach(() => {
    qr.compiled.length = 0;
    const activeUser = { username: "alice" };
    vi.mocked(useActiveAccount).mockReturnValue({ activeUser, username: "alice" } as never);
  });

  it("keeps the account named in the address over the signed-in one", async () => {
    renderWithQueryClient(<PurchaseQrBuilder username="bob" />);
    await finish();
    expect(field().value).toBe("bob");
    expect(shownFor()).toBe("bob");
  });

  it("follows an account that arrives after the first render", async () => {
    const view = renderWithQueryClient(<PurchaseQrBuilder />);
    await finish();
    expect(field().value).toBe("alice");
    view.rerender(<PurchaseQrBuilder username="bob" />);
    await finish();
    expect(field().value).toBe("bob");
    expect(shownFor()).toBe("bob");
  });

  it("follows a switch of accounts, until a name is typed", async () => {
    const as = (username: string) =>
      vi.mocked(useActiveAccount).mockReturnValue({ activeUser: { username }, username } as never);
    const view = renderWithQueryClient(<PurchaseQrBuilder />);
    await finish();
    as("carol");
    view.rerender(<PurchaseQrBuilder />);
    await finish();
    expect(field().value).toBe("carol");
    expect(shownFor()).toBe("carol");
    fireEvent.change(field(), { target: { value: "bob" } });
    as("alice");
    view.rerender(<PurchaseQrBuilder />);
    await finish();
    expect(field().value).toBe("bob");
  });

  it("is for the amount of points that was chosen", async () => {
    renderWithQueryClient(<PurchaseQrBuilder username="bob" queryType={PurchaseTypes.POINTS} />);
    await finish();
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "4999points" } });
    await finish();
    const src = decodeURIComponent((screen.getByTestId("qr") as HTMLImageElement).src.split(",")[1]);
    expect(new URL(src).searchParams.get("product_id")).toBe("4999points");
  });

  it("shows the code of the last name typed, whichever is ready last", async () => {
    renderWithQueryClient(<PurchaseQrBuilder username="bob" />);
    await finish();
    fireEvent.change(field(), { target: { value: "carol" } });
    fireEvent.change(field(), { target: { value: "carol2" } });
    expect(qr.compiled.length).toBeGreaterThan(1);
    await finish(qr.compiled.splice(0).reverse());
    expect(shownFor()).toBe("carol2");
  });

  it("hides the previous name's code until the new one is ready", async () => {
    renderWithQueryClient(<PurchaseQrBuilder username="bob" />);
    await finish();
    fireEvent.change(field(), { target: { value: "carol" } });
    expect(screen.getByTestId("qr").style.display).toBe("none");
    await finish();
    expect(screen.getByTestId("qr").style.display).toBe("block");
    expect(shownFor()).toBe("carol");
  });

  it("shows no code once the field is emptied", async () => {
    renderWithQueryClient(<PurchaseQrBuilder username="bob" />);
    await finish();
    expect(screen.getByTestId("qr").style.display).toBe("block");
    fireEvent.change(field(), { target: { value: "carol" } });
    fireEvent.change(field(), { target: { value: "" } });
    await finish();
    expect(screen.getByTestId("qr").style.display).toBe("none");
    expect(screen.queryByText("purchase-qr.select-user")).not.toBeNull();
  });
});
