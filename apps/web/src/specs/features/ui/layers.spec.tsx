import React from "react";
import "@testing-library/jest-dom";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Modal, Popover } from "@/features/ui";
import { StyledTooltip } from "@/features/ui/tooltip";
import { PopoverSheet } from "@/features/ui/popover/popover-sheet";

/** The z-index of the layer an element stands in, from the class that sets it. */
function layerOf(element: Element | null): number {
  for (let e = element; e; e = e.parentElement) {
    const z = /(?:^|\s)z-\[(\d+)\]/.exec(e.className)?.[1];
    if (z) return Number(z);
  }
  return 0;
}

describe("what a dialog opens", () => {
  beforeEach(() => {
    document.body.innerHTML =
      '<div id="modal-dialog-overlay"></div><div id="modal-dialog-container"></div><div id="popper-container"></div>';
  });
  afterEach(() => {
    document.body.innerHTML = "";
    document.body.className = "";
  });

  it("shows a hint in front of the dialog", async () => {
    render(
      <Modal show={true} onHide={() => {}}>
        <StyledTooltip content="the hint">
          <input aria-label="field" />
        </StyledTooltip>
      </Modal>
    );
    const field = screen.getByLabelText("field");
    fireEvent.mouseEnter(field.parentElement!);
    expect(layerOf(await screen.findByText("the hint"))).toBeGreaterThan(layerOf(field));
  });

  it("shows a sheet and its shade in front of the dialog, and keeps the page locked", () => {
    const view = (isOpen: boolean) => (
      <>
        <Modal show={true} onHide={() => {}}>
          <p>dialog</p>
        </Modal>
        <PopoverSheet show={isOpen} setShow={() => {}}>
          <p>sheet</p>
        </PopoverSheet>
      </>
    );
    const { rerender, container } = render(view(false));
    rerender(view(true));
    const dialog = layerOf(screen.getByText("dialog"));
    const sheet = layerOf(screen.getByText("sheet"));
    const shade = layerOf(container.querySelector(".bg-black"));
    expect(shade).toBeGreaterThan(dialog);
    expect(sheet).toBeGreaterThanOrEqual(shade);

    rerender(view(false));
    expect(document.body).toHaveClass("overflow-hidden");
  });

  it("comes in front of the hint or the sheet it was opened from", async () => {
    const view = (isDialogOpen: boolean) => (
      <>
        <StyledTooltip content="the hint">
          <button>open</button>
        </StyledTooltip>
        <PopoverSheet show={true} setShow={() => {}}>
          <p>sheet</p>
        </PopoverSheet>
        <Modal show={isDialogOpen} onHide={() => {}}>
          <p>dialog</p>
        </Modal>
      </>
    );
    const { rerender } = render(view(false));
    fireEvent.mouseEnter(screen.getByText("open").parentElement!);
    rerender(view(true));
    const dialog = layerOf(screen.getByText("dialog"));
    expect(dialog).toBeGreaterThan(layerOf(screen.getByText("the hint")));
    expect(dialog).toBeGreaterThan(layerOf(screen.getByText("sheet")));
  });

  it("comes in front of a sheet that is itself in front of a dialog, until it closes", async () => {
    const view = (isSheetOpen: boolean, isNextOpen: boolean) => (
      <>
        <Modal show={true} onHide={() => {}}>
          <p>dialog</p>
        </Modal>
        <PopoverSheet show={isSheetOpen} setShow={() => {}}>
          <p>sheet</p>
        </PopoverSheet>
        {isNextOpen && (
          <Modal show={true} onHide={() => {}}>
            <p>next</p>
          </Modal>
        )}
      </>
    );
    const layer = (text: string) => layerOf(screen.getByText(text));
    const { rerender, container } = render(view(false, false));
    rerender(view(true, false));
    expect(layer("sheet")).toBeGreaterThan(layer("dialog"));
    await act(async () => rerender(view(true, true)));
    expect(layer("next")).toBeGreaterThan(layer("sheet"));
    expect(layer("next")).toBeGreaterThan(layerOf(container.querySelector(".bg-black")));
    await act(async () => rerender(view(true, false)));
    expect(layer("sheet")).toBeGreaterThan(layer("dialog"));
  });

  it("closes the sheet of a phone with a tap beside it", () => {
    vi.useFakeTimers();
    const width = window.innerWidth;
    window.innerWidth = 390;
    render(
      <Popover behavior="hover" useMobileSheet={true} defaultShow={true}>
        <p>sheet</p>
      </Popover>
    );
    fireEvent.click(document.querySelector("#popper-container .bg-black")!);
    act(() => void vi.advanceTimersByTime(1000));
    expect(screen.queryByText("sheet")).toBeNull();
    window.innerWidth = width;
    vi.useRealTimers();
  });

  it("locks the page without stopping the scrolling of its own list", () => {
    const { unmount } = render(
      <PopoverSheet show={true} setShow={() => {}}>
        <p>sheet</p>
      </PopoverSheet>
    );
    expect(document.body).toHaveClass("overflow-hidden");
    // What useLockBodyScroll of react-use did on an iPhone.
    expect(document.body.style.overflow).toBe("");
    unmount();
    expect(document.body).not.toHaveClass("overflow-hidden");
  });
});
