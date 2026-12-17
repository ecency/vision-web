import { describe, expect, it, vi } from "vitest";

vi.mock("@/features/i18n", () => ({ initI18next: async () => undefined }));
// ImageResponse draws with a wasm renderer the test runner does not load; what
// matters here is what it is asked to draw and the headers it carries.
const drawn: {
  element: unknown;
  init: { width?: number; height?: number; fonts?: unknown[]; headers?: Record<string, string> };
}[] = [];
vi.mock("next/og", () => ({
  ImageResponse: class extends Response {
    constructor(element: unknown, init: { width: number; height: number; fonts?: unknown[]; headers?: Record<string, string> }) {
      super("png", { status: 200, headers: { "content-type": "image/png", ...init.headers } });
      drawn.push({ element, init });
    }
  }
}));
const getRecapRequest = vi.fn();
vi.mock("@ecency/sdk", async () => ({
  ...(await vi.importActual<object>("@ecency/sdk")),
  getRecapRequest: (...args: unknown[]) => getRecapRequest(...args)
}));

import { renderRecapShareCard } from "@/features/recap/share-card";
import { META, recapFixture } from "./fixtures";

describe("recap share card", () => {
  it("draws the public recap with the bundled fonts and a short cache", async () => {
    getRecapRequest.mockResolvedValue({ status: "ok", meta: META, recap: recapFixture() });
    const response = await renderRecapShareCard("demo.user", 2026, "story");
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("public, max-age=0, s-maxage=60");
    expect(getRecapRequest).toHaveBeenCalledWith(2026, "demo.user");
    expect(drawn.at(-1)?.init.fonts).toHaveLength(3);
  });

  it("is not cached when drawn without the bundled fonts", async () => {
    getRecapRequest.mockResolvedValue({ status: "ok", meta: META, recap: recapFixture() });
    const cwd = vi.spyOn(process, "cwd").mockReturnValue("/nowhere");
    vi.resetModules();
    const { renderRecapShareCard: fresh } = await import("@/features/recap/share-card");
    const response = await fresh("demo.user", 2026, "feed");
    cwd.mockRestore();
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
  });

  it("still draws the card when the avatar cannot be fetched", async () => {
    getRecapRequest.mockResolvedValue({ status: "ok", meta: META, recap: recapFixture() });
    const real = globalThis.fetch;
    globalThis.fetch = vi.fn(async () => {
      throw new Error("image server down");
    }) as unknown as typeof fetch;
    try {
      const response = await renderRecapShareCard("demo.user", 2026, "feed");
      expect(response.status).toBe(200);
      expect(response.headers.get("cache-control")).toBe("public, max-age=0, s-maxage=60");
    } finally {
      globalThis.fetch = real;
    }
  });

  it("is not cached when the recap cannot be read", async () => {
    getRecapRequest.mockRejectedValue(new Error("down"));
    const response = await renderRecapShareCard("demo.user", 2026, "feed");
    expect(response.status).toBe(503);
    expect(response.headers.get("cache-control")).toBe("no-store");
  });
});

describe("recap card route", () => {
  it("answers 404, not cached, for a name or year that cannot have a card", async () => {
    const { GET } = await import("@/app/recap-card/[username]/[year]/route");
    const call = (username: string, year: string) =>
      GET(new Request(`https://ecency.com/recap-card/${username}/${year}`) as never, {
        params: Promise.resolve({ username, year })
      });
    for (const [u, y] of [
      ["ab", "2025"],
      ["%E0%A4", "2025"],
      ["demo.user", "2015"],
      ["demo.user", "20255"],
      ["demo.user", "3000"]
    ]) {
      const response = await call(u, y);
      expect(response.status, `${u} ${y}`).toBe(404);
      expect(response.headers.get("cache-control")).toBe("no-store");
    }
  });
});

describe("recap card .png route", () => {
  it("serves feed.png and story.png, and nothing else", async () => {
    getRecapRequest.mockResolvedValue({ status: "ok", meta: META, recap: recapFixture() });
    const { GET } = await import("@/app/recap-card/[username]/[year]/[file]/route");
    const call = (file: string) =>
      GET(new Request("https://ecency.com/x"), { params: Promise.resolve({ username: "demo.user", year: "2025", file }) });
    expect((await call("feed.png")).status).toBe(200);
    expect(drawn.at(-1)?.init).toMatchObject({ width: 1200, height: 630 });
    expect((await call("story.png")).status).toBe(200);
    expect(drawn.at(-1)?.init).toMatchObject({ width: 1080, height: 1920 });
    const other = await call("other.png");
    expect(other.status).toBe(404);
    expect(other.headers.get("cache-control")).toBe("no-store");
  });
});

describe("recap colours", () => {
  it("never use bg-white, which the night theme turns dark under the recap's dark text", async () => {
    const fs = await import("node:fs");
    const path = await import("node:path");
    const dir = path.join(process.cwd(), "src/features/recap");
    for (const file of fs.readdirSync(dir).filter((f) => f.endsWith(".tsx"))) {
      expect(fs.readFileSync(path.join(dir, file), "utf8"), file).not.toMatch(/\bbg-white\b/);
    }
  });
});
