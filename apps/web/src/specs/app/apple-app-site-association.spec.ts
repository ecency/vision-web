import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { GET } from "@/app/apple-app-site-association/route";

interface AppleAppSiteAssociation {
  applinks: { apps: string[]; details: Array<{ appID: string; paths: string[] }> };
}

describe("apple-app-site-association", () => {
  it("lists the waves paths the app handles, next to the feed and post paths", async (): Promise<void> => {
    const body = (await GET().json()) as AppleAppSiteAssociation;
    const [detail] = body.applinks.details;
    expect(detail.appID).toBe("75B6RXTKGT.app.esteem.mobile.ios");
    expect(detail.paths).toEqual(expect.arrayContaining(["/waves", "/waves/*", "/@*", "/*/@*/*"]));
  });

  it("lists the signup and purchase paths the app routes, keeping the existing ones", async (): Promise<void> => {
    const body = (await GET().json()) as AppleAppSiteAssociation;
    const [detail] = body.applinks.details;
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
      "/chats",
      "NOT /chats/*/channel",
      "/chats/*"
    ]);
  });

  it("lists the chats page and chat channels the app opens (#2206)", async (): Promise<void> => {
    const body = (await GET().json()) as AppleAppSiteAssociation;
    const [detail] = body.applinks.details;
    expect(detail.paths).toEqual(expect.arrayContaining(["/chats", "/chats/*"]));
  });

  it("keeps community chats (/chats/<community>/channel) on the web, excluded before /chats/*", async (): Promise<void> => {
    const body = (await GET().json()) as AppleAppSiteAssociation;
    const [detail] = body.applinks.details;
    const exclusion = detail.paths.indexOf("NOT /chats/*/channel");
    expect(exclusion).toBeGreaterThanOrEqual(0);
    expect(exclusion).toBeLessThan(detail.paths.indexOf("/chats/*"));
  });

  it("leaves out /auth, the web HiveSigner callback", async (): Promise<void> => {
    const body = (await GET().json()) as AppleAppSiteAssociation;
    const [detail] = body.applinks.details;
    expect(detail.paths.filter((path) => path.startsWith("/auth"))).toEqual([]);
  });

  it("hands /waves-signin to the Waves app only: its sign-in answer from the Ecency app (ecency/vision-mobile#3791)", async (): Promise<void> => {
    const body = (await GET().json()) as AppleAppSiteAssociation;
    const waves = body.applinks.details.filter((d) => d.appID === "75B6RXTKGT.com.ecency.waves");
    expect(waves).toHaveLength(1);
    expect(waves[0].paths).toEqual(["/waves-signin"]);
    const ecency = body.applinks.details.find((d) => d.appID === "75B6RXTKGT.app.esteem.mobile.ios");
    expect(ecency?.paths.filter((path) => path.startsWith("/waves-signin"))).toEqual([]);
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
