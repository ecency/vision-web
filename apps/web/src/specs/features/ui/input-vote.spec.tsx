import React, { useState } from "react";
import "@testing-library/jest-dom";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { InputVote } from "@/features/ui/input/input-vote";
import { Modal } from "@/features/ui";

function Vote() {
  const [value, setValue] = useState(50);
  return (
    <>
      <InputVote value={value} setValue={setValue} />
      <output data-testid="value">{value}</output>
    </>
  );
}
const value = () => Number(screen.getByTestId("value").textContent);
const slider = () => screen.getByRole("slider");
const arrowUp = () => slider().querySelectorAll('[role="button"]')[0];
const isPageLocked = () => document.body.classList.contains("overflow-hidden");
const touch = (clientX: number) => ({ touches: [{ clientX }] });

describe("vote slider", () => {
  afterEach(() => {
    vi.useRealTimers();
    document.body.className = "";
  });

  it("follows the mouse only as long as the button is down", () => {
    render(<Vote />);
    fireEvent.mouseDown(slider(), { clientX: 100, buttons: 1 });
    fireEvent.mouseMove(slider(), { clientX: 120, buttons: 1 });
    expect(value()).toBe(70);
    // Let go past its end, then across it on the way to the vote button.
    fireEvent.mouseUp(document.body);
    fireEvent.mouseMove(slider(), { clientX: 60, buttons: 0 });
    fireEvent.mouseMove(slider(), { clientX: 50, buttons: 1 });
    expect(value()).toBe(70);
  });

  it("goes on following after the pointer was outside with the button down", () => {
    render(<Vote />);
    fireEvent.mouseDown(slider(), { clientX: 100, buttons: 1 });
    fireEvent.mouseLeave(slider(), { buttons: 1 });
    fireEvent.mouseMove(slider(), { clientX: 90, buttons: 1 });
    expect(value()).toBe(40);
  });

  it.each([
    ["is left", () => fireEvent.mouseLeave(arrowUp())],
    ["is let go", () => fireEvent.mouseUp(arrowUp())]
  ])("counts while an arrow is held and stops when it %s", (_, end) => {
    vi.useFakeTimers();
    render(<Vote />);
    const wait = () => {
      for (let i = 0; i < 10; i++) act(() => void vi.advanceTimersByTime(300));
    };
    fireEvent.mouseDown(arrowUp(), { button: 0 });
    wait();
    expect(value()).toBeCloseTo(51);
    end();
    wait();
    expect(value()).toBeCloseTo(51);
  });

  it("does not count for the right button", () => {
    vi.useFakeTimers();
    render(<Vote />);
    fireEvent.mouseDown(arrowUp(), { button: 2 });
    act(() => void vi.advanceTimersByTime(900));
    expect(value()).toBe(50);
  });

  it.each([
    ["ends", (_: () => void) => fireEvent.touchEnd(slider())],
    ["is cancelled by the system", (_: () => void) => fireEvent.touchCancel(slider())],
    ["loses its slider", (unmount: () => void) => unmount()]
  ])("lets the page scroll again when a touch %s", (_, end) => {
    const { unmount } = render(<Vote />);
    fireEvent.touchStart(slider(), touch(1));
    expect(isPageLocked()).toBe(true);
    end(unmount);
    expect(isPageLocked()).toBe(false);
  });

  it("leaves the page under a dialog as it is", () => {
    render(
      <Modal show={true} onHide={() => {}}>
        <Vote />
      </Modal>
    );
    expect(isPageLocked()).toBe(true);
    fireEvent.touchStart(slider(), touch(1));
    fireEvent.touchEnd(slider());
    expect(isPageLocked()).toBe(true);
  });
});
