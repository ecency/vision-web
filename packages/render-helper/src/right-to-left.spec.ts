import { describe, expect, it } from 'vitest'
import { markdown2Html } from './markdown-2-html'

let n = 0
const render = (body: string, forApp = false) =>
  markdown2Html({ author: 'rtl', permlink: `r${n++}`, last_update: '2026-12-29', body } as never, forApp, false)

const AR = 'كيف تبدأ في Hive؟'
const HE = 'שלום עולם'
const FA = 'یک پست فارسی'

const WAYS: Array<[string, (body: string) => string]> = [
  ['web', (body) => render(body)],
  ['app', (body) => render(body, true)],
  ['repaired markup', (body) => render(`${body}\n\n<div><b></div>`)]
]

describe.each(WAYS)('%s: a text that runs from right to left', (_, html) => {
  it.each([AR, HE, FA])('in a heading: %s', (text) => {
    for (let level = 1; level <= 6; level++) {
      expect(html(`${'#'.repeat(level)} ${text}`)).toContain(`<h${level} dir="rtl">${text}</h${level}>`)
    }
  })

  it('in a list, with the bullets and numbers on its side', () => {
    const items = `<li>${AR}</li>\n<li>${HE}</li>`
    expect(html(`- ${AR}\n- ${HE}`)).toContain(`<ul dir="rtl">\n${items}\n</ul>`)
    expect(html(`2. ${AR}\n3. ${HE}`)).toContain(`<ol start="2" dir="rtl">\n${items}\n</ol>`)
  })

  it('in a table, with its columns from the right', () => {
    const out = html(`| ${HE} | Hive |\n|---|---|\n| ${AR} | 12 |`)
    expect(out.match(/<(?:table|th|td)[ >][^<]*/g)?.map((tag) => tag.trim())).toEqual([
      '<table dir="rtl">', `<th>${HE}`, '<th dir="ltr">Hive', `<td>${AR}`, '<td>12'
    ])
  })

  it('in a quote', () => {
    expect(html(`> ${AR}`)).toContain(`<blockquote dir="rtl">\n<p dir="auto">${AR}</p>\n</blockquote>`)
  })

  it('starts at its first letter', () => {
    expect(html(`## 1. 🎉 «${AR}»`)).toContain('<h2 dir="rtl">')
    expect(html(`## &quot;${AR}&quot;`)).toContain('<h2 dir="rtl">')
    expect(html(`## **${AR}**`)).toContain('<h2 dir="rtl">')
    expect(html('## \u200fHive')).toContain('<h2 dir="rtl">')
    expect(html(`## Hive: ${AR}`)).toContain('<h2>')
    expect(html(`## \u200e${AR}`)).toContain('<h2>')
    expect(html(`<h2><style>a</style>${AR}</h2>`)).toContain('<h2 dir="rtl">')
    // Its own first letter, not the one of what follows it.
    expect(html(`## 1\n\n## ${AR}`)).toContain('<h2>1</h2>')
  })

  it('beside one that runs from left to right', () => {
    expect(html(`- ${AR}\n- Hive.`)).toContain('<li dir="ltr">Hive.</li>')
    expect(html(`- Hive.\n- ${AR}`)).toContain(`<ul>\n<li>Hive.</li>\n<li dir="rtl">${AR}</li>`)
    expect(html(`> ${AR}\n>\n> ## Hive`)).toContain('<h2 dir="ltr">Hive</h2>')
    expect(html(`- ${AR}\n  - Hive`)).toContain('<ul dir="ltr">\n<li>Hive</li>')
    // The paragraphs of an item have a direction of their own.
    expect(html(`- Hive.\n\n- ${AR}`)).toContain(`<ul>\n<li><p dir="auto">Hive.</p></li>\n<li><p dir="auto">${AR}</p></li>`)
  })

  it('leaves code in it from left to right', () => {
    expect(html(`- ${AR}\n\n  \`\`\`\n  npm test\n  \`\`\``)).toContain('<pre dir="ltr">')
    expect(html(`${AR}\n\n\`\`\`\n# ${AR}\n\`\`\``)).toContain('<pre><code>')
  })

  it('keeps the direction the author gave a heading', () => {
    expect(html(`<h2 dir="ltr">${AR}</h2>`)).toContain(`<h2 dir="ltr">${AR}</h2>`)
    expect(html('<h2 dir="rtl">Hive</h2>')).toContain('<h2 dir="rtl">Hive</h2>')
    // What older posts centre their text with.
    expect(html(`<h2 dir="center">${AR}</h2>`)).toContain(`<h2 dir="center">${AR}</h2>`)
  })
})

describe.each(WAYS)('%s: a text that runs from left to right', (_, html) => {
  it('has no direction written on it', () => {
    const out = html('# a\n\n- b\n  1. c\n\n> d\n\n| e | 1 |\n|---|---|\n| f | 🎉 |\n\n```\ng\n```\n\n## 1\n\n- 🎉')
    expect(out.match(/<[^p][^>]*\sdir=[^>]*>/g)).toBeNull()
  })

  it('takes none from a list or a table of the author', () => {
    const plain = '<ul><li>a</li></ul>\n<table><tbody><tr><td>b</td></tr></tbody></table>'
    expect(html(plain.replace(/<(ul|li|table|td)>/g, '<$1 dir="rtl">')).trim()).toContain(plain)
  })
})
