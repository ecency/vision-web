import { Remarkable } from 'remarkable'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { getPostBodySummary as postBodySummary } from '../post-body-summary'
import { definitionLists } from './definition-lists'
import { markdownToHTML } from './markdown-to-html.method'

const ruleOf = (md: any) => md.block.ruler.__rules__.find((r: { name: string }) => r.name === 'deflist')

/** What the rule answers for the same three lines when their block has `lines` lines. */
function isList(lines: number): boolean {
  const md = new Remarkable().use(definitionLists) as any
  const rule = ruleOf(md).fn
  let found = false
  md.block.ruler.before('blockquote', 'ask', (state: any, line: number, _end: number, silent: boolean) => {
    if (line === 0 && !silent) found = rule(state, 0, lines, false)
    return false
  })
  md.block.ruler.disable('deflist')
  md.render('term\n\n: text')
  return found
}

describe('definition lists', () => {
  afterEach(() => vi.restoreAllMocks())

  it('takes a definition only from the block its term is in', () => {
    expect([3, 2].map(isList)).toEqual([true, false])
  })

  it.each([
    ['on the next line', 'term\n: text'],
    ['after an empty line', 'term\n\n: text'],
    ['in a list', '- term\n  : text'],
    ['with two definitions', 'term\n: one\n: two'],
    ['with two terms', 'one\n: a\n\ntwo\n: b']
  ])('renders a list %s as the library does', (_name, body) => {
    const plain = new Remarkable() as any
    plain.block.ruler.enable(['deflist'])
    const html = new Remarkable().use(definitionLists).render(body)
    expect(html).toBe(plain.render(body))
    expect(html).toContain('<dl>')
  })

  it.each([
    ['posts', () => markdownToHTML('text', false)],
    ['summaries', () => postBodySummary('text', 100)]
  ])('are set up here for %s', (_name, render) => {
    const used: any[] = []
    const original = Remarkable.prototype.render
    vi.spyOn(Remarkable.prototype, 'render').mockImplementation(function (this: any, ...args: any[]) {
      used.push(ruleOf(this))
      return (original as any).apply(this, args)
    })
    render()
    expect(used).toHaveLength(1)
    expect(used[0].enabled).toBe(true)
    expect(used[0].fn).not.toBe(ruleOf(new Remarkable()).fn)
  })
})
