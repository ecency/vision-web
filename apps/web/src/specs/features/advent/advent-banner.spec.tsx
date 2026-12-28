import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import "@testing-library/jest-dom/vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { AdventBanner, markAnsweredToday } from "@/features/advent/advent-banner";

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  localStorage.clear();
});
afterEach(() => vi.useRealTimers());

describe("Advent feed banner", () => {
  it("does not show before 25 November or from 27 December", () => {
    vi.setSystemTime(Date.UTC(2026, 10, 24, 23));
    const { container, unmount } = render(<AdventBanner />);
    expect(container).toBeEmptyDOMElement();
    unmount();
    vi.setSystemTime(Date.UTC(2026, 11, 27));
    expect(render(<AdventBanner />).container).toBeEmptyDOMElement();
  });

  it("hides at 27 December 00:00 UTC in a feed that stays open", () => {
    vi.useFakeTimers();
    vi.setSystemTime(Date.UTC(2026, 11, 26, 23, 59, 50));
    const { container } = render(<AdventBanner />);
    expect(screen.getByRole("link")).toHaveAttribute("href", "/advent");
    act(() => vi.advanceTimersByTime(11_000));
    expect(container).toBeEmptyDOMElement();
  });

  it("is gone within a minute on a device that slept past the end", () => {
    vi.useFakeTimers();
    vi.setSystemTime(Date.UTC(2026, 11, 26, 20));
    const { container } = render(<AdventBanner />);
    expect(screen.getByRole("link")).toHaveAttribute("href", "/advent");
    // the clock moves on, the timers did not run
    vi.setSystemTime(Date.UTC(2026, 11, 27, 8));
    act(() => vi.advanceTimersByTime(60_000));
    expect(container).toBeEmptyDOMElement();
  });

  it("invites to the teaser and to today's door", () => {
    vi.setSystemTime(Date.UTC(2026, 10, 25, 8));
    const { unmount } = render(<AdventBanner />);
    expect(screen.getByRole("link")).toHaveAttribute("href", "/advent");
    unmount();
    vi.setSystemTime(Date.UTC(2026, 11, 6, 8));
    render(<AdventBanner />);
    expect(screen.getByRole("link")).toHaveAttribute("href", "/advent");
  });

  it("stays closed for the rest of the day once dismissed, and comes back the next day", () => {
    vi.setSystemTime(Date.UTC(2026, 11, 6, 8));
    const first = render(<AdventBanner />);
    fireEvent.click(screen.getByRole("button", { name: "g.close" }));
    expect(first.container).toBeEmptyDOMElement();
    first.unmount();
    vi.setSystemTime(Date.UTC(2026, 11, 6, 23));
    expect(render(<AdventBanner />).container).toBeEmptyDOMElement();
    vi.setSystemTime(Date.UTC(2026, 11, 7, 0, 1));
    const next = render(<AdventBanner />);
    expect(next.container).not.toBeEmptyDOMElement();
  });

  it("hides once today's door is answered", () => {
    vi.setSystemTime(Date.UTC(2026, 11, 6, 8));
    const r = render(<AdventBanner />);
    act(() => markAnsweredToday());
    r.unmount();
    expect(render(<AdventBanner />).container).toBeEmptyDOMElement();
  });

  it("invites to the results on 25 and 26 December", () => {
    for (const day of [25, 26]) {
      vi.setSystemTime(Date.UTC(2026, 11, day, 9));
      const { unmount } = render(<AdventBanner />);
      expect(screen.getByText("advent.banner-results-cta")).toBeInTheDocument();
      unmount();
    }
  });
});
