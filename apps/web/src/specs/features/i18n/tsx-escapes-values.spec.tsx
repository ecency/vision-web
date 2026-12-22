import { render } from "@testing-library/react";
import { beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("i18next", async () => vi.importActual("i18next"));

import i18next from "i18next";
import { Tsx } from "@/features/i18n/helper";

// Same interpolation setting as features/i18n: React escapes everywhere else,
// Tsx writes HTML.
beforeAll(async () => {
  await i18next.init({
    lng: "en",
    resources: {
      en: {
        translation: {
          muted: "Muted by {{community}} moderators",
          amount: "<strong>{{amount}}</strong> to {{to}}",
          plain: "Tom & {{name}}"
        }
      }
    },
    interpolation: { escapeValue: false }
  });
});

const html = (k: string, args: object) =>
  render(
    <Tsx k={k} args={args}>
      <span />
    </Tsx>
  ).container;

describe("Tsx", () => {
  it.each([
    '<img src="//x.example/a.png">',
    "<img src=//x.example/a>",
    '<a href="//x.example">Log in</a>',
    '<span class="fixed inset-0">x</span>',
    '<img\tsrc="&#47;&#47;x.example&#47;p.gif"'
  ])("shows the value %j as text", (value) => {
    const container = html("muted", { community: value });
    expect(container.querySelector("img, a, span span")).toBeNull();
    expect(container.textContent).toBe(`Muted by ${value} moderators`);
  });

  it("keeps the translation's own markup and reads ordinary values as before", () => {
    const container = html("amount", { amount: "1.000 HIVE", to: "a/b" });
    expect(container.querySelector("strong")?.textContent).toBe("1.000 HIVE");
    expect(container.textContent).toBe("1.000 HIVE to a/b");
    expect(html("plain", { name: "Jerry's" }).textContent).toBe("Tom & Jerry's");
  });

  it("escapes for Tsx only", () => {
    html("muted", { community: "<b>" });
    expect(i18next.t("muted", { community: "<b>" })).toBe("Muted by <b> moderators");
  });
});
