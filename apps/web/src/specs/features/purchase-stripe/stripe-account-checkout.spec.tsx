import "@testing-library/jest-dom";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

type Confirm = { paymentIntent?: { id: string; status: string }; error?: { message: string } };
const h = vi.hoisted(() => ({
  submit: vi.fn(async (): Promise<{ error?: { message?: string } }> => ({})),
  confirm: vi.fn(async (): Promise<Confirm> => ({ paymentIntent: { id: "pi_1", status: "succeeded" } })),
  mint: vi.fn(async () => ({ client_secret: "pi_1_secret_x" })),
  status: vi.fn(async () => ({ status: "success" })),
  mounts: { count: 0 }
}));

vi.mock("@stripe/react-stripe-js", async () => {
  const React = await import("react");
  return {
    Elements: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
    useStripe: () => ({ confirmPayment: h.confirm }),
    useElements: () => ({ submit: h.submit }),
    PaymentElement: ({ onReady }: { onReady?: () => void }) => {
      React.useEffect(() => {
        h.mounts.count += 1;
        onReady?.();
        // eslint-disable-next-line react-hooks/exhaustive-deps
      }, []);
      return <div data-testid="payment-element" />;
    }
  };
});
vi.mock("@/features/shared/purchase-stripe/stripe-config", async () => ({
  ...(await vi.importActual<Record<string, unknown>>("@/features/shared/purchase-stripe/stripe-tiers")),
  getStripePromise: () => Promise.resolve({})
}));
vi.mock("@/features/shared/purchase-stripe/use-stripe-account-purchase", () => ({
  STRIPE_ACCOUNT_SKU: "999accounts",
  STRIPE_ACCOUNT_USD: 9.99,
  useCreateAccountIntent: () => ({ mutateAsync: h.mint }),
  fetchStripeAccountStatus: h.status
}));

import { StripeAccountCheckout } from "@/features/shared/purchase-stripe/stripe-account-checkout";

const onBack = vi.fn();
const open = async () => {
  render(<StripeAccountCheckout meta={{ username: "newbie", email: "a@b.c" }} captchaToken="t" onBack={onBack} />);
  const pay = await screen.findByRole("button", { name: "sign-up.account-pay" });
  await waitFor(() => expect(pay).toBeEnabled());
  return pay;
};

describe("StripeAccountCheckout", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    h.mounts.count = 0;
  });

  it.each([
    ["a declined card", () => h.confirm.mockResolvedValueOnce({ error: { message: "Card declined" } }), "Card declined"],
    ["an invalid field", () => h.submit.mockResolvedValueOnce({ error: { message: "Card incomplete" } }), "Card incomplete"]
  ])("lets %s be corrected in place", async (_, fail, message) => {
    fail();
    const pay = await open();
    fireEvent.click(pay);
    expect(await screen.findByText(message)).toBeInTheDocument();
    expect(screen.getByTestId("payment-element")).toBeInTheDocument();

    await waitFor(() => expect(pay).toBeEnabled());
    fireEvent.click(pay);
    expect(await screen.findByText("sign-up.account-requested")).toBeInTheDocument();
    expect(screen.queryByText(message)).toBeNull();
    // The same form and the same intent all the way.
    expect(h.mounts.count).toBe(1);
    expect(h.mint).toHaveBeenCalledTimes(1);
  });

  it("still offers the way back to the signup form after a decline", async () => {
    h.confirm.mockResolvedValueOnce({ error: { message: "Card declined" } });
    fireEvent.click(await open());
    fireEvent.click(await screen.findByRole("button", { name: "g.back" }));
    expect(onBack).toHaveBeenCalledTimes(1);
  });

  it("keeps the final error for an intent that was not created", async () => {
    h.mint.mockRejectedValueOnce({ response: { status: 409 } });
    render(<StripeAccountCheckout meta={{ username: "newbie", email: "a@b.c" }} captchaToken="t" onBack={onBack} />);
    expect(await screen.findByText("sign-up.username-exists")).toBeInTheDocument();
    expect(screen.queryByTestId("payment-element")).toBeNull();
  });
});
