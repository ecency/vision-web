// @vitest-environment node
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { getPathMatch } from "next/dist/shared/lib/router/utils/path-match";
import { getCachePolicyForPath } from "@/features/next-middleware";

// /auth/app is the login link of the account e-mail for the Ecency app (ecency/vision-mobile#3819).
// Without the app a browser opens it, and gets the page of /auth.

interface Rewrite {
  source: string;
  destination: string;
}

const nextConfig = createRequire(import.meta.url)(resolve(process.cwd(), "next.config.js"));

async function destinationOf(path: string): Promise<string | undefined> {
  const rewrites: Rewrite[] = await nextConfig.rewrites();
  return rewrites.find(({ source }) => getPathMatch(source, { strict: true })(path))?.destination;
}

describe("the app's address of the e-mail login", () => {
  it("shows the page of /auth, which asks before it signs in", async () => {
    expect(await destinationOf("/auth/app")).toBe("/auth");
  });

  it.each(["/auth", "/auth/hs-callback", "/auth/keychain-mobile", "/auth/keychain-sign", "/auth/app/x"])(
    "leaves %s alone",
    async (path) => {
      expect(await destinationOf(path)).toBeUndefined();
    }
  );

  it("is never stored by a shared cache: the address carries a login code", () => {
    expect(getCachePolicyForPath("/auth/app")?.tier).toBe("no-cache");
  });
});
