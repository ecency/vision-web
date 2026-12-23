import { fireEvent, render, screen } from "@testing-library/react";
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanupModalContainers, setupModalContainers } from "@/specs/test-utils";
import { PollsCreation, PollSnapshot } from "@/features/polls/components/polls-creation";
import { PollsManager } from "@/features/polls/hooks/polls-manager";

const zone = process.env.TZ;
const poll = (over: Partial<PollSnapshot> = {}): PollSnapshot => ({
  title: "Tea or coffee",
  choices: ["tea", "coffee", "both"],
  voteChange: true,
  hideVotes: false,
  maxChoicesVoted: 2,
  filters: { accountAge: 30 },
  endTime: new Date(2026, 11, 28, 18, 30),
  interpretation: "number_of_votes",
  ...over
});

const onAdd = vi.fn();
const open = (existingPoll?: PollSnapshot) =>
  render(
    <PollsManager storageKey="poll">
      <PollsCreation
        show={true}
        setShow={vi.fn()}
        onAdd={onAdd}
        existingPoll={existingPoll}
        onDeletePoll={vi.fn()}
      />
    </PollsManager>
  );
const date = () => document.querySelector<HTMLInputElement>('input[type="date"]')!;
const time = () => screen.getByPlaceholderText("00:00") as HTMLInputElement;
const most = () => screen.getByPlaceholderText("1") as HTMLInputElement;
const title = () => screen.getAllByPlaceholderText("polls.title-placeholder")[0] as HTMLInputElement;
const set = (input: HTMLInputElement, value: string) => fireEvent.change(input, { target: { value } });
const button = (name: string) => screen.getByRole("button", { name }) as HTMLButtonElement;
const fill = () => {
  set(title(), "Tea or coffee");
  screen.getAllByPlaceholderText("polls.choice-placeholder").forEach((input, i) =>
    set(input as HTMLInputElement, `choice ${i}`)
  );
};
const attach = (name = "polls.attach"): PollSnapshot => {
  fireEvent.click(button(name));
  return onAdd.mock.calls[0][0];
};

describe("the poll form", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-22T15:00:00Z") });
    window.localStorage.clear();
    setupModalContainers();
    onAdd.mockClear();
  });
  afterEach(() => {
    process.env.TZ = zone;
    vi.useRealTimers();
    cleanupModalContainers();
  });

  it.each(["America/Los_Angeles", "UTC", "Pacific/Auckland"])("keeps the date that was picked: %s", (tz) => {
    process.env.TZ = tz;
    open();
    set(date(), "2026-12-30");
    expect(date().value).toBe("2026-12-30");
    fill();
    const { endTime } = attach();
    expect([endTime.getDate(), endTime.getHours(), endTime.getMinutes()]).toEqual([30, 23, 59]);
  });

  it("can end later today, but not at a time that is over", () => {
    open();
    fill();
    set(date(), "2026-12-22");
    expect(date().value).toBe("2026-12-22");
    expect(button("polls.attach").disabled).toBe(false);
    set(time(), "14:00");
    expect(screen.getByText("polls.expired-date")).toBeTruthy();
    expect(button("polls.attach").disabled).toBe(true);
  });

  it("does not accept a day that is over", () => {
    open();
    fill();
    set(date(), "2026-12-20");
    expect(date().value).toBe("2026-12-20");
    expect(screen.getByText("polls.expired-date")).toBeTruthy();
    expect(button("polls.attach").disabled).toBe(true);
  });

  // Chrome reports the date after each digit.
  it("takes a year that is typed", () => {
    open();
    fill();
    for (const typed of ["0002-05-09", "0020-05-09", "0203-05-09", "2031-05-09"]) {
      set(date(), typed);
      expect(date().value).toBe(typed);
    }
    expect(attach().endTime).toEqual(new Date(2031, 4, 9, 23, 59));
  });

  it("shows the end of a poll that is over", () => {
    open(poll({ endTime: new Date(2026, 11, 1, 18, 30) }));
    expect([date().value, time().value]).toEqual(["2026-12-01", "18:30"]);
  });

  it("offers a week from now when the day that was typed is over", () => {
    const form = open();
    set(date(), "2026-12-24");
    form.unmount();
    vi.setSystemTime(new Date("2026-12-26T15:00:00Z"));
    open();
    expect(date().value).toBe("2027-01-02");
  });

  it("keeps the end and the number of choices of a poll that is edited", () => {
    open(poll());
    expect([date().value, time().value, most().value]).toEqual(["2026-12-28", "18:30", "2"]);
    expect(attach("polls.update")).toEqual(poll());
  });

  // What a browser reports for a cleared field, and in between while a date is typed.
  it("keeps the end while the date field is empty", () => {
    open(poll());
    set(date(), "");
    expect(date().value).toBe("2026-12-28");
    expect(attach("polls.update").endTime).toEqual(new Date(2026, 11, 28, 18, 30));
  });

  it("never asks for more choices than there are", () => {
    open(poll({ maxChoicesVoted: 3 }));
    fireEvent.click(screen.getAllByRole("button", { name: "polls.delete-choice" })[2]);
    expect(most().value).toBe("2");
    expect(attach("polls.update").maxChoicesVoted).toBe(2);
  });

  it("asks for one choice at least", () => {
    open();
    for (const _ of [1, 2]) {
      fireEvent.click(screen.getAllByRole("button", { name: "polls.delete-choice" })[0]);
    }
    fireEvent.click(button("g.all"));
    fireEvent.click(button("polls.add-choice"));
    fireEvent.click(button("polls.add-choice"));
    fill();
    expect(most().value).toBe("1");
    expect(attach().maxChoicesVoted).toBe(1);
  });

  it("starts anew after a reset", () => {
    open(poll({ voteChange: false, hideVotes: true, interpretation: "tokens" }));
    fireEvent.click(button("g.reset-form"));
    expect([title().value, date().value, time().value, most().value]).toEqual(["", "2026-12-29", "23:59", "1"]);
    fill();
    expect(attach("polls.update")).toMatchObject({
      voteChange: true,
      hideVotes: false,
      interpretation: "number_of_votes",
      filters: { accountAge: 100 }
    });
  });
});
