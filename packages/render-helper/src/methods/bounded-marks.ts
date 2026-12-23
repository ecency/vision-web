import type { Remarkable } from 'remarkable'

type InlineState = { env?: object }
type InlineRule = (state: InlineState, silent?: boolean) => boolean
type InlineParser = {
  skipToken: (state: InlineState) => void
  ruler: { __rules__: Array<{ name: string; fn: InlineRule }>; at: (name: string, fn: InlineRule) => void }
}

// The rules that look for the other half of a mark: `*a*`, `~~a~~`, `==a==`, `++a++`, `^[a]`.
const PAIRED_MARKS = ['emphasis', 'del', 'mark', 'ins', 'footnote_inline']

// What one render may spend on marks that turn out not to be closed, in steps of the parser: less
// than a tenth of a second. 500 of them in a paragraph of 4,000 characters are still looked up.
const MAX_WASTED_STEPS = 2_000_000

// Inline notes (`^[a]`) of one render. The library copies the whole post once per note to list them at
// its end.
const MAX_INLINE_NOTES = 1_000

/**
 * Bounds the search for the closing half of a mark. A mark without one is searched to the end of its
 * paragraph, so a paragraph full of them takes time that grows with the square of its length. Once
 * a render has wasted that much, further marks are left as the text they are.
 */
export function boundedMarks(md: Remarkable): void {
  const parser = (md as unknown as { inline: InlineParser }).inline
  const wasted = new WeakMap<object, number>()
  const notes = new WeakMap<object, number>()
  let steps = 0

  const skipToken = parser.skipToken
  parser.skipToken = function (state) {
    steps++
    skipToken.call(this, state)
  }

  for (const { name, fn } of [...parser.ruler.__rules__]) {
    if (!PAIRED_MARKS.includes(name)) continue
    parser.ruler.at(name, (state, silent) => {
      // One `env` per render.
      const spent = state.env ? (wasted.get(state.env) ?? 0) : 0
      if (spent > MAX_WASTED_STEPS) return false
      const noted = name === 'footnote_inline' && state.env ? (notes.get(state.env) ?? 0) : 0
      if (noted >= MAX_INLINE_NOTES) return false
      const before = steps
      const found = fn(state, silent)
      if (state.env && !found && steps !== before) wasted.set(state.env, spent + steps - before)
      if (state.env && found && !silent && name === 'footnote_inline') notes.set(state.env, noted + 1)
      return found
    })
  }
}
