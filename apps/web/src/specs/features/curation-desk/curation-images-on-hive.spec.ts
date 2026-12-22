import { describe, expect, it, vi } from "vitest";

vi.mock("@ecency/sdk", async () => ({ ...(await vi.importActual<Record<string, unknown>>("@ecency/sdk")) }));

import { imagesOnHive } from "@/features/curation-desk/curation-quick-view";

const posts = (...image: unknown[]) => [{ json_metadata: { image } }] as never;

describe("imagesOnHive", () => {
  it("counts an image by the host it is on", () => {
    expect(
      imagesOnHive(
        posts(
          "https://images.ecency.com/a.png",
          "https://other.example/images.ecency.com/a.png",
          "https://images.ecency.com.other.example/a.png",
          "not an address"
        )
      )
    ).toEqual({ hive: 1, total: 4 });
  });

  it("skips entries that are not text instead of failing", () => {
    expect(imagesOnHive(posts(null, 5, {}, "https://files.peakd.com/a.png"))).toEqual({ hive: 1, total: 1 });
  });
});
