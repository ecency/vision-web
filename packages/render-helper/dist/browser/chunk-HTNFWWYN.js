// src/methods/definition-lists.ts
function definitionLists(md) {
  const { ruler } = md.block;
  const { fn: rule, alt } = ruler.__rules__.find(({ name }) => name === "deflist");
  ruler.at("deflist", (state, startLine, endLine, silent) => {
    const definition = startLine + (state.isEmpty(startLine + 1) ? 2 : 1);
    if (!silent && definition >= endLine) return false;
    return rule(state, startLine, endLine, silent);
  }, { alt });
  ruler.enable(["deflist"]);
}

export { definitionLists };
//# sourceMappingURL=chunk-HTNFWWYN.js.map
//# sourceMappingURL=chunk-HTNFWWYN.js.map