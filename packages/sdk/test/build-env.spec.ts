import { expect, it } from "vitest";
import config from "../tsup.config";

// What a build defines is written into the published files.
it("writes nothing of the environment of the build into the package but its mode", () => {
  const builds = config as { define?: Record<string, string> }[];
  expect(builds).toHaveLength(2);
  expect(builds.flatMap(({ define }) => Object.keys(define ?? {}))).toEqual(["process.env.NODE_ENV"]);
});
