import type { Remarkable } from 'remarkable'

type BlockState = { isEmpty: (line: number) => boolean }
type BlockRule = (state: BlockState, startLine: number, endLine: number, silent?: boolean) => boolean
type BlockRuler = {
  __rules__: Array<{ name: string; fn: BlockRule; alt: string[] }>
  at: (name: string, fn: BlockRule, options: { alt: string[] }) => void
  enable: (names: string[]) => void
}

/**
 * Turns on definition lists: a term, and on the next line or after one empty line `: its definition`.
 * The definition has to stand in the block its term is in.
 */
export function definitionLists(md: Remarkable): void {
  const { ruler } = (md as unknown as { block: { ruler: BlockRuler } }).block
  const { fn: rule, alt } = ruler.__rules__.find(({ name }) => name === 'deflist')!
  ruler.at('deflist', (state, startLine, endLine, silent) => {
    const definition = startLine + (state.isEmpty(startLine + 1) ? 2 : 1)
    if (!silent && definition >= endLine) return false
    return rule(state, startLine, endLine, silent)
  }, { alt })
  ruler.enable(['deflist'])
}
