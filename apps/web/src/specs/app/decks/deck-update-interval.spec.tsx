import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import { DeckHeaderReloading } from "@/app/decks/_components/header/deck-header-reloading";
import { DeckHeaderUpdateIntervalSettings } from "@/app/decks/_components/header/deck-header-update-interval-settings";

const MINUTE = 60_000;

it("a column is not read again by the timer while it is still being read", () => {
  vi.useFakeTimers();
  onTestFinished(() => void vi.useRealTimers());
  const reload = vi.fn();
  const header = (isReloading: boolean) => (
    <DeckHeaderReloading isReloading={isReloading} onReload={reload} updateDataInterval={MINUTE} />
  );
  const view = render(header(true));
  vi.advanceTimersByTime(MINUTE);
  expect(reload).not.toHaveBeenCalled();

  view.rerender(header(false));
  vi.advanceTimersByTime(MINUTE);
  expect(reload).toHaveBeenCalledTimes(1);
});

describe("DeckHeaderUpdateIntervalSettings", () => {
  const save = vi.fn();
  const form = (updateInterval: number) => (
    <DeckHeaderUpdateIntervalSettings
      updateInterval={updateInterval}
      username="alice"
      title="Posts"
      setDeckUpdateInterval={save}
    />
  );
  const input = () => screen.getByRole("spinbutton") as HTMLInputElement;

  it("saves a custom number of minutes and shows it afterwards", () => {
    const view = render(form(MINUTE));
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "custom" } });
    fireEvent.change(input(), { target: { value: "45" } });
    expect(input().value).toBe("45");

    fireEvent.click(screen.getByRole("button", { name: "g.save" }));
    expect(save).toHaveBeenCalledWith(45 * MINUTE);

    view.rerender(form(45 * MINUTE));
    expect(input().value).toBe("45");
    expect(screen.getByText("decks.update-interval-min")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "g.save" })).toBeNull();
  });

  it("goes back to the list when a listed interval was typed", () => {
    const view = render(form(MINUTE));
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "custom" } });
    fireEvent.change(input(), { target: { value: "5" } });
    fireEvent.click(screen.getByRole("button", { name: "g.save" }));

    view.rerender(form(5 * MINUTE));
    expect((screen.getByRole("combobox") as HTMLSelectElement).value).toBe(String(5 * MINUTE));
  });

  it("refuses more than a day and keeps what was typed", () => {
    save.mockClear();
    render(form(MINUTE));
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "custom" } });
    fireEvent.change(input(), { target: { value: "2000" } });
    fireEvent.click(screen.getByRole("button", { name: "g.save" }));

    expect(save).not.toHaveBeenCalled();
    expect(input().value).toBe("2000");
    expect(screen.getByText("decks.update-interval-value-error")).toBeTruthy();
  });
});
