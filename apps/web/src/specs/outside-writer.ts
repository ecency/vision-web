import { afterAll, afterEach, beforeAll } from "vitest";

/**
 * Stands in for an input method or extension that holds the text it typed and, when the page
 * rewrites the field, writes its own text back and fires an input event at once. A field whose
 * state differs from what is in the box fights such a writer without end; `writes()` counts the
 * write-backs (capped, so a looping field fails an assertion instead of the run).
 */
export function installOutsideWriter() {
  const proto = HTMLInputElement.prototype;
  const native = Object.getOwnPropertyDescriptor(proto, "value")!;
  const held = new WeakMap<HTMLInputElement, string>();
  let writes = 0;

  beforeAll(() => {
    Object.defineProperty(proto, "value", {
      configurable: true,
      get(this: HTMLInputElement) {
        return native.get!.call(this);
      },
      set(this: HTMLInputElement, v: string) {
        native.set!.call(this, v);
        const own = held.get(this);
        if (own !== undefined && v !== own && writes++ < 200) {
          native.set!.call(this, own);
          this.dispatchEvent(new Event("input", { bubbles: true }));
        }
      }
    });
  });
  afterAll(() => {
    Object.defineProperty(proto, "value", native);
  });
  afterEach(() => {
    writes = 0;
  });

  return {
    hold: (input: HTMLInputElement, text: string) => held.set(input, text),
    release: (input: HTMLInputElement) => held.delete(input),
    writes: () => writes
  };
}
