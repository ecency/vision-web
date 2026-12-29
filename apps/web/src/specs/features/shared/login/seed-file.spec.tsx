import React from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ secrets: [] as string[], error: vi.fn() }));
vi.mock("@/features/shared/login/hooks", () => ({
  useLoginByKey: (_name: string, secret: string) => {
    h.secrets.push(secret);
    return { mutateAsync: vi.fn(), isPending: false };
  }
}));
vi.mock("@/features/shared/feedback", () => ({ error: h.error }));
vi.mock("react-google-recaptcha", () => ({ default: () => null }));

import { LoginUserByKey } from "@/features/shared/login/login-user-by-key";

const WORDS = "one two three four five six seven eight nine ten eleven twelve";

describe("a login with a seed file", () => {
  const input = () => document.querySelector<HTMLInputElement>("input[type=file]")!;
  /** The name of the chosen file as the browser holds it: the same one again is no change. */
  let value = "";
  const choose = (text: string) => {
    value = "C:\\fakepath\\seed.txt";
    const file = { name: "seed.txt", text: async () => text };
    Object.defineProperty(input(), "files", {
      configurable: true,
      value: { item: () => file, length: 1 }
    });
    fireEvent.change(input());
  };

  beforeEach(() => {
    h.secrets.length = 0;
    h.error.mockClear();
    render(<LoginUserByKey username="alice" />);
    fireEvent.click(screen.getByText("login.use-seed"));
    Object.defineProperty(input(), "value", {
      configurable: true,
      get: () => value,
      set: (next: string) => (value = next)
    });
  });

  it.each([
    ["the words alone", WORDS],
    ["a line break at the end", `${WORDS}\n`],
    ["Windows line ends", `${WORDS}\r\n`],
    ["a word on each line", WORDS.split(" ").join("\n")],
    ["a mark at the start", `\uFEFF${WORDS}`],
    ["a file of the signup", `Seed: ${WORDS}\nUsername: alice\n`],
    ["such a file with Windows line ends", `Seed: ${WORDS}\r\nUsername: alice\r\n`]
  ])("reads %s", async (_, text) => {
    choose(text);
    await screen.findByText("seed.txt");
    expect(h.secrets.at(-1)).toBe(WORDS);
    expect(h.error).not.toHaveBeenCalled();
  });

  it("takes the same file again after it was wrong or removed", async () => {
    choose("one two");
    await waitFor(() => expect(h.error).toHaveBeenCalledWith("login.invalid-seed-file"));
    await waitFor(() => expect(value).toBe(""));
    choose(WORDS);
    await screen.findByText("seed.txt");
    await waitFor(() => expect(value).toBe(""));
  });
});
