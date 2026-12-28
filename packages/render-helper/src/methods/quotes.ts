import type { Remarkable } from 'remarkable'

type BlockState = { env?: object; line: number; parentType: string; tShift: number[] }
type BlockRule = (state: BlockState, startLine: number, endLine: number, silent?: boolean) => boolean
type BlockParser = {
  tokenize: (state: BlockState, startLine: number, endLine: number) => void
  ruler: {
    __rules__: Array<{ name: string; fn: BlockRule; alt: string[] }>
    at: (name: string, fn: BlockRule, options: { alt: string[] }) => void
  }
}

// The lines that the quotes of one render may look ahead in all.
const MAX_LINES_AHEAD = 500_000

// Where a line starts that only continues a paragraph: before any text, so no rule finds a mark there.
const NO_START = -1e9

/**
 * Quotes (`> text`), whose lines may go on without the mark. Such a line continues the paragraph before it
 * and opens no block of its own.
 *
 * How far the quotes of one render look ahead is limited. After that, each further quote is one line.
 */
export function quotes(md: Remarkable, maxLinesAhead = MAX_LINES_AHEAD): void {
  const parser = (md as unknown as { block: BlockParser }).block
  const unused = new WeakMap<object, number>()
  const spent = (state: BlockState) => (state.env ? (unused.get(state.env) ?? 0) : 0)

  // The rule reads the inside of a quote with this, once it has found the last line.
  const tokenize = parser.tokenize
  parser.tokenize = function (state, startLine, endLine) {
    const quote = state.parentType === 'blockquote'
    if (quote) {
      for (let line = startLine; line < endLine; line++) {
        if (state.tShift[line] < 0) state.tShift[line] = NO_START
      }
    }
    tokenize.call(this, state, startLine, endLine)
    if (quote && state.env && state.line < endLine) unused.set(state.env, spent(state) + endLine - state.line)
  }

  const { fn: rule, alt } = parser.ruler.__rules__.find(({ name }) => name === 'blockquote')!
  parser.ruler.at('blockquote', (state, startLine, endLine, silent) =>
    rule(state, startLine, spent(state) > maxLinesAhead ? startLine + 1 : endLine, silent), { alt })
}
