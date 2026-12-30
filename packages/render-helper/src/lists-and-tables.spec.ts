import { describe, expect, it } from 'vitest'
import { markdown2Html } from './markdown-2-html'
import { simpleMarkdownToHTML } from './methods/simple-markdown-to-html.method'

let n = 0
const render = (body: string, forApp = false) =>
  markdown2Html({ author: 'lists', permlink: `l${n++}`, last_update: '2026-12-29', body } as never, forApp, false)

// Every way a body becomes HTML: the web, the app, markup that has to be
// repaired first, and chat messages and drafts.
const WAYS: Array<[string, (body: string) => string]> = [
  ['web', (body) => render(body)],
  ['app', (body) => render(body, true)],
  ['repaired markup', (body) => render(`${body}\n\n<div><b></div>`)],
  ['simple', simpleMarkdownToHTML]
]
const IMAGE = '![](https://images.ecency.com/DQmXYZ/a.png)'

describe.each(WAYS)('%s: a list', (_, html) => {
  it('goes on counting after what stands between two steps', () => {
    const out = html(`1. cut\n\n${IMAGE}\n\n2. mix\n\n${IMAGE}\n\n3. bake`)
    expect(out.match(/<ol[^>]*>/g)).toEqual(['<ol>', '<ol start="2">', '<ol start="3">'])
  })

  it.each(['x', '-1', '1.5', '2&quot; class=&quot;y', '99999999999'])('starts at one for start="%s"', (start) => {
    expect(html(`<ol start="${start}"><li>a</li></ol>`)).toContain('<ol><li>a</li></ol>')
  })

  it('has a start of its own only as an ordered one', () => {
    expect(html('<ul start="2"><li start="2">a</li></ul>')).toContain('<ul><li>a</li></ul>')
  })
})

describe.each(WAYS)('%s: a table', (_, html) => {
  it('keeps the alignment of its columns', () => {
    const out = html('| a | b | c | d |\n|:--|:-:|--:|---|\n| 1 | 2 | 3 | 4 |')
    expect(out.match(/<t[hd][ >][^<]*/g)).toEqual([
      '<th align="left">a', '<th align="center">b', '<th align="right">c', '<th>d',
      '<td align="left">1', '<td align="center">2', '<td align="right">3', '<td>4'
    ])
  })

  const cell = (attributes: string) =>
    /<td[^>]*>/.exec(html(`<table><tbody><tr><td ${attributes}>a</td></tr></tbody></table>`))?.[0]

  it.each([
    ['align="right"', '<td align="right">'],
    ['align="CENTER"', '<td align="center">'],
    ['style="color: red; text-align: right;"', '<td align="right">'],
    ['align="left" style="text-align: right"', '<td align="left">'],
    ['colspan="2" rowspan="100"', '<td colspan="2" rowspan="100">']
  ])('keeps %s', (written, tag) => {
    expect(cell(written)).toBe(tag)
  })

  it.each([
    'align="justify"',
    'align="center&quot; class=&quot;x"',
    'style="position: fixed"',
    'style="x-text-align: right"',
    'style="text-align: right url(x)"',
    'colspan="1" rowspan="1"',
    'colspan="0"',
    'colspan="101"',
    'colspan="2e1"',
    'rowspan="-2"',
    'rowspan="1000"'
  ])('has a plain cell for %s', (written) => {
    expect(cell(written)).toBe('<td>')
  })

  it('has these on cells only', () => {
    expect(html('<table align="right" colspan="2"><tbody><tr align="right" rowspan="2"><td>a</td></tr></tbody></table>'))
      .toContain('<table><tbody><tr><td>a</td></tr></tbody></table>')
    expect(html('<div align="right" style="text-align: right">a</div>')).toContain('<div>a</div>')
  })
})
