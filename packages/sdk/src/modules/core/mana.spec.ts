import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { calculateRCMana, calculateVPMana } from "./hive-tx";

const NOW = Date.UTC(2026, 0, 31);
const daysAgo = (days: number) => NOW / 1000 - days * 86_400;

describe("mana that has filled up", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
  });
  afterEach(() => vi.useRealTimers());

  const rcAccount = (days: number, mana = 1e9) =>
    ({
      max_rc: 5e9,
      rc_manabar: { current_mana: mana, last_update_time: daysAgo(days) }
    }) as unknown as Parameters<typeof calculateRCMana>[0];

  it("stops at the maximum, however long the account rested", () => {
    expect(calculateRCMana(rcAccount(30))).toEqual({
      current_mana: 5e9,
      max_mana: 5e9,
      percentage: 10000
    });
  });

  it("is still counted up before that", () => {
    expect(calculateRCMana(rcAccount(1))).toEqual({
      current_mana: 2e9,
      max_mana: 5e9,
      percentage: 4000
    });
  });

  it("stops at the maximum for the voting power too", () => {
    const account = {
      vesting_shares: "1000.000000 VESTS",
      delegated_vesting_shares: "0.000000 VESTS",
      received_vesting_shares: "0.000000 VESTS",
      vesting_withdraw_rate: "0.000000 VESTS",
      to_withdraw: 0,
      withdrawn: 0,
      voting_manabar: { current_mana: 1e9, last_update_time: daysAgo(30) }
    };
    expect(calculateVPMana(account).current_mana).toBe(1e9);
  });
});
