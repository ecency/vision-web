import React from "react";
import "@testing-library/jest-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { UIManager } from "@ui/core";
import { Dropdown, DropdownItem, DropdownMenu, DropdownToggle } from "@ui/dropdown";

// jsdom has no layout: the menu is as high as its content unless a style limits it.
const TOGGLE = { top: 60, bottom: 84 };
let contentHeight = 0;

const menuOf = (element: Element) =>
  element.matches(".ecency-dropdown-menu")
    ? (element as HTMLElement)
    : Array.from(element.children).find(
        (child): child is HTMLElement =>
          child instanceof HTMLElement && child.matches(".ecency-dropdown-menu")
      );

function setScreenHeight(height: number) {
  Object.defineProperty(document.documentElement, "clientHeight", {
    configurable: true,
    value: height
  });
}

function open(className?: string) {
  render(
    <UIManager>
      <Dropdown data-testid="root">
        <DropdownToggle>
          <button type="button">settings</button>
        </DropdownToggle>
        <DropdownMenu className={className}>
          <DropdownItem>Votes</DropdownItem>
          <DropdownItem>Scheduled posts</DropdownItem>
        </DropdownMenu>
      </Dropdown>
    </UIManager>
  );
  fireEvent.click(screen.getByText("settings"));
  return screen.getByText("Votes").parentElement as HTMLElement;
}

const settle = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 20)));

describe("the height of a menu", () => {
  beforeEach(() => {
    Object.defineProperty(document.documentElement, "clientWidth", {
      configurable: true,
      value: 375
    });
    setScreenHeight(553);
    vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockReturnValue(200);
    vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockImplementation(function (
      this: HTMLElement
    ) {
      const menu = menuOf(this);
      if (!menu) return 0;
      return Math.min(contentHeight, parseFloat(menu.style.maxHeight || "Infinity"));
    });
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (
      this: Element
    ) {
      const isToggle = this.getAttribute("data-testid") === "root";
      const { top, bottom } = isToggle ? TOGGLE : { top: 0, bottom: 0 };
      return new DOMRect(0, top, isToggle ? 24 : 0, bottom - top);
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    Reflect.deleteProperty(document.documentElement, "clientHeight");
    Reflect.deleteProperty(document.documentElement, "clientWidth");
  });

  it("ends above the edge of a low screen and scrolls to its last items", async () => {
    contentHeight = 626;
    const menu = open();

    await waitFor(() => expect(menu.style.overflowY).toBe("auto"));
    const height = parseFloat(menu.style.maxHeight);
    expect(TOGGLE.bottom + height).toBeLessThan(553);
    expect(height).toBeGreaterThan(440);
  });

  it("is left as it is when it fits", async () => {
    contentHeight = 460;
    const menu = open();
    await settle();

    expect(menu.style.maxHeight).toBe("");
    expect(menu.style.overflowY).toBe("");
  });

  it("follows the height of the screen, at the place where the reader is", async () => {
    contentHeight = 626;
    const menu = open();
    await waitFor(() => expect(menu.style.overflowY).toBe("auto"));
    const height = parseFloat(menu.style.maxHeight);
    menu.scrollTop = 120;

    setScreenHeight(500);
    act(() => void fireEvent(window, new Event("resize")));
    await waitFor(() => expect(parseFloat(menu.style.maxHeight)).toBe(height - 53));
    expect(menu.scrollTop).toBe(120);

    setScreenHeight(900);
    act(() => void fireEvent(window, new Event("resize")));
    await waitFor(() => expect(menu.style.maxHeight).toBe(""));
    expect(menu.style.overflowY).toBe("");
  });
});
