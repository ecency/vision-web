import React, { useState } from "react";
import "@testing-library/jest-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { UIManager } from "@ui/core";
import { Dropdown, DropdownItem, DropdownMenu, DropdownToggle } from "@ui/dropdown";
import { Modal, ModalBody, ModalHeader } from "@ui/modal";
import { ModalSidebar } from "@ui/modal/modal-sidebar";

const settle = (ms = 300) => act(() => new Promise<void>((resolve) => setTimeout(resolve, ms)));

/** As a click with the mouse or a press of Enter does it. */
function press(name: string) {
  const button = screen.getByRole("button", { name });
  button.focus();
  fireEvent.click(button);
  return button;
}

function Page({
  children,
  isUnmounted = false
}: {
  children?: React.ReactNode;
  isUnmounted?: boolean;
}) {
  const [show, setShow] = useState(false);
  return (
    <>
      <button onClick={() => setShow(true)}>transfer</button>
      {(show || !isUnmounted) && (
        <Modal show={show} onHide={() => setShow(false)}>
          <ModalHeader closeButton={true}>Send tokens</ModalHeader>
          <ModalBody>
            {children}
            <button onClick={() => setShow(false)}>done</button>
          </ModalBody>
        </Modal>
      )}
    </>
  );
}

describe("a dialog for who uses the keyboard or a screen reader", () => {
  beforeEach(() => {
    document.body.innerHTML =
      '<div id="modal-dialog-container"></div><div id="popper-container"></div>';
  });
  afterEach(() => {
    document.body.innerHTML = "";
    document.body.className = "";
    vi.restoreAllMocks();
  });

  it("is announced with its title and takes the focus without moving the page", async () => {
    const focus = vi.spyOn(HTMLElement.prototype, "focus");
    render(<Page />);
    press("transfer");

    const dialog = await screen.findByRole("dialog", { name: "Send tokens" });
    await waitFor(() => expect(dialog).toHaveFocus());
    expect(focus).toHaveBeenLastCalledWith({ preventScroll: true });
  });

  it.each([false, true])(
    "gives the focus back when it closes (taken out: %s)",
    async (isUnmounted) => {
      render(<Page isUnmounted={isUnmounted} />);
      const opener = press("transfer");
      await waitFor(() => expect(screen.getByRole("dialog")).toHaveFocus());

      press("done");
      await waitFor(() => expect(opener).toHaveFocus());
      await settle();
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
      expect(opener).toHaveFocus();
    }
  );

  it("leaves the focus to the field that asks for it", async () => {
    render(
      <Page>
        <input aria-label="amount" autoFocus={true} />
      </Page>
    );
    const opener = press("transfer");
    expect(await screen.findByLabelText("amount")).toHaveFocus();
    await settle(50);
    expect(screen.getByLabelText("amount")).toHaveFocus();

    press("done");
    await waitFor(() => expect(opener).toHaveFocus());
  });

  it("does nothing while it is not shown", async () => {
    render(
      <>
        <input aria-label="search" />
        <Modal show={false} onHide={() => {}}>
          <p>hidden</p>
        </Modal>
      </>
    );
    screen.getByLabelText("search").focus();
    await settle();
    expect(screen.getByLabelText("search")).toHaveFocus();
  });

  it("does not take the focus from an editor that text was put into", async () => {
    function Editor() {
      const [show, setShow] = useState(false);
      return (
        <>
          <textarea aria-label="editor" />
          <button onClick={() => setShow(true)}>link</button>
          <Modal show={show} onHide={() => setShow(false)}>
            <button
              onClick={() => {
                screen.getByLabelText("editor").focus();
                setShow(false);
              }}
            >
              insert
            </button>
          </Modal>
        </>
      );
    }
    render(<Editor />);
    press("link");
    fireEvent.click(await screen.findByRole("button", { name: "insert" }));
    await settle();
    expect(screen.getByLabelText("editor")).toHaveFocus();
  });

  it("closes quietly when what opened it is gone", async () => {
    const view = (isOpen: boolean) => (
      <>
        {!isOpen && <button>open</button>}
        <Modal show={isOpen} onHide={() => {}}>
          <p>dialog</p>
        </Modal>
      </>
    );
    const { rerender } = render(view(false));
    screen.getByText("open").focus();
    rerender(view(true));
    await waitFor(() => expect(screen.getByRole("dialog")).toHaveFocus());
    rerender(view(false));
    await settle();
    expect(document.body).toHaveFocus();
  });

  describe("opened from another dialog", () => {
    function Two({ isBusy = false }: { isBusy?: boolean }) {
      const [showKey, setShowKey] = useState(false);
      return (
        <>
          <Modal show={true} onHide={() => {}} aria-label="transfer">
            <button disabled={isBusy} onClick={() => setShowKey(true)}>
              sign
            </button>
          </Modal>
          <Modal show={showKey} onHide={() => setShowKey(false)} aria-label="key">
            <button onClick={() => setShowKey(false)}>cancel</button>
          </Modal>
        </>
      );
    }

    it("has the focus until it closes, then the first one has it again", async () => {
      const { rerender } = render(<Two />);
      await waitFor(() => expect(screen.getByRole("dialog", { name: "transfer" })).toHaveFocus());
      const opener = press("sign");
      await waitFor(() => expect(screen.getByRole("dialog", { name: "key" })).toHaveFocus());

      rerender(<Two />);
      await settle(50);
      expect(screen.getByRole("dialog", { name: "key" })).toHaveFocus();

      press("cancel");
      await waitFor(() => expect(opener).toHaveFocus());
    });

    it("gives it to the first one itself when its button is busy", async () => {
      const { rerender } = render(<Two />);
      await waitFor(() => expect(screen.getByRole("dialog", { name: "transfer" })).toHaveFocus());
      press("sign");
      await waitFor(() => expect(screen.getByRole("dialog", { name: "key" })).toHaveFocus());
      rerender(<Two isBusy={true} />);

      press("cancel");
      await waitFor(() => expect(screen.getByRole("dialog", { name: "transfer" })).toHaveFocus());
    });
  });

  it("does not let Shift+Tab out to the page behind it", async () => {
    render(<Page />);
    press("transfer");
    const dialog = await screen.findByRole("dialog");
    await waitFor(() => expect(dialog).toHaveFocus());

    // What the browser does: the focus goes to what is in front of the dialog.
    const before = dialog.previousElementSibling as HTMLElement;
    expect(before.tabIndex).toBe(0);
    act(() => before.focus());
    expect(dialog).toHaveFocus();
  });

  it("leaves the focus in a menu that is attached outside of it", async () => {
    render(
      <UIManager>
        <ModalSidebar show={true} setShow={() => {}} placement="right" label="menu">
          <Dropdown>
            <DropdownToggle>
              <button type="button">language</button>
            </DropdownToggle>
            <DropdownMenu>
              <DropdownItem onClick={() => {}}>English</DropdownItem>
            </DropdownMenu>
          </Dropdown>
        </ModalSidebar>
      </UIManager>
    );
    await waitFor(() => expect(screen.getByRole("dialog", { name: "menu" })).toHaveFocus());
    fireEvent.click(screen.getByText("language"), { detail: 0 });
    await settle(50);
    expect(screen.getByText("English")).toHaveFocus();
  });

  it.each([
    ["the first", ["behind", "in front"]],
    ["the last", ["in front", "behind"]]
  ])("closes only the one in front with Escape when that is %s in the page", async (_, names) => {
    const hide = vi.fn();
    const dialogs = (open: string[]) =>
      names.map((name) => (
        <Modal key={name} show={open.includes(name)} onHide={() => hide(name)} aria-label={name}>
          {name}
        </Modal>
      ));
    const { rerender } = render(<>{dialogs(["behind"])}</>);
    rerender(<>{dialogs(["behind", "in front"])}</>);
    const escape = async () => {
      fireEvent.keyDown(document.body, { key: "Escape" });
      fireEvent.keyUp(document.body, { key: "Escape" });
      await settle();
    };

    await escape();
    expect(hide.mock.calls).toEqual([["in front"]]);
    expect(screen.queryByText("in front")).not.toBeInTheDocument();
    expect(screen.getByText("behind")).toBeInTheDocument();

    await escape();
    expect(hide.mock.calls).toEqual([["in front"], ["behind"]]);
  });
});
