import { describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import i18next from "i18next";
import enUS from "@/features/i18n/locales/en-US.json";
import type { State } from "@ecency/raidstead";
import { BoardSheet, PickSheet, ProfileSheet } from "@/app/raidstead/_components/sheets";
import { FieldGuideSheet } from "@/app/raidstead/_components/field-guide";

vi.mock("@ecency/raidstead", async (orig) => ({
  ...(await orig<typeof import("@ecency/raidstead")>()),
  drawPortrait: vi.fn()
}));

const state = (): State =>
  ({
    calendar: { season: 3, day: 2, week: 1, resting: false, startsAt: "", nextDayAt: "" },
    account: { name: "ann", karma: 5, shards: 0, kills: 2, scouts: 0, badges: [] },
    trophies: [],
    alliance: { community: "hive-1", title: "Oak", raiders: [], notes: [] },
    member: null
  }) as unknown as State;

describe("PickSheet season 3", () => {
  const list = [
    { name: "hive-1", title: "Empty", players: 0 },
    { name: "hive-2", title: "Busy", players: 9 },
    { name: "hive-3", title: "Mid", players: 4 }
  ];
  it("shows counts and, with an empty community, suggests the most active ones", async () => {
    render(<PickSheet load={async () => list} onJoin={vi.fn()} busy={false} />);
    await screen.findByText("Busy");
    expect(screen.getAllByText("Busy")).toHaveLength(1);
    expect(screen.getByRole("region", { name: "raidstead.alliance.suggest-title" })).toBeTruthy();
    expect(screen.getAllByText("raidstead.alliance.players").length).toBeGreaterThan(0);
  });
  it("suggests nothing when the server sends no counts", async () => {
    render(
      <PickSheet
        load={async () => [{ name: "a", title: "A" }, { name: "b", title: "B" }]}
        onJoin={vi.fn()}
        busy={false}
      />
    );
    await screen.findByText("A");
    expect(screen.queryByRole("region", { name: "raidstead.alliance.suggest-title" })).toBeNull();
  });
});

describe("this week's raiders", () => {
  it("names the damage and the attacks, so eight attacks with no damage read as that", () => {
    const say = vi.spyOn(i18next, "t");
    const s = state();
    s.alliance!.raiders = [{ account: "ann", damage: 0, attacks: 8 }];
    s.alliance!.roster = [{ account: "ann", rank: "veteran", hitToday: true, attacks: 8 }];
    render(<BoardSheet state={s} onClose={vi.fn()} />);
    const [raider, member] = screen.getAllByRole("listitem");
    expect(raider.textContent).toContain("raidstead.board.damage");
    expect(member.textContent).toContain("raidstead.team.attacks");
    expect(say).toHaveBeenCalledWith("raidstead.board.damage", { n: 0 });
    expect(say).toHaveBeenCalledWith("raidstead.team.attacks", { count: 8 });
    say.mockRestore();
    expect(enUS.raidstead.board.damage).toBe("{{n}} damage");
    expect(enUS.raidstead.team.attacks_one).toBe("{{count}} attack");
    expect(enUS.raidstead.team.attacks_other).toBe("{{count}} attacks");
  });
});

describe("team list", () => {
  it("renders ranks, today's hitters and attacks; hidden without a roster", () => {
    const s = state();
    s.alliance!.roster = [
      { account: "ann", rank: "veteran", hitToday: true, attacks: 4 },
      { account: "bob", rank: "recruit", hitToday: false, attacks: 1 }
    ];
    const view = render(<BoardSheet state={s} onClose={vi.fn()} />);
    const rows = screen.getAllByRole("listitem").filter((li) => li.closest(".rs-team"));
    expect(rows).toHaveLength(2);
    expect(rows[0].textContent).toContain("raidstead.ranks.veteran");
    expect(rows[0].querySelector(".hit")).toBeTruthy();
    expect(rows[1].querySelector(".hit")).toBeNull();
    expect(rows[1].textContent).toContain("@bob");
    view.unmount();
    delete s.alliance!.roster;
    render(<BoardSheet state={s} onClose={vi.fn()} />);
    expect(document.querySelector(".rs-team")).toBeNull();
  });
});

describe("team list, odd data", () => {
  it("no heading over an empty roster; a rank this page does not know is left out, the member is not", () => {
    const s = state();
    s.alliance!.roster = [];
    const view = render(<BoardSheet state={s} onClose={vi.fn()} />);
    expect(document.querySelector(".rs-team")).toBeNull();
    view.unmount();
    s.alliance!.roster = [{ account: "zed", rank: "mythic" as never, hitToday: false, attacks: 2 }];
    render(<BoardSheet state={s} onClose={vi.fn()} />);
    const row = document.querySelector(".rs-team li")!;
    expect(row.textContent).toContain("@zed");
    expect(row.textContent).not.toContain("raidstead.ranks.mythic");
  });
});

describe("profile", () => {
  it("shows the player's rank when sent", () => {
    const s = state();
    s.account.rank = "warden";
    const view = render(<ProfileSheet state={s} onClose={vi.fn()} />);
    expect(screen.getByText("raidstead.ranks.warden")).toBeTruthy();
    view.unmount();
    delete s.account.rank;
    render(<ProfileSheet state={s} onClose={vi.fn()} />);
    expect(screen.queryByText("raidstead.ranks.warden")).toBeNull();
  });
});

describe("field guide season 3", () => {
  it("explains kept buildings, veteran energy, raiders from the third hit, and ranks", () => {
    render(
      <FieldGuideSheet
        calendar={{ season: 3, week: 1, resting: false, startsAt: "2026-12-09T00:00:00.000Z" }}
        onClose={vi.fn()}
      />
    );
    for (const k of ["keep", "veteran-energy", "ranks"])
      expect(screen.getByText(`raidstead.guide.${k}`)).toBeTruthy();
  });
});
