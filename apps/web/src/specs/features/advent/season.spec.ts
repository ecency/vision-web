import { describe, expect, it } from "vitest";
import { adventOver, adventPhase, adventPromoted, todayDoor, ADVENT_SEASON } from "@/features/advent/season";

const at = (iso: string) => Date.parse(iso);

describe("advent season dates", () => {
  it("is the 2026 season", () => {
    expect(ADVENT_SEASON).toBe(2026);
  });

  it("stays hidden until 25 Nov 00:00 UTC", () => {
    expect(adventPhase(at("2026-11-01T00:00:00Z"))).toBe("hidden");
    expect(adventPhase(at("2026-11-24T23:59:59.999Z"))).toBe("hidden");
  });

  it("is a teaser from 25 Nov until the first door", () => {
    expect(adventPhase(at("2026-11-25T00:00:00Z"))).toBe("teaser");
    expect(adventPhase(at("2026-11-30T23:59:59.999Z"))).toBe("teaser");
  });

  it("is the season from 1 Dec on, also after the year ends", () => {
    expect(adventPhase(at("2026-12-01T00:00:00Z"))).toBe("season");
    expect(adventPhase(at("2026-12-25T12:00:00Z"))).toBe("season");
    expect(adventPhase(at("2027-01-01T00:00:00Z"))).toBe("season");
    expect(adventPhase(at("2027-06-01T00:00:00Z"))).toBe("season");
  });

  it("is linked from the menus and the feed from 25 Nov until a full day after the grand draw's day", () => {
    expect(adventPromoted(at("2026-11-24T23:59:59.999Z"))).toBe(false);
    expect(adventPromoted(at("2026-11-25T00:00:00Z"))).toBe(true);
    expect(adventPromoted(at("2026-12-26T23:59:59.999Z"))).toBe(true);
    expect(adventPromoted(at("2026-12-27T00:00:00Z"))).toBe(false);
    expect(adventPromoted(at("2027-06-01T00:00:00Z"))).toBe(false);
  });

  it("is over from 26 Dec 00:00 UTC, the day after the grand draw", () => {
    expect(adventOver(at("2026-11-01T00:00:00Z"))).toBe(false);
    expect(adventOver(at("2026-12-25T23:59:59.999Z"))).toBe(false);
    expect(adventOver(at("2026-12-26T00:00:00Z"))).toBe(true);
    expect(adventOver(at("2027-06-01T00:00:00Z"))).toBe(true);
  });

  it("names today's door by the UTC day, 1 to 24 only", () => {
    expect(todayDoor(at("2026-11-30T23:59:59Z"))).toBeNull();
    expect(todayDoor(at("2026-12-01T00:00:00Z"))).toBe(1);
    // still 6 Dec in UTC, whatever the reader's clock says
    expect(todayDoor(at("2026-12-06T23:30:00Z"))).toBe(6);
    expect(todayDoor(at("2026-12-24T23:59:59Z"))).toBe(24);
    expect(todayDoor(at("2026-12-25T00:00:00Z"))).toBeNull();
    expect(todayDoor(at("2025-12-06T10:00:00Z"))).toBeNull();
  });
});
