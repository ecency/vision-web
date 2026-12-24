import { afterEach, describe, expect, it, vi } from "vitest";
import { canOpenApp } from "@/utils/auth-transfer";

const MAC = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15";

const device = (userAgent: string, maxTouchPoints: number) =>
  vi.stubGlobal("navigator", { userAgent, maxTouchPoints });

afterEach(() => vi.unstubAllGlobals());

describe("canOpenApp", () => {
  it.each([
    ["an Android phone", "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Mobile Safari/537.36", 5, true],
    ["an iPhone", "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1", 5, true],
    ["an iPad, which names itself a Mac", MAC, 5, true],
    ["a Mac", MAC, 0, false],
    ["a Windows laptop with a touch screen", "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/140.0 Safari/537.36", 10, false]
  ])("on %s", (_name, userAgent, touchPoints, expected) => {
    device(userAgent, touchPoints);
    expect(canOpenApp()).toBe(expected);
  });
});
