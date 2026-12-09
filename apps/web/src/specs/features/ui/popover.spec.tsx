import React, { useState } from "react";
import "@testing-library/jest-dom";
import { describe, expect, it, vi } from "vitest";
import { act, render, screen, fireEvent, waitFor } from "@testing-library/react";
import { Popover } from "@ui/popover";

// Exercises the REAL Popover (floating-ui + portal + CSS animations), unlike
// popover-confirm.spec which mocks it.
describe("Popover defaultShow (uncontrolled)", () => {
  it("stays open after mount when defaultShow is set — the props.show sync effect must NOT reset an uncontrolled popover to closed", async () => {
    render(
      <Popover behavior="hover" defaultShow={true} directContent={<span>label</span>}>
        <div>PREVIEW_CONTENT</div>
      </Popover>
    );
    // findBy* waits a tick so the mount effect runs; with the bug it would call
    // setShow(false) and the content would disappear.
    expect(await screen.findByText("PREVIEW_CONTENT")).toBeInTheDocument();
  });

  it("starts closed when uncontrolled and no defaultShow is given", () => {
    render(
      <Popover behavior="hover" directContent={<span>label</span>}>
        <div>HIDDEN_CONTENT</div>
      </Popover>
    );
    expect(screen.queryByText("HIDDEN_CONTENT")).toBeNull();
  });

  it("opens an uncontrolled mobile-sheet popover on tap/click (so the sheet can be reopened after dismissal)", async () => {
    const originalWidth = window.innerWidth;
    // Narrow viewport => isSheet is true when useMobileSheet is set.
    Object.defineProperty(window, "innerWidth", { value: 500, configurable: true });
    try {
      render(
        <Popover behavior="hover" useMobileSheet={true} directContent={<span>label</span>}>
          <div>SHEET_CONTENT</div>
        </Popover>
      );
      expect(screen.queryByText("SHEET_CONTENT")).toBeNull();
      fireEvent.click(screen.getByText("label"));
      expect(await screen.findByText("SHEET_CONTENT")).toBeInTheDocument();
    } finally {
      Object.defineProperty(window, "innerWidth", { value: originalWidth, configurable: true });
    }
  });
});

describe("Popover controlled by a parent (show + setShow)", () => {
  function wrapperOf(label: string) {
    return screen.getByText(label).closest('[role="presentation"]') as HTMLElement;
  }

  it("settles when the parent opens while the popover's own handler closes in the same update", async () => {
    const errors: string[] = [];
    const spy = vi.spyOn(console, "error").mockImplementation((...args) => {
      errors.push(args.map(String).join(" "));
    });
    let accept = false;
    let setParent: (v: boolean) => void = () => {};
    function Parent() {
      const [show, setShow] = useState(false);
      setParent = setShow;
      return (
        <Popover
          behavior="hover"
          show={show}
          setShow={(v) => {
            if (accept) setShow(v);
          }}
          directContent={<span>payout</span>}
        >
          <div>BREAKDOWN</div>
        </Popover>
      );
    }
    try {
      render(<Parent />);
      // The parent refuses this one, so the popover's inner copy (if any) and
      // the parent now disagree.
      fireEvent.mouseEnter(wrapperOf("payout"));
      let thrown: unknown;
      try {
        act(() => {
          accept = true;
          setParent(true);
          fireEvent.mouseLeave(wrapperOf("payout"));
        });
      } catch (e) {
        thrown = e;
      }
      expect(String(thrown ?? "")).not.toMatch(/Maximum update depth/);
      expect(errors.join("\n")).not.toMatch(/Maximum update depth/);
      // Last word was the mouse leaving: closed.
      expect(screen.queryByText("BREAKDOWN")).toBeNull();
    } finally {
      spy.mockRestore();
    }
  });

  it("hover enter and leave go through setShow and the content follows the show prop", async () => {
    const calls: boolean[] = [];
    function Parent() {
      const [show, setShow] = useState(false);
      return (
        <Popover
          behavior="hover"
          show={show}
          setShow={(v) => {
            calls.push(v);
            setShow(v);
          }}
          directContent={<span>anchor</span>}
        >
          <div>HOVER_CONTENT</div>
        </Popover>
      );
    }
    render(<Parent />);
    fireEvent.mouseEnter(wrapperOf("anchor"));
    expect(await screen.findByText("HOVER_CONTENT")).toBeInTheDocument();
    fireEvent.mouseLeave(wrapperOf("anchor"));
    await waitFor(() => expect(screen.queryByText("HOVER_CONTENT")).toBeNull());
    expect(calls).toEqual([true, false]);
  });

  it("stays as the parent says when the parent refuses a change", async () => {
    const setShow = vi.fn();
    render(
      <Popover behavior="hover" show={false} setShow={setShow} directContent={<span>anchor</span>}>
        <div>REFUSED_CONTENT</div>
      </Popover>
    );
    fireEvent.mouseEnter(wrapperOf("anchor"));
    expect(setShow).toHaveBeenCalledWith(true);
    await act(async () => {});
    expect(screen.queryByText("REFUSED_CONTENT")).toBeNull();
  });

  it("a click outside an open click popover calls setShow(false)", async () => {
    const setShow = vi.fn();
    render(
      <div>
        <span>outside</span>
        <Popover behavior="click" show={true} setShow={setShow} directContent={<span>anchor</span>}>
          <div>CLICK_CONTENT</div>
        </Popover>
      </div>
    );
    expect(await screen.findByText("CLICK_CONTENT")).toBeInTheDocument();
    fireEvent.mouseDown(screen.getByText("outside"));
    expect(setShow).toHaveBeenCalledWith(false);
  });

  it("opens from a show prop without setShow (uncontrolled, show seeds and syncs)", async () => {
    const { rerender } = render(
      <Popover behavior="click" show={false} directContent={<span>anchor</span>}>
        <div>SHOW_ONLY_CONTENT</div>
      </Popover>
    );
    expect(screen.queryByText("SHOW_ONLY_CONTENT")).toBeNull();
    rerender(
      <Popover behavior="click" show={true} directContent={<span>anchor</span>}>
        <div>SHOW_ONLY_CONTENT</div>
      </Popover>
    );
    expect(await screen.findByText("SHOW_ONLY_CONTENT")).toBeInTheDocument();
  });
});

describe("Popover click-away and its own trigger", () => {
  it("pressing the trigger of an open click popover closes it (the trigger's toggle is not undone by click-away)", async () => {
    function Parent() {
      const [show, setShow] = useState(true);
      return (
        <Popover
          behavior="click"
          show={show}
          setShow={setShow}
          directContent={<button onClick={() => setShow((s) => !s)}>toggle</button>}
        >
          <div>TOGGLE_CONTENT</div>
        </Popover>
      );
    }
    render(<Parent />);
    expect(await screen.findByText("TOGGLE_CONTENT")).toBeInTheDocument();
    fireEvent.mouseDown(screen.getByText("toggle"));
    fireEvent.click(screen.getByText("toggle"));
    await waitFor(() => expect(screen.queryByText("TOGGLE_CONTENT")).toBeNull());
  });
});
