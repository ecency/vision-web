// src/methods/bounded-marks.ts
var PAIRED_MARKS = ["emphasis", "del", "mark", "ins", "footnote_inline"];
var MAX_WASTED_STEPS = 2e6;
var MAX_INLINE_NOTES = 1e3;
function boundedMarks(md) {
  const parser = md.inline;
  const wasted = /* @__PURE__ */ new WeakMap();
  const notes = /* @__PURE__ */ new WeakMap();
  let steps = 0;
  const skipToken = parser.skipToken;
  parser.skipToken = function(state) {
    steps++;
    skipToken.call(this, state);
  };
  for (const { name, fn } of [...parser.ruler.__rules__]) {
    if (!PAIRED_MARKS.includes(name)) continue;
    parser.ruler.at(name, (state, silent) => {
      const spent = state.env ? wasted.get(state.env) ?? 0 : 0;
      if (spent > MAX_WASTED_STEPS) return false;
      const noted = name === "footnote_inline" && state.env ? notes.get(state.env) ?? 0 : 0;
      if (noted >= MAX_INLINE_NOTES) return false;
      const before = steps;
      const found = fn(state, silent);
      if (state.env && !found && steps !== before) wasted.set(state.env, spent + steps - before);
      if (state.env && found && !silent && name === "footnote_inline") notes.set(state.env, noted + 1);
      return found;
    });
  }
}

export { boundedMarks };
//# sourceMappingURL=chunk-525PML3N.js.map
//# sourceMappingURL=chunk-525PML3N.js.map