import { Remarkable } from 'remarkable'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { postBodySummary } from '../index'
import { markdownToHTML } from './markdown-to-html.method'
import { quotes } from './quotes'
import { simpleMarkdownToHTML } from './simple-markdown-to-html.method'

const ruleOf = (md: any) => md.block.ruler.__rules__.find((r: { name: string }) => r.name === 'blockquote')
const plain = () => new Remarkable()
const ours = () => new Remarkable().use(quotes)
const count = (text: string, part: string) => text.split(part).length - 1

describe('quotes', () => {
  afterEach(() => vi.restoreAllMocks())

  it('starts a line without the mark before the text', () => {
    const md = ours() as any
    const starts: number[] = []
    const { fn, alt } = md.block.ruler.__rules__.find((r: { name: string }) => r.name === 'hr')
    md.block.ruler.at('hr', (state: any, line: number, end: number, silent: boolean) => {
      if (state.tShift[line] < 0) starts.push(state.bMarks[line] + state.tShift[line])
      return fn(state, line, end, silent)
    }, { alt })
    md.render(`> a\n${'text\n'.repeat(1_000)}`)
    expect(starts).toHaveLength(1_000)
    expect(Math.max(...starts)).toBeLessThan(0)
  })

  it('reads a quote as one line once the limit is reached', () => {
    // The first quote ends two lines before the last line it looked at.
    const body = '> # a\nb\nc\n\n> d\n> e\n> f'
    const html = (limit: number) => new Remarkable().use(quotes as any, limit).render(body)
    expect(count(html(2), '<blockquote>')).toBe(2)
    expect(count(html(1), '<blockquote>')).toBe(4)
  })

  it('counts nothing for a quote that ends after its last line', () => {
    // An HTML block goes on to the next empty line, past the quote it is in.
    const body = '> # a\nb\nc\n\n> <div>\n- a\n- b\n- c\n\n> d\n> e'
    const html = new Remarkable({ html: true }).use(quotes as any, 1).render(body)
    expect(count(html, '<blockquote>')).toBe(4)
  })

  it.each([
    ['one line', '> a'],
    ['a line without the mark', '> a\nb\n\nc'],
    ['a quote in a quote', '> a\n> > b\nc\n> d'],
    ['a list in a quote', '> - a\n> - b\nc\n\n- > d\ne'],
    ['a title and code', '> # a\n> ```\n> b\n> ```\nc'],
    ['many quotes', '> a\nb\n\nc\n\n'.repeat(300)],
    ['a quote after many titles', '> # a\nb\n'.repeat(200) + '\n> c\n> d'],
    ['one very long quote', '> a\n'.repeat(5_000)]
  ])('renders %s as the library does', (_name, body) => {
    expect(ours().render(body)).toBe(plain().render(body))
  })

  it.each([
    ['posts', () => markdownToHTML('text', false)],
    ['summaries', () => postBodySummary('text', 100)],
    ['short texts', () => simpleMarkdownToHTML('text')]
  ])('are set up here for %s', (_name, render) => {
    const used: any[] = []
    const original = Remarkable.prototype.render
    vi.spyOn(Remarkable.prototype, 'render').mockImplementation(function (this: any, ...args: any[]) {
      used.push(ruleOf(this))
      return (original as any).apply(this, args)
    })
    render()
    expect(used).toHaveLength(1)
    expect(used[0].fn).not.toBe(ruleOf(plain()).fn)
  })
})
