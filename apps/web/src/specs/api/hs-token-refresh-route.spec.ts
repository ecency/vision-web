import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// The HiveSigner code exchange put `code` and `client_secret` in the token URL's
// query string, and a URL is what servers and proxies log by default (#2260).
// They must travel in a JSON POST body instead, with the URL carrying nothing.

const { config } = vi.hoisted(() => ({
  config: {
    privateMode: "0",
    service: { hsClientSecret: "s3cr+t&k=y/1" }
  }
}));

vi.mock("@/config", () => ({
  EcencyConfigManager: { CONFIG: config }
}));

vi.mock("@/utils", async () => {
  const { decodeToken } = await vi.importActual<typeof import("@/utils/hs-token")>(
    "@/utils/hs-token"
  );
  return { decodeToken };
});

const TOKEN_ENDPOINT = "https://hivesigner.com/api/oauth2/token";

function toCode(message: object) {
  return Buffer.from(JSON.stringify(message))
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=/g, ".");
}

// Decodes to a real-looking message; its base64url carries `-`, `_` and `.`.
const CODE = toCode({
  signed_message: { type: "refresh", app: "ecency.app" },
  authors: ["alice"],
  timestamp: 1797192495,
  signatures: ["2f>>~?a"]
});

function makeReq(body: unknown) {
  return {
    json: async () => {
      if (body instanceof Error) throw body;
      return body;
    }
  } as never;
}

function jsonResponse(status: number, body: unknown) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" }
  });
}

describe("/api/auth-api/hs-token-refresh", () => {
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    vi.resetModules();
    config.privateMode = "0";
    config.service.hsClientSecret = "s3cr+t&k=y/1";
    fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("uses a code that exercises every base64url substitution", () => {
    expect(CODE).toMatch(/-/);
    expect(CODE).toMatch(/_/);
    expect(CODE).toMatch(/\./);
  });

  it("posts code and client_secret in a JSON body, never in the URL", async () => {
    fetchMock.mockResolvedValue(jsonResponse(200, { access_token: "a" }));
    const { POST } = await import("@/app/api/auth-api/hs-token-refresh/route");

    await POST(makeReq({ code: CODE }));

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(String(url)).toBe(TOKEN_ENDPOINT);
    expect(String(url)).not.toContain("client_secret");
    expect(String(url)).not.toContain("?");
    expect(init.method).toBe("POST");
    expect(new Headers(init.headers).get("Content-Type")).toBe("application/json");
    expect(JSON.parse(init.body)).toEqual({ code: CODE, client_secret: "s3cr+t&k=y/1" });
    // A 307/308 keeps the body: following it would resend the secret elsewhere.
    expect(init.redirect).toBe("error");
  });

  it("passes the upstream status and JSON body through", async () => {
    const { POST } = await import("@/app/api/auth-api/hs-token-refresh/route");

    fetchMock.mockResolvedValueOnce(
      jsonResponse(200, { access_token: "a", refresh_token: "r", username: "alice" })
    );
    const ok = await POST(makeReq({ code: CODE }));
    expect(ok.status).toBe(200);
    expect(await ok.json()).toEqual({ access_token: "a", refresh_token: "r", username: "alice" });

    fetchMock.mockResolvedValueOnce(jsonResponse(401, { error: "invalid_grant" }));
    const denied = await POST(makeReq({ code: CODE }));
    expect(denied.status).toBe(401);
    expect(await denied.json()).toEqual({ error: "invalid_grant" });
  });

  it("answers 503 without calling upstream when no client secret is configured", async () => {
    config.service.hsClientSecret = "";
    const { POST } = await import("@/app/api/auth-api/hs-token-refresh/route");
    const res = await POST(makeReq({ code: CODE }));
    expect(res.status).toBe(503);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("answers 400 without calling upstream for invalid JSON or an undecodable code", async () => {
    const { POST } = await import("@/app/api/auth-api/hs-token-refresh/route");
    expect((await POST(makeReq(new SyntaxError("bad json")))).status).toBe(400);
    expect((await POST(makeReq({ code: "not a token" }))).status).toBe(400);
    expect((await POST(makeReq({ code: 42 }))).status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("aborts a hung upstream after its timeout and answers 504", async () => {
    vi.useFakeTimers();
    try {
      // Never answers; rejects only when the route aborts its signal.
      fetchMock.mockImplementation(
        (_url: string, init: { signal: AbortSignal }) =>
          new Promise((_resolve, reject) => {
            init.signal.addEventListener("abort", () =>
              reject(Object.assign(new Error("aborted"), { name: "AbortError" }))
            );
          })
      );
      const { POST } = await import("@/app/api/auth-api/hs-token-refresh/route");

      const pending = POST(makeReq({ code: CODE }));
      await vi.advanceTimersByTimeAsync(5000);
      expect((await pending).status).toBe(504);
    } finally {
      vi.useRealTimers();
    }
  });

  it("answers 502 on a network error", async () => {
    const { POST } = await import("@/app/api/auth-api/hs-token-refresh/route");
    fetchMock.mockRejectedValueOnce(new TypeError("fetch failed"));
    expect((await POST(makeReq({ code: CODE }))).status).toBe(502);
  });
});
