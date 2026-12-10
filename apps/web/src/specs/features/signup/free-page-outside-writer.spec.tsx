import { describe, it, expect, vi, beforeAll, afterAll, afterEach } from "vitest";
import { screen, fireEvent, act } from "@testing-library/react";
import "@testing-library/jest-dom";
import { renderWithQueryClient } from "@/specs/test-utils";

vi.mock("@/utils", async () => ({
  ...(await vi.importActual<typeof import("@/utils")>("@/utils")),
  handleInvalid: vi.fn(),
  handleOnInput: vi.fn()
}));
vi.mock("next/navigation", () => ({
  useSearchParams: vi.fn(() => ({ get: () => null })),
  useRouter: vi.fn(() => ({ push: vi.fn() }))
}));
vi.mock("@/core/global-store", () => ({
  useGlobalStore: (select: (s: { toggleUiProp: () => void }) => unknown) =>
    select({ toggleUiProp: vi.fn() })
}));
vi.mock("@/features/shared/feedback", () => ({ error: vi.fn(), success: vi.fn() }));
vi.mock("@/features/shared/turnstile", async () => {
  const React = await vi.importActual<typeof import("react")>("react");
  return {
    Turnstile: ({ onVerify }: { onVerify: (t: string) => void }) => {
      React.useEffect(() => onVerify("token"), [onVerify]);
      return null;
    }
  };
});
const signUp = vi.fn(async (..._args: unknown[]) => ({ data: {} }));
vi.mock("@ecency/sdk", async () => ({
  ...(await vi.importActual<Record<string, unknown>>("@ecency/sdk")),
  signUp: (...args: unknown[]) => signUp(...args),
  getAccountsQueryOptions: (names: string[]) => ({
    queryKey: ["accounts", ...names],
    queryFn: async () => []
  })
}));
vi.mock("react-use/lib/useDebounce", () => ({ __esModule: true, default: () => undefined }));

import { FreeSignUp } from "@/app/signup/free/_page";

/**
 * An input method or extension that holds the text it typed and, when the page rewrites the
 * field, writes its own text back and fires an input event at once. A field whose state differs
 * from what is in the box fights such a writer without end.
 */
const proto = HTMLInputElement.prototype;
const native = Object.getOwnPropertyDescriptor(proto, "value")!;
const held = new WeakMap<HTMLInputElement, string>();
let writes = 0;

beforeAll(() => {
  Object.defineProperty(proto, "value", {
    configurable: true,
    get(this: HTMLInputElement) {
      return native.get!.call(this);
    },
    set(this: HTMLInputElement, v: string) {
      native.set!.call(this, v);
      const own = held.get(this);
      if (own !== undefined && v !== own && writes++ < 200) {
        native.set!.call(this, own);
        this.dispatchEvent(new Event("input", { bubbles: true }));
      }
    }
  });
});

afterAll(() => {
  Object.defineProperty(proto, "value", native);
});

afterEach(() => {
  writes = 0;
});

describe("FreeSignUp username field with an outside writer", () => {
  it("does not loop when the typed name has capitals", () => {
    renderWithQueryClient(<FreeSignUp />);
    const input = screen.getByPlaceholderText("sign-up.username") as HTMLInputElement;
    held.set(input, "Alice");

    expect(() => fireEvent.change(input, { target: { value: "Alice" } })).not.toThrow();
    expect(writes).toBeLessThan(5);
    held.delete(input);
  });

  it("still sends the name in lower case", async () => {
    renderWithQueryClient(<FreeSignUp />);
    const input = screen.getByPlaceholderText("sign-up.username") as HTMLInputElement;
    fireEvent.change(input, { target: { value: "AliceB" } });
    fireEvent.change(screen.getByPlaceholderText("sign-up.email"), {
      target: { value: "a@example.com" }
    });
    await act(async () => {
      fireEvent.submit(input.closest("form")!);
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(signUp).toHaveBeenCalledWith("aliceb", "a@example.com", "", "token");
  });
});
