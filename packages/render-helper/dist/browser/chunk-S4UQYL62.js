// src/methods/quotes.ts
var MAX_LINES_AHEAD = 5e5;
var NO_START = -1e9;
function quotes(md, maxLinesAhead = MAX_LINES_AHEAD) {
  const parser = md.block;
  const unused = /* @__PURE__ */ new WeakMap();
  const spent = (state) => state.env ? unused.get(state.env) ?? 0 : 0;
  const tokenize = parser.tokenize;
  parser.tokenize = function(state, startLine, endLine) {
    const quote = state.parentType === "blockquote";
    if (quote) {
      for (let line = startLine; line < endLine; line++) {
        if (state.tShift[line] < 0) state.tShift[line] = NO_START;
      }
    }
    tokenize.call(this, state, startLine, endLine);
    if (quote && state.env && state.line < endLine) unused.set(state.env, spent(state) + endLine - state.line);
  };
  const { fn: rule, alt } = parser.ruler.__rules__.find(({ name }) => name === "blockquote");
  parser.ruler.at("blockquote", (state, startLine, endLine, silent) => rule(state, startLine, spent(state) > maxLinesAhead ? startLine + 1 : endLine, silent), { alt });
}

export { quotes };
//# sourceMappingURL=chunk-S4UQYL62.js.map
//# sourceMappingURL=chunk-S4UQYL62.js.map