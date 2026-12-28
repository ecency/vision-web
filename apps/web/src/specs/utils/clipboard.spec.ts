import { readClipboard } from "../../utils/clipboard";

function setClipboard(value: unknown) {
  Object.defineProperty(navigator, "clipboard", { value, configurable: true, writable: true });
}

describe("readClipboard", () => {
  afterEach(() => {
    setClipboard(undefined);
  });

  it("resolves empty string when clipboard exists without readText", async () => {
    setClipboard({ writeText: vi.fn() });
    await expect(readClipboard()).resolves.toBe("");
  });

  it("resolves empty string when clipboard is unavailable", async () => {
    setClipboard(undefined);
    await expect(readClipboard()).resolves.toBe("");
  });

  it("returns clipboard text", async () => {
    setClipboard({ readText: vi.fn().mockResolvedValue("https://ecency.com") });
    await expect(readClipboard()).resolves.toBe("https://ecency.com");
  });

  it("resolves empty string when readText rejects", async () => {
    setClipboard({ readText: vi.fn().mockRejectedValue(new Error("denied")) });
    await expect(readClipboard()).resolves.toBe("");
  });

  it("resolves empty string when readText throws synchronously", async () => {
    setClipboard({
      readText: vi.fn(() => {
        throw new Error("boom");
      })
    });
    await expect(readClipboard()).resolves.toBe("");
  });
});
