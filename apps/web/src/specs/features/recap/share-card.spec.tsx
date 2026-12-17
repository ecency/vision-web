import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/features/i18n", () => ({ initI18next: async () => undefined }));
// ImageResponse draws with a wasm renderer the test runner does not load; what
// matters here is what it is asked to draw and the headers it carries.
const drawn: {
  element: unknown;
  init: { width?: number; height?: number; fonts?: unknown[]; headers?: Record<string, string> };
}[] = [];
let failWithAvatar = false;
vi.mock("next/og", () => ({
  ImageResponse: class extends Response {
    constructor(element: unknown, init: { width: number; height: number; fonts?: unknown[]; headers?: Record<string, string> }) {
      super("png", { status: 200, headers: { "content-type": "image/png", ...init.headers } });
      drawn.push({ element, init });
      const art = (element as { props: { art: { avatar: string | null } } }).props.art;
      if (failWithAvatar && art.avatar) {
        // like the renderer meeting an image it cannot decode: the body fails while read
        this.arrayBuffer = async () => {
          throw new Error("cannot decode image");
        };
      }
    }
  }
}));
const getRecapRequest = vi.fn();
vi.mock("@ecency/sdk", async () => ({
  ...(await vi.importActual<object>("@ecency/sdk")),
  getRecapRequest: (...args: unknown[]) => getRecapRequest(...args)
}));

import { loadAvatar, renderRecapShareCard } from "@/features/recap/share-card";

// a real 1x1 PNG and a minimal JPEG (SOI, an APP0 marker, EOI)
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0xff, 0xd9]);
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==",
  "base64"
);
const avatarAnswer = (body: Buffer, type = "image/png", extra: Record<string, string> = {}) =>
  new Response(new Uint8Array(body), { status: 200, headers: { "content-type": type, ...extra } });

function withFetch(answer: () => Response | Promise<Response>) {
  const real = globalThis.fetch;
  globalThis.fetch = vi.fn(async () => answer()) as unknown as typeof fetch;
  return () => {
    globalThis.fetch = real;
  };
}

// No test reaches the image server: every render gets a PNG avatar unless a test says otherwise,
// so a stalled server can never time a spec out.
let restoreFetch: (() => void) | null = null;
beforeEach(() => {
  restoreFetch = withFetch(() => avatarAnswer(PNG));
});
afterEach(() => {
  restoreFetch?.();
  restoreFetch = null;
});

const drawnArt = () =>
  (drawn.at(-1)?.element as { props: { art: { avatar: string | null; logo: string | null } } }).props.art;
import { META, recapFixture } from "./fixtures";

describe("recap share card", () => {
  it("draws the public recap with the bundled fonts and a short cache", async () => {
    getRecapRequest.mockResolvedValue({ status: "ok", meta: META, recap: recapFixture() });
    const restore = withFetch(() => avatarAnswer(PNG));
    const response = await renderRecapShareCard("demo.user", 2026, "story").finally(restore);
    expect(drawnArt().avatar).toMatch(/^data:image\/png;base64,/);
    expect(drawnArt().logo).toMatch(/^data:image\/svg\+xml;base64,/);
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
      expect(drawnArt().avatar).toBeNull();
      // drawn with the initial: shown, not kept, so the next request draws the avatar
      expect(response.headers.get("cache-control")).toBe("no-store");
    } finally {
      globalThis.fetch = real;
    }
  });

  it("takes a PNG or JPEG avatar, and tells a passing failure from a lasting one", async () => {
    const big = Buffer.concat([PNG, Buffer.alloc(600 * 1024)]);
    const cases: [string, () => Response, string | null, boolean][] = [
      ["png", () => avatarAnswer(PNG), "data:image/png;base64,", false],
      ["jpeg", () => avatarAnswer(JPEG, "image/jpeg"), "data:image/jpeg;base64,", false],
      ["webp original", () => avatarAnswer(PNG, "image/webp"), null, false],
      ["png bytes sent as jpeg", () => avatarAnswer(PNG, "image/jpeg"), null, true],
      ["empty png", () => avatarAnswer(Buffer.alloc(0)), null, true],
      ["html error page", () => avatarAnswer(Buffer.from("<html>"), "text/html"), null, true],
      ["oversized by header", () => avatarAnswer(PNG, "image/png", { "content-length": String(600 * 1024) }), null, true],
      ["oversized without header", () => avatarAnswer(big), null, true],
      ["server error", () => new Response("x", { status: 503 }), null, true]
    ];
    for (const [label, answer, prefix, transient] of cases) {
      const restore = withFetch(answer);
      const got = await loadAvatar("demo.user").finally(restore);
      if (prefix) expect(got.uri?.startsWith(prefix), label).toBe(true);
      else expect(got.uri, label).toBeNull();
      expect(got.transient, label).toBe(transient);
    }
  });

  it("keeps a card whose avatar is lastingly out of reach, drawn with the initial", async () => {
    getRecapRequest.mockResolvedValue({ status: "ok", meta: META, recap: recapFixture() });
    const restore = withFetch(() => avatarAnswer(PNG, "image/webp"));
    const response = await renderRecapShareCard("demo.user", 2026, "feed").finally(restore);
    expect(drawnArt().avatar).toBeNull();
    expect(response.headers.get("cache-control")).toBe("public, max-age=0, s-maxage=60");
  });

  it("draws the card again without an avatar the renderer cannot decode, and does not keep it", async () => {
    getRecapRequest.mockResolvedValue({ status: "ok", meta: META, recap: recapFixture() });
    failWithAvatar = true;
    const restore = withFetch(() => avatarAnswer(PNG));
    try {
      const response = await renderRecapShareCard("demo.user", 2026, "feed");
      expect(response.status).toBe(200);
      expect(drawnArt().avatar).toBeNull();
      expect(response.headers.get("cache-control")).toBe("no-store");
    } finally {
      failWithAvatar = false;
      restore();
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
    for (const name of ["other.png", "constructor", "toString", "__proto__"]) {
      const other = await call(name);
      expect(other.status, name).toBe(404);
      expect(other.headers.get("cache-control")).toBe("no-store");
    }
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

  it("keep a link's own text colour on hover (the global a:hover rule outranks a plain text-* class)", async () => {
    const fs = await import("node:fs");
    const path = await import("node:path");
    const dir = path.join(process.cwd(), "src/features/recap");
    for (const file of fs.readdirSync(dir).filter((f) => f.endsWith(".tsx"))) {
      const source = fs.readFileSync(path.join(dir, file), "utf8");
      for (const [, cls] of source.matchAll(/<Link[^>]*?className="([^"]*)"/g)) {
        const colour = cls.match(/(?:^|\s)text-(white|\[#[0-9a-fA-F]{6}\])(?:\s|$)/);
        if (colour) expect(cls, `${file}: ${cls}`).toContain(`hover:text-${colour[1]}`);
      }
    }
  });
});
