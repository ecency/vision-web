import { describe, expect, it } from 'vitest'
import { DOMParser } from './consts'
import { getEntryImageRawUrl } from './card-image'
import { markdown2Html } from './markdown-2-html'
import { proxifyImageSrc } from './proxify-image-src'

let n = 0
const render = (body: string, forApp: boolean) =>
  markdown2Html({ author: 'text', permlink: `t${n++}`, last_update: '2026-12-29', body } as never, forApp, false)
const shown = (html: string) =>
  DOMParser.parseFromString(`<body>${html}</body>`, 'text/html').documentElement?.textContent?.trim()

describe.each([false, true])('text about markup (forApp %s)', (forApp) => {
  // The body, and what its author means readers to see.
  it.each([
    ['Write &amp;lt;div&amp;gt; here', 'Write &lt;div&gt; here'],
    ['The sign &amp;amp; is an &amp;', 'The sign &amp; is an &'],
    ['&amp;copy; and &amp;#169; are ©', '&copy; and &#169; are ©'],
    ['`&lt;b&gt;` or &lt;b&gt;', '&lt;b&gt; or <b>'],
    ['Q&A, AT&T & a&b;', 'Q&A, AT&T & a&b;']
  ])('is the same beside a mention, a tag or a link: %s', (body, text) => {
    expect(shown(render(body, forApp))).toBe(text)
    expect(shown(render(`${body} @alice`, forApp))).toBe(`${text} @alice`)
    expect(shown(render(`#hive ${body}`, forApp))).toBe(`#hive ${text}`)
    expect(shown(render(`@alice #hive ${body} @bob`, forApp))).toBe(`@alice #hive ${text} @bob`)
    expect(shown(render(`/@alice/my-post ${body}`, forApp))).toBe(`@alice/my-post ${text}`)
    expect(shown(render(`${body} https://example.com/a.png`, forApp))).toBe(text)
  })

  it('has its mentions and tags where they were', () => {
    const linked = forApp ? 'markdown-tag-link' : 'er-tag-link'
    expect(render('\\>#hive', forApp)).toContain(linked)
    expect(render('&amp;gt;#hive @alice', forApp)).not.toContain(linked)
    expect(shown(render('a &@alice', forApp))).toBe('a &@alice')
    expect(render('a &@alice', forApp)).toContain(forApp ? 'data-author="alice"' : 'href="/@alice"')
  })

  it.each([
    ['https://example.com/a.png?a=1&b=2', 'https://example.com/a.png?a=1&b=2'],
    ['https://example.com/a.png?a=1&amp;b=2', 'https://example.com/a.png?a=1&b=2'],
    ['https://example.com/a&b.png', 'https://example.com/a&b.png']
  ])('leaves the address of a picture as it is: %s', (address, url) => {
    const src = proxifyImageSrc(url, 0, 0, 'match', { forceProxy: true }).replace(/&/g, '&amp;')
    expect(getEntryImageRawUrl(address)).toBe(url)
    // In a block of HTML the address is still text when the picture is found.
    for (const body of [address, `see ${address} by @alice`, `<div>see ${address} by @alice</div>`]) {
      expect(render(body, forApp)).toContain(`src="${src}"`)
    }
  })

  it('leaves an escape that is a part of the address in it', () => {
    const proxied = proxifyImageSrc('https://example.com/a.png', 0, 0, 'match', { forceProxy: true })
    const kept = `${proxied.split('?')[0]}.png?x=`
    expect(render(`<div>${kept}&amp;lt;b @alice</div>`, forApp)).toContain(` src="${kept}&amp;lt;b"`)
  })

  it('leaves out of the address what follows it', () => {
    const html = render('<div>https://example.com/a.png?a=1&b=2&lt;x&gt; & @alice</div>', forApp)
    expect(html).toContain(`src="${proxifyImageSrc('https://example.com/a.png?a=1&b=2', 0, 0, 'match', { forceProxy: true }).replace(/&/g, '&amp;')}"`)
    expect(shown(html)).toBe('<x> & @alice')
  })
})
