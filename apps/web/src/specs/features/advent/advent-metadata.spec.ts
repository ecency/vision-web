import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PagesMetadataGenerator } from "@/features/metadata";

vi.mock("@/features/i18n", () => ({ initI18next: vi.fn() }));

beforeEach(() => vi.useFakeTimers({ toFake: ["Date"] }));
afterEach(() => vi.useRealTimers());

describe("Advent page description", () => {
  it("offers prizes during the season, and the results and the next season after it", async () => {
    vi.setSystemTime(Date.UTC(2026, 11, 25, 23, 59));
    expect((await PagesMetadataGenerator.getForPage("advent")).description).toBe("advent.page-description");
    vi.setSystemTime(Date.UTC(2026, 11, 26));
    expect((await PagesMetadataGenerator.getForPage("advent")).description).toBe("advent.page-description-over");
  });
});
