import { describe, expect, it } from 'vitest'
import { markdown2Html } from './markdown-2-html'
import { simpleMarkdownToHTML } from './methods/simple-markdown-to-html.method'
import { getPostBodySummary as postBodySummary } from './post-body-summary'

// Work that grows with the square of the body blocks the server for everybody. These bodies took
// seconds each. Four times the text may take about four times as long (it was sixteen): that holds on
// a busy CI runner too, where a fixed limit does not. What is fast anyway is not compared.
const FAST_MS = 400
const fill = (part: string, size = 64_000) => part.repeat(Math.floor(size / part.length))

const timed = (render: () => string) => {
  const start = performance.now()
  render()
  return performance.now() - start
}

// A busy machine only ever adds time, so the shortest runs are compared, and measured again while
// they look too far apart.
function expectSteadyGrowth(render: (body: string) => string, part: string) {
  let long = Infinity
  let short = Infinity
  for (let round = 0; round < 8; round++) {
    long = Math.min(long, timed(() => render(fill(part))))
    if (long <= FAST_MS) return
    short = Math.min(short, timed(() => render(fill(part, 16_000))))
    if (round > 0 && long / short < 9) return
  }
  expect(long / short).toBeLessThan(9)
}

describe('bodies that used to take seconds', () => {
  it.each(['*a **b ', '_a __b ', '**a ', '~~a ', '==% ', '++? ', ']^[ '])(
    'marks that are never closed: %j',
    (part) => {
      const body = fill(part)
      for (const render of [
        (text: string) => markdown2Html(text),
        (text: string) => postBodySummary(text),
        (text: string) => simpleMarkdownToHTML(text)
      ]) {
        expectSteadyGrowth(render, part)
      }
      expect(markdown2Html(body).length).toBeGreaterThan(body.length / 2)
    },
    120_000
  )

  it.each(['@alice\n', '#photo\n', '/@alice/post\n'])(
    'one name or address per line: %j',
    (part) => {
      expectSteadyGrowth((text) => markdown2Html(text), part)
      const links = markdown2Html(fill(part)).match(/<a /g)
      expect(links?.length).toBe(Math.floor(64_000 / part.length))
    },
    120_000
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
    const lines = html
      .split(/<br ?\/?>/)
      .map((line) => Array.from(line.matchAll(/(?:^|>)([^<>]+)/g), (m) => m[1]).join('').trim())
    expect(lines).toEqual(names.map((n) => `@${n} says hi`))
  })
})
