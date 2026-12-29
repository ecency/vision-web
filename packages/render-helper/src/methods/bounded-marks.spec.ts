import { Remarkable } from 'remarkable'
import { describe, expect, it } from 'vitest'
import { createParser } from '../consts/dom-parser.const'
import { boundedMarks } from './bounded-marks'
import { markdownToHTML } from './markdown-to-html.method'
import { sanitizeHtml } from './sanitize-html.method'

const render = (body: string, limit?: number) => {
  const md = new Remarkable({ html: true }).use(boundedMarks, limit)
  md.core.ruler.enable(['abbr'])
  md.block.ruler.enable(['footnote'])
  return md.render(body).trim()
}

describe('the limit for marks without their other half', () => {
  const LINK = '<a href="/b">b</a>'

  it.each([
    ['a mark', '*a [b](/b)'],
    ['brackets', '[a] [b](/b)'],
    ['an address', '[a](/a c [b](/b)'],
    ['code', '`a [b](/b)'],
    ['a tag', 'a <c="d [b](/b)'],
    ['a tag with a quote', 'a <c d="e [b](/b)'],
    ['a declaration', 'a <!C d [b](/b)']
  ])('leaves the rest as typed once it is reached: %s', (_, body) => {
    expect(render(body)).toContain(LINK)
    expect(render(body, 0)).not.toContain(LINK)
    expect(render(body, 0)).toContain('[b](/b)')
  })

  it('counts a note besides its brackets', () => {
    const body = `[^1]: c\n\n[^d ${'e'.repeat(800)} [b](/b)`
    expect(render(body, 150)).toContain(LINK)
    expect(render(body, 75)).not.toContain(LINK)
  })

  it.each([
    ['links and pictures', '![a](/a) [b](/b)'],
    ['signs that open nothing', 'a! b < c <3 d</ [b](/b)'],
    ['marks, code and tags that end', '*a* `c` <i>d</i> [b](/b)']
  ])('counts nothing for %s', (_, body) => {
    expect(render(body, 0)).toContain(LINK)
  })

  it('is of one render', () => {
    const md = new Remarkable().use(boundedMarks, 0)
    expect(md.render('[a] [b](/b)')).not.toContain(LINK)
    expect(md.render('[b](/b)')).toContain(LINK)
  })

  it.each([
    ['address', '[a]: /long-address\n\n', '[a]', '<a href'],
    ['title', '[a]: /b "a long title"\n\n', '[a]', '<a href'],
    ['picture', '[a]: /long-address\n\n', '![a]', '<img src'],
    ['abbreviation', '*[a]: a long title\n\n', 'a', '<abbr title']
  ])('counts what is copied from a definition: %s', (_, definition, use, tag) => {
    const count = (limit?: number) => render(`${definition}${use}, ${use}, ${use}`, limit).split(tag).length - 1
    expect(count()).toBe(3)
    expect(count(0)).toBe(1)
    expect(render(`${definition}${use}, ${use}, ${use}`, 0)).toContain(`, ${use}, ${use}</p>`)
  })

  it('keeps every abbreviation where it was', () => {
    const lines = Array.from({ length: 50 }, (_, i) => `HTML ${i} *and* CSS`).join('\n')
    const html = render(`*[HTML]: Markup\n*[CSS]: Styles\n\n${lines}`)
    const shown = lines
      .replace(/HTML/g, '<abbr title="Markup">HTML</abbr>')
      .replace(/CSS/g, '<abbr title="Styles">CSS</abbr>')
      .replace(/\*and\*/g, '<em>and</em>')
    expect(html).toBe(`<p>${shown}</p>`)
  })
})

describe('tags', () => {
  it.each(['=', '/ d', '1'])('leaves a document with too many of them that end in %s to the caller', (end) => {
    const html = `<body><a b="c" ${end} <i d="e" ${end} <b>f</b></body>`
    const text = (limit: number) => createParser(limit).parseFromString(html, 'text/html').documentElement?.textContent
    expect(text(2 * html.length)).toContain('f')
    expect(() => text(html.length)).toThrow('without an end')
  })

  it('keeps a limited number of words in one', () => {
    const words = (n: number) => 'x '.repeat(n)
    expect(sanitizeHtml(`<a ${words(90)}href="https://e.com">b</a>`)).toBe('<a href="https://e.com">b</a>')
    expect(sanitizeHtml(`<a ${words(300)}href="https://e.com">b</a>`)).toBe('<a>b</a>')
    const title = words(300).trim()
    expect(sanitizeHtml(`<a title="${title}" href="https://e.com">b</a>`)).toBe(`<a title="${title}" href="https://e.com">b</a>`)
    expect(sanitizeHtml(`<a ${words(300)} onclick="c">b</a>`)).toBe('<a>b</a>')
    expect(sanitizeHtml(`<style ${words(300)}>p{}</style>b`)).toBe(sanitizeHtml('<style>p{}</style>b'))
  })

  it('keeps nothing of one that is longer still, when the render has added something to it', () => {
    const html = `<a data-rh="n" href="https://e.com" ${'x="" '.repeat(300)}rel="nofollow">b</a>`
    expect(sanitizeHtml(html, { renderNonce: 'n' })).toBe('<a>b</a>')
  })

  describe.each([3, 120, 300])('with %i attributes of its author', (count) => {
    const attributes = Array.from({ length: count }, (_, i) => `a${i}="b"`).join(' ')
    const render = (html: string) => markdownToHTML(`<div>${html}</div>`, false)

    it('has the sandbox of a player', () => {
      const html = render(`<iframe src="https://open.spotify.com/embed/track/abc" ${attributes}></iframe>`)
      expect(html).toContain('src="https://open.spotify.com/embed/track/abc"')
      expect(html).toContain('sandbox="')
    })

    it('has the rel of a link', () => {
      const html = render(`<a data-rh="c" href="https://e.example/" ${attributes}>b</a>`)
      expect(html).toContain('href="https://e.example/"')
      expect(html).toMatch(/<a [^>]*rel="nofollow ugc noopener"/)
    })
  })
})

it('shows each of many pictures in one paragraph, in order', () => {
  const names = Array.from({ length: 250 }, (_, i) => `https://e.example/${i}.png`)
  const html = markdownToHTML(names.map((name) => `![](${name})`).join('\n'), false)
  expect(html.match(/<picture>.*?<img [^>]*>\s*<\/picture>/g)).toHaveLength(names.length)
  expect(html.replace(/<picture>.*?<\/picture>/g, 'x').replace(/\s|<\/?p[^>]*>/g, '')).toBe(names.map(() => 'x').join('<br/>'))
})
