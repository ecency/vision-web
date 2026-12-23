import { describe, expect, it } from 'vitest'
import { markdown2Html } from './markdown-2-html'
import { simpleMarkdownToHTML } from './methods/simple-markdown-to-html.method'
import { getPostBodySummary as postBodySummary } from './post-body-summary'

// Work that grows with the square of the body blocks the server for everybody. These bodies took
// seconds each. The limit is far above what they need now, so a slow CI runner stays below it.
const LIMIT_MS = 2_000
const fill = (part: string, size = 63_000) => part.repeat(Math.floor(size / part.length))

function timed(render: () => string): { html: string; ms: number } {
  const start = performance.now()
  const html = render()
  return { html, ms: performance.now() - start }
}

describe('bodies that used to take seconds', () => {
  it.each(['*a **b ', '_a __b ', '**a ', '~~a ', '==% ', '++? ', ']^[ '])(
    'marks that are never closed: %j',
    (part) => {
      const body = fill(part)
      for (const render of [
        () => markdown2Html(body),
        () => postBodySummary(body),
        () => simpleMarkdownToHTML(body)
      ]) {
        expect(timed(render).ms).toBeLessThan(LIMIT_MS)
      }
      expect(markdown2Html(body).length).toBeGreaterThan(body.length / 2)
    },
    60_000
  )

  it.each(['@alice\n', '#photo\n', '/@alice/post\n'])(
    'one name or address per line: %j',
    (part) => {
      const body = fill(part)
      const { html, ms } = timed(() => markdown2Html(body))
      expect(ms).toBeLessThan(LIMIT_MS)
      expect(html.match(/<a /g)?.length).toBe(Math.floor(63_000 / part.length))
    },
    60_000
  )
})

describe('honest bodies', () => {
  it('a mark that is never closed leaves the others alone', () => {
    const body = `${'*open '.repeat(300)}\n\n**bold** ~~gone~~ and *this*`
    const html = markdown2Html(body)
    for (const tag of ['strong', 'del', 'em']) expect(html).toContain(`<${tag}>`)
  })

  it('a long list of names keeps its order and its line breaks', () => {
    const names = Array.from({ length: 500 }, (_, i) => `user${i}`)
    const html = markdown2Html(names.map((n) => `@${n} says hi`).join('\n'))
    const text = html.replace(/<br ?\/?>/g, '\n').replace(/<[^>]*>/g, '')
    expect(text.trim().split(/\n+/).map((l) => l.trim())).toEqual(names.map((n) => `@${n} says hi`))
  })
})
