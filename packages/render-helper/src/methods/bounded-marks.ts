import type { Remarkable } from 'remarkable'

type Token = { type: string; href?: string; src?: string; title?: string; children?: Token[] }
type Env = { abbreviations?: object }
type InlineState = {
  env: Env
  src: string
  pos: number
  tokens: Token[]
  linkLevel: number
  isInLabel: boolean
}
type InlineRule = (state: InlineState, silent?: boolean) => boolean
type RuleList<T> = { __rules__: Array<{ name: string; fn: T }>; at: (name: string, fn: T) => void }
type CoreRule = (state: { env: Env; tokens: Token[] }) => unknown
type Parser = {
  core: { ruler: RuleList<CoreRule> }
  inline: { skipToken: (state: InlineState) => void; ruler: RuleList<InlineRule> }
}

// The rules that look for the other half of a mark, and the characters they start at.
const READS_ON: Record<string, string> = {
  emphasis: '*_',
  del: '~',
  mark: '=',
  ins: '+',
  footnote_inline: '^',
  links: '[!',
  footnote_ref: '[',
  backticks: '`',
  htmltag: '<'
}

// What one render may spend on marks that turn out not to be closed, in steps of the parser. No
// ordinary post comes near it.
const MAX_WASTED_STEPS = 2_000_000

// Characters that count as one step.
const CHARS_PER_STEP = 16

// Steps for a character taken from a definition.
const STEPS_PER_COPIED_CHAR = 8

// And for a picture.
const STEPS_PER_COPIED_PICTURE = 1_000

// Inline notes (`^[a]`) of one render.
const MAX_INLINE_NOTES = 1_000

// Uses of notes (`[^1]`) of one render.
const MAX_NOTE_USES = 2_000

// How deep one mark may stand in another, as the library has it.
const MAX_NESTING = 20

/** The characters from `pos` on that the rule has looked at, besides its steps. */
function charsReadFrom(name: string, { src, isInLabel }: InlineState, pos: number, labelEnd: number): number {
  const rest = src.length - pos
  if (name === 'footnote_ref') return src[pos + 1] === '^' ? rest : 0
  if (name === 'links') {
    if (isInLabel || src[src[pos] === '!' ? pos + 1 : pos] !== '[') return 0
    if (src.startsWith('](<', labelEnd)) return rest * 4
    return src.startsWith('](', labelEnd) ? rest : labelEnd - pos
  }
  if (name !== 'htmltag') return 0
  if (src[pos + 1] === '!' || src[pos + 1] === '?') return rest
  if (!/[a-z]/i.test(src[pos + 1] ?? '')) return 0
  // A tag ends before the next one, unless that is within quotes.
  const stop = /[<>"']/g
  stop.lastIndex = pos + 1
  const end = stop.exec(src)
  return !end || end[0] === '"' || end[0] === "'" ? rest : end.index - pos
}

/**
 * Bounds the search for the other half of a mark and the use of definitions. Once a render has reached
 * the limit, further marks are left as the text they are.
 */
export function boundedMarks(md: Remarkable, maxWastedSteps = MAX_WASTED_STEPS): void {
  const { core, inline } = md as unknown as Parser
  // By the `env`, one per render.
  const wasted = new WeakMap<object, number>()
  const notes = new WeakMap<object, number>()
  const uses = new WeakMap<object, number>()
  let steps = 0
  let lastEnd = 0

  const isSpent = (env: object) => (wasted.get(env) ?? 0) > maxWastedSteps
  const waste = (env: object, cost: number) => void wasted.set(env, (wasted.get(env) ?? 0) + cost)

  const skipToken = inline.skipToken
  inline.skipToken = function (state) {
    steps++
    skipToken.call(this, state)
    lastEnd = state.pos
  }

  for (const { name, fn } of [...inline.ruler.__rules__]) {
    const starts = READS_ON[name]
    if (!starts) continue
    inline.ruler.at(name, (state, silent) => {
      const { env, src, pos, tokens } = state
      if (!starts.includes(src[pos]) || isSpent(env) || state.linkLevel >= MAX_NESTING) return false
      const isNote = name === 'footnote_inline'
      const noted = isNote ? (notes.get(env) ?? 0) : 0
      if (noted >= MAX_INLINE_NOTES) return false
      if (name === 'footnote_ref' && (uses.get(env) ?? 0) >= MAX_NOTE_USES) return false

      const before = steps
      const count = tokens.length
      lastEnd = src[pos] === '!' ? pos + 2 : pos + 1
      const found = fn(state, silent)
      if (name === 'backticks') {
        // Without its other half the mark itself is taken as text.
        let end = pos
        while (src[end] === '`') end++
        if (state.pos === end) waste(env, (src.length - end) / CHARS_PER_STEP)
      } else if (!found) {
        waste(env, steps - before + charsReadFrom(name, state, pos, lastEnd) / CHARS_PER_STEP)
      } else if (!silent) {
        if (isNote) notes.set(env, noted + 1)
        if (name === 'footnote_ref') uses.set(env, (uses.get(env) ?? 0) + 1)
        // Text before the link comes first.
        const link = tokens[count]?.type === 'text' ? tokens[count + 1] : tokens[count]
        const length = (link?.href ?? link?.src ?? '').length + (link?.title ?? '').length
        const copied = name === 'links' ? length - (state.pos - pos) : 0
        if (copied > 0) waste(env, copied * STEPS_PER_COPIED_CHAR + (link.src ? STEPS_PER_COPIED_PICTURE : 0))
      }
      return found
    })
  }

  const { fn: abbreviations } = core.ruler.__rules__.find(({ name }) => name === 'abbr2')!
  core.ruler.at('abbr2', ({ env, tokens }) => {
    if (!env.abbreviations) return
    for (const block of tokens) {
      if (!block.children) continue
      const children: Token[] = []
      for (const token of block.children) {
        // One by one, so that the limit can end it at any of them.
        const single: Token = { type: 'inline', children: [token] }
        if (!isSpent(env)) abbreviations({ env, tokens: [single] })
        let isOpen = false
        for (const part of single.children!) {
          if (part.type === 'abbr_open') {
            isOpen = !isSpent(env)
            if (isOpen) waste(env, part.title!.length * STEPS_PER_COPIED_CHAR)
          }
          if (isOpen || !part.type.startsWith('abbr_')) children.push(part)
        }
      }
      block.children = children
    }
  })
}
