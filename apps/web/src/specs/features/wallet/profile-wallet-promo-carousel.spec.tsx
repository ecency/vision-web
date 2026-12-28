import { afterEach, describe, it, expect, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import "@testing-library/jest-dom";
import { ProfileWalletPromoCarousel } from "@/app/(dynamicPages)/profile/[username]/wallet/(token)/_components/profile-wallet-promo-carousel";

describe("ProfileWalletPromoCarousel", () => {
  it("renders a single slide bare with no dots/chrome", () => {
    render(
      <ProfileWalletPromoCarousel slides={[<div key="a">Slide A</div>]} />
    );

    expect(screen.getByText("Slide A")).toBeInTheDocument();
    // No dot navigation buttons when only one slide is eligible
    expect(screen.queryAllByRole("button")).toHaveLength(0);
  });

  it("filters out falsy slides before deciding chrome", () => {
    render(
      <ProfileWalletPromoCarousel
        slides={[false, <div key="b">Only B</div>]}
      />
    );

    expect(screen.getByText("Only B")).toBeInTheDocument();
    expect(screen.queryAllByRole("button")).toHaveLength(0);
  });

  it("shows one dot per slide with the first active", () => {
    render(
      <ProfileWalletPromoCarousel
        slides={[
          <div key="a">Slide A</div>,
          <div key="b">Slide B</div>
        ]}
      />
    );

    const dots = screen.getAllByRole("button");
    expect(dots).toHaveLength(2);
    expect(dots[0]).toHaveAttribute("aria-current", "true");
    expect(dots[1]).toHaveAttribute("aria-current", "false");
  });

  // A captured pointer sends the click to the carousel, away from the button under it.
  describe("with a mouse", () => {
    const setPointerCapture = vi.fn();
    afterEach(() => setPointerCapture.mockReset());
    const pointer = (type: string, clientX: number, buttons = 1) => {
      const event = new MouseEvent(type, { bubbles: true, clientX, button: 0, buttons });
      Object.defineProperty(event, "pointerId", { value: 1 });
      fireEvent(screen.getByText("Delegate"), event);
    };
    const show = () => {
      const { container } = render(
        <ProfileWalletPromoCarousel
          slides={[<button key="a">Delegate</button>, <div key="b">Slide B</div>]}
        />
      );
      Object.assign(container.querySelector(".touch-pan-y")!, { setPointerCapture });
    };

    it("leaves a click to the button in the card", () => {
      show();
      pointer("pointerdown", 100);
      pointer("pointermove", 103);
      pointer("pointerup", 103);
      expect(setPointerCapture).not.toHaveBeenCalled();
    });

    it("still follows a drag that leaves the card", () => {
      show();
      pointer("pointerdown", 200);
      pointer("pointermove", 180);
      pointer("pointermove", 100);
      expect(setPointerCapture).toHaveBeenCalledTimes(1);
      pointer("pointerup", 100);
      expect(screen.getAllByRole("button").at(-1)).toHaveAttribute("aria-current", "true");
    });

    it("follows a drag that starts at the edge and is out at once", () => {
      show();
      pointer("pointerdown", 4);
      // React makes its leave event out of this one.
      pointer("pointerout", -2);
      expect(setPointerCapture).toHaveBeenCalledTimes(1);
      pointer("pointermove", -90);
      pointer("pointerup", -90, 0);
      expect(screen.getAllByRole("button").at(-1)).toHaveAttribute("aria-current", "true");
    });

    it("takes no pointer whose button was pressed somewhere else", () => {
      show();
      pointer("pointerout", -2);
      expect(setPointerCapture).not.toHaveBeenCalled();
    });

    it("ends also when the browser does not let it follow", () => {
      setPointerCapture.mockImplementation(() => {
        throw new DOMException("no such pointer", "NotFoundError");
      });
      show();
      pointer("pointerdown", 200);
      pointer("pointermove", 100);
      pointer("pointerout", -2);
      expect(screen.getAllByRole("button").at(-1)).toHaveAttribute("aria-current", "true");
      cleanup();

      show();
      pointer("pointerdown", 4);
      pointer("pointermove", 1);
      pointer("pointerout", -2);
      // Nothing of the button that was let go outside arrives here.
      pointer("pointermove", 60, 0);
      const { style } = screen.getByText("Delegate").closest<HTMLElement>(".items-stretch")!;
      expect(style.transform).toBe("translateX(calc(0% + 0px))");
    });

    it("goes on when Safari sends a leave as the capture begins", () => {
      show();
      const card = screen.getByText("Delegate").closest<HTMLElement>(".touch-pan-y")!;
      Object.assign(card, { hasPointerCapture: () => true });
      pointer("pointerdown", 200);
      pointer("pointermove", 180);
      // Without a related target, and without a button.
      pointer("pointerout", 175, 0);
      pointer("pointermove", 100);
      pointer("pointerup", 100, 0);
      expect(screen.getAllByRole("button").at(-1)).toHaveAttribute("aria-current", "true");
    });

    it("ends with a button that was let go outside", () => {
      show();
      pointer("pointerdown", 4);
      pointer("pointerout", -2, 0);
      expect(setPointerCapture).not.toHaveBeenCalled();
    });
  });

  it("navigates to a slide when its dot is clicked", () => {
    render(
      <ProfileWalletPromoCarousel
        slides={[
          <div key="a">Slide A</div>,
          <div key="b">Slide B</div>
        ]}
      />
    );

    const dots = screen.getAllByRole("button");
    fireEvent.click(dots[1]);

    expect(dots[1]).toHaveAttribute("aria-current", "true");
    expect(dots[0]).toHaveAttribute("aria-current", "false");
  });
});
