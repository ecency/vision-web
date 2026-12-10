import { afterAll, afterEach, beforeAll } from "vitest";

type Field = HTMLInputElement | HTMLTextAreaElement;

/**
 * Stands in for an input method or extension that holds the text it typed and, when the page
 * rewrites the field, writes its own text back and fires an input event at once. A field whose
 * state differs from what is in the box fights such a writer without end; `writes()` counts the
 * write-backs (capped, so a looping field fails an assertion instead of the run).
 */
export function installOutsideWriter() {
  const protos = [HTMLInputElement.prototype, HTMLTextAreaElement.prototype];
  const natives = protos.map((p) => Object.getOwnPropertyDescriptor(p, "value")!);
  const held = new WeakMap<Field, string>();
  let writes = 0;

  beforeAll(() => {
    protos.forEach((proto, i) => {
      const native = natives[i];
      Object.defineProperty(proto, "value", {
        configurable: true,
        get(this: Field) {
          return native.get!.call(this);
        },
        set(this: Field, v: string) {
          native.set!.call(this, v);
          const own = held.get(this);
          if (own !== undefined && v !== own && writes++ < 200) {
            native.set!.call(this, own);
            this.dispatchEvent(new Event("input", { bubbles: true }));
          }
        }
      });
    });
  });
  afterAll(() => {
    protos.forEach((proto, i) => Object.defineProperty(proto, "value", natives[i]));
  });
  afterEach(() => {
    writes = 0;
  });

  return {
    hold: (field: Field, text: string) => held.set(field, text),
    release: (field: Field) => held.delete(field),
    writes: () => writes
  };
}
