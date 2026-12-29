import "@testing-library/jest-dom";
import React from "react";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const error = vi.hoisted(() => vi.fn());
vi.mock("@/features/shared/feedback/feedback-events", () => ({ error }));
vi.mock("@ui/input", () => ({
  KeyInput: ({ onSign, accepts }: { onSign: (key: unknown) => void; accepts?: (key: unknown) => boolean }) =>
    ["wrong", "right"].map((key) => (
      <button key={key} title={String(accepts?.(key))} onClick={() => onSign({ toString: () => key })}>
        {key}
      </button>
    ))
}));
vi.mock("@ui/modal", () => {
  const Part = ({ children }: { children: React.ReactNode }) => <div>{children}</div>;
  return { Modal: Part, ModalBody: Part, ModalHeader: Part, ModalTitle: Part };
});

import { MemoKeyDialog } from "@/features/shared/memo-key/memo-key-dialog";
import { requestMemoKey } from "@/features/shared/memo-key/memo-key-events";

describe("the dialog for the memo key", () => {
  beforeEach(() => error.mockClear());

  it.each([
    ["encrypt", "transfer.memo-key-wrong"],
    ["decrypt", "transfer.memo-decrypt-error"]
  ] as const)("stays open after a wrong key to %s", async (purpose, message) => {
    render(<MemoKeyDialog />);
    let answer!: Promise<string | false>;
    act(() => void (answer = requestMemoKey(purpose, (key) => String(key) === "right")));
    // The field needs it to tell the two keys apart that a text can give.
    expect(screen.getByTitle("true")).toHaveTextContent("right");
    fireEvent.click(screen.getByText("wrong"));
    expect(error).toHaveBeenCalledWith(message);
    fireEvent.click(screen.getByText("right"));
    expect(await answer).toBe("right");
    expect(screen.queryByText("right")).toBeNull();
  });
});
