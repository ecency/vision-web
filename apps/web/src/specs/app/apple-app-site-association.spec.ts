import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { GET } from "@/app/apple-app-site-association/route";

interface AppleAppSiteAssociation {
  applinks: { apps: string[]; details: Array<{ appID: string; paths: string[] }> };
}

const ECENCY = "75B6RXTKGT.app.esteem.mobile.ios";
const WAVES = "75B6RXTKGT.com.ecency.waves";

function ecency(body: AppleAppSiteAssociation) {
  const detail = body.applinks.details.find((d) => d.appID === ECENCY);
  if (!detail) throw new Error("no Ecency entry");
  return detail;
}

/** Apple's legacy paths: "*" matches anything (across "/"), "?" one character, "NOT " excludes; first match wins. */
function firstApp(body: AppleAppSiteAssociation, path: string): string | undefined {
  const glob = (pattern: string) =>
    new RegExp("^" + pattern.replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*").replace(/\?/g, ".") + "$");
  for (const detail of body.applinks.details) {
    for (const pattern of detail.paths) {
      const not = pattern.startsWith("NOT ");
      if (glob(not ? pattern.slice(4) : pattern).test(path)) {
        if (not) break;
        return detail.appID;
      }
    }
  }
  return undefined;
}

describe("apple-app-site-association", () => {
  it("lists the waves paths the app handles, next to the feed and post paths", async (): Promise<void> => {
    const body = (await GET().json()) as AppleAppSiteAssociation;
    const detail = ecency(body);
    expect(detail.appID).toBe("75B6RXTKGT.app.esteem.mobile.ios");
    expect(detail.paths).toEqual(expect.arrayContaining(["/waves", "/waves/*", "/@*", "/*/@*/*"]));
  });

  it("lists the signup and purchase paths the app routes, keeping the existing ones", async (): Promise<void> => {
    const body = (await GET().json()) as AppleAppSiteAssociation;
    const detail = ecency(body);
    expect(detail.paths).toEqual([
      "/@*",
      "/*/@*/*",
      "/hot/*",
      "/trending/*",
      "/created/*",
      "/hot",
      "/trending",
      "/created",
      "/waves",
      "/waves/*",
      "/signup",
      "/signup/*",
      "/purchase",
      "/purchase/*",
      "/auth/app",
      "/chats",
      "NOT /chats/*/channel",
      "/chats/*"
    ]);
  });

  it("lists the chats page and chat channels the app opens (#2206)", async (): Promise<void> => {
    const body = (await GET().json()) as AppleAppSiteAssociation;
    const detail = ecency(body);
    expect(detail.paths).toEqual(expect.arrayContaining(["/chats", "/chats/*"]));
  });

  it("keeps community chats (/chats/<community>/channel) on the web, excluded before /chats/*", async (): Promise<void> => {
    const body = (await GET().json()) as AppleAppSiteAssociation;
    const detail = ecency(body);
    const exclusion = detail.paths.indexOf("NOT /chats/*/channel");
    expect(exclusion).toBeGreaterThanOrEqual(0);
    expect(exclusion).toBeLessThan(detail.paths.indexOf("/chats/*"));
  });

  it("lists the app's own path of the e-mail login, and no other /auth path: those are the website's callbacks", async (): Promise<void> => {
    const body = (await GET().json()) as AppleAppSiteAssociation;
    expect(firstApp(body, "/auth/app")).toBe(ECENCY);
    for (const path of ["/auth", "/auth/hs-callback", "/auth/keychain-mobile", "/auth/keychain-sign", "/auth/app/x"]) {
      expect(firstApp(body, path), path).toBeUndefined();
    }
  });

  it("hands /waves-signin to the Waves app only: its sign-in answer from the Ecency app (ecency/vision-mobile#3791)", async (): Promise<void> => {
    const body = (await GET().json()) as AppleAppSiteAssociation;
    const waves = body.applinks.details.filter((d) => d.appID === WAVES);
    expect(waves).toHaveLength(1);
    expect(waves[0].paths).toEqual(["/waves-signin"]);
    // Apple gives a URL to the first entry that matches it: Waves comes first, so no Ecency pattern added later
    // (a "/waves*" or "/*") can take the sign-in code
    expect(body.applinks.details[0].appID).toBe(WAVES);
    expect(firstApp(body, "/waves-signin")).toBe(WAVES);
    // and nothing else is Waves's
    for (const path of ["/waves", "/waves/alice/wave-1", "/@alice/post", "/trending", "/chats/abc"]) {
      expect(firstApp(body, path)).toBe(ECENCY);
    }
    expect(firstApp(body, "/auth")).toBeUndefined();
  });

  it("lists Waves on Android for /waves-signin with its Play app signing certificate", (): void => {
    const links = JSON.parse(readFileSync(resolve(__dirname, "../../../public/.well-known/assetlinks.json"), "utf8")) as Array<{
      target: { package_name: string; sha256_cert_fingerprints: string[] };
    }>;
    const waves = links.filter((l) => l.target.package_name === "com.ecency.waves");
    expect(waves).toHaveLength(1);
    expect(waves[0].target.sha256_cert_fingerprints).toEqual([
      "97:EC:FB:9D:A3:16:6C:3D:D9:07:6F:98:B7:D7:F3:4A:5A:9B:CF:EF:EA:CA:8A:F8:AC:F0:4D:65:41:6C:15:6A"
    ]);
    // the Ecency app's entry is unchanged
    expect(links.find((l) => l.target.package_name === "app.esteem.mobile.android")?.target.sha256_cert_fingerprints).toHaveLength(2);
  });

  it("is served under /.well-known, where Apple looks first", (): void => {
    // next.config.js wraps the config in Sentry, PWA and analyzer plugins, so the
    // rewrite is checked in the source rather than by loading the module.
    const config = readFileSync(resolve(__dirname, "../../../next.config.js"), "utf8");
    const rewrite =
      /source:\s*"\/\.well-known\/apple-app-site-association",\s*destination:\s*"\/apple-app-site-association"/;
    expect(config).toMatch(rewrite);
  });
});
