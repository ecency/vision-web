import { describe, expect, it } from 'vitest'
import { markdown2Html } from './markdown-2-html'

let n = 0
const render = (body: string, forApp = false) =>
  markdown2Html({ author: 'links', permlink: `l${n++}`, last_update: '2026-12-29', body } as never, forApp)

const link = (href: string, forApp = false) => render(`[text](${href})`, forApp)

const EXTERNAL = (href: string) =>
  `<a href="${href}" class="markdown-external-link" target="_blank" rel="nofollow ugc noopener">text</a>`

describe('community links', () => {
  it.each([
    ['https://ecency.com/c/hive-125125', '/created/hive-125125'],
    ['https://ecency.com/c/hive-125125/', '/created/hive-125125'],
    ['https://ecency.com/c/hive-125125/hot', '/hot/hive-125125'],
    ['https://peakd.com/c/hive-125125/payout', '/payout/hive-125125'],
    ['https://peakd.com/c/hive-125125/roles', '/roles/hive-125125'],
    // A list the community page does not have opens its newest posts.
    ['https://peakd.com/c/hive-125125/about', '/created/hive-125125'],
    ['https://peakd.com/c/hive-125125/members', '/created/hive-125125'],
    ['https://peakd.com/c/hive-125125/trending/', '/trending/hive-125125'],
    ['https://peakd.com/c/hive-125125/trending?sort=1', '/trending/hive-125125'],
    ['https://ecency.com/c/hive-125125//example.com', '/created/hive-125125'],
    ['https://ecency.com/c/hive-125125/\\example.com', '/created/hive-125125'],
    ['https://ecency.com/c/hive-125125/constructor', '/created/hive-125125']
  ])('%s opens %s', (href, target) => {
    expect(link(href)).toContain(`<a href="${target}" class="markdown-community-link">text</a>`)
  })

  it('names a known list in the app form too', () => {
    const html = link('https://ecency.com/c/hive-125125//example.com', true)
    expect(html).toContain('data-community="hive-125125"')
    expect(html).toContain('data-filter="created"')
  })
})

describe('a link to one comment', () => {
  it.each([
    'https://hive.blog/hive-1/@root/post-a#@alice/re-root-post-b',
    'https://peakd.com/@root/post-a#@alice/re-root-post-b',
    'https://hive.blog/hive-1/@root/post-a?sort=new#@alice/re-root-post-b',
    'https://ecency.com/ccc/root/post-a#@alice/re-root-post-b',
    '/hive-1/@root/post-a#@alice/re-root-post-b',
    '/@root/post-a#@alice/re-root-post-b'
  ])('%s opens the comment', (href) => {
    expect(link(href)).toContain('<a href="/@alice/re-root-post-b" class="markdown-post-link"')
  })

  it('names the comment in the app form', () => {
    const html = link('https://hive.blog/hive-1/@root/post-a#@alice/re-root-post-b', true)
    expect(html).toContain('data-author="alice"')
    expect(html).toContain('data-permlink="re-root-post-b"')
  })

  it('shows a bare address as the comment, as it does for a post', () => {
    const href = 'https://hive.blog/hive-1/@root/post-a#@alice/re-root-post-b'
    expect(render(href)).toContain(
      '<a href="/@alice/re-root-post-b" class="markdown-post-link" data-is-inline="true">@alice/re-root-post-b</a>'
    )
    // The same comment on another site as the text.
    expect(render(`[https://peakd.com/hive-1/@root/post-a#@alice/re-root-post-b](${href})`)).toContain(
      'data-is-inline="true"'
    )
  })

  it('opens the comment from a path in the text', () => {
    expect(render('see /hive-1/@root/post-a#@alice/re-root-post-b now')).toContain(
      '<a class="markdown-post-link" href="/@alice/re-root-post-b" data-is-inline="true">@alice/re-root-post-b</a>'
    )
    expect(render('see /@root/post-a#@alice/re-root-post-b now')).toContain(
      '<a class="markdown-post-link" href="/@alice/re-root-post-b" data-is-inline="true">@alice/re-root-post-b</a>'
    )
  })

  it('opens the comment from an address in an HTML block', () => {
    expect(render('<div>https://hive.blog/hive-1/@root/post-a#@alice/re-root-post-b</div>')).toContain(
      '<a class="markdown-post-link" href="/@alice/re-root-post-b"'
    )
  })

  it.each([
    'https://hive.blog/hive-1/@root/post-a#comments',
    'https://hive.blog/hive-1/@root/post-a#@alice',
    'https://hive.blog/hive-1/@root/post-a#@alice/Not_A_Permlink',
    'https://hive.blog/hive-1/@root/post-a#@x/re-root-post-b'
  ])('%s opens the post', (href) => {
    expect(link(href)).toContain('<a href="/@root/post-a" class="markdown-post-link"')
  })
})

describe('an address with a slash at the end', () => {
  it.each([
    ['https://peakd.com/@alice/', '/@alice', 'markdown-author-link'],
    ['https://ecency.com/@alice/', '/@alice', 'markdown-author-link'],
    ['/@alice/', '/@alice', 'markdown-author-link'],
    ['https://peakd.com/@Alice/', '/@alice', 'markdown-author-link'],
    ['https://ecency.com/@alice/wallet/', '/@alice/wallet', 'markdown-profile-link'],
    ['/@alice/wallet/', '/@alice/wallet', 'markdown-profile-link'],
    ['https://peakd.com/hive-1/@alice/my-post/', '/@alice/my-post', 'markdown-post-link'],
    ['https://peakd.com/@alice/my-post/', '/@alice/my-post', 'markdown-post-link'],
    ['/@alice/my-post/', '/@alice/my-post', 'markdown-post-link']
  ])('%s opens %s', (href, target, className) => {
    const html = link(href)
    expect(html).toContain(`<a href="${target}" class="${className}"`)
    expect(html).not.toContain('target=')
  })

  it('names the author in the app form', () => {
    expect(link('https://peakd.com/@alice/', true)).toContain(
      '<a class="markdown-author-link" data-author="alice">text</a>'
    )
  })

  it('shows a bare address as the name', () => {
    expect(render('https://peakd.com/@alice/')).toContain('<a href="/@alice" class="markdown-author-link">@alice</a>')
  })
})

describe('an address of a Hive site that names no post or account', () => {
  it.each([
    'https://peakd.com/hive-1/@alice/My-Post',
    'https://peakd.com/@alice/My-Post',
    'https://peakd.com/@alice/photo.jpg',
    'https://ecency.com/ccc/alice/My-Post',
    'https://peakd.com/@x',
  ])('%s is an external link', (href) => {
    expect(link(href)).toContain(EXTERNAL(href))
  })

  it('carries its address in the app form', () => {
    expect(link('https://peakd.com/hive-1/@alice/My-Post', true)).toContain(
      '<a class="markdown-external-link" data-href="https://peakd.com/hive-1/@alice/My-Post">text</a>'
    )
  })
})

describe('a link with a space or a line break at its end', () => {
  it.each(['\n', '  '])('opens the page it names', (end) => {
    expect(render(`<a href="/@alice/my-post${end}">text</a>`)).toContain('<a href="/@alice/my-post" class="markdown-post-link"')
    expect(render(`<a href="https://peakd.com/@alice/my-post${end}">text</a>`)).toContain('<a href="/@alice/my-post" class="markdown-post-link"')
    expect(render(`<a href="https://peakd.com/@alice/${end}">text</a>`)).toContain('href="/@alice"')
  })
})

describe('a page of the site that is neither a post nor a section', () => {
  const OWN = (href: string) => `<a href="${href}" class="markdown-profile-link">text</a>`

  it.each([
    'https://ecency.com/@alice/recap/2026',
    'https://www.ecency.com/@alice/recap/2026',
    'https://ecency.com/@alice/wallet/hive',
    'https://ecency.com/@alice/wallet/some/token',
    'https://ecency.com/hive-1/@alice/post-a/edit',
    '/@alice/recap/2026'
  ])('%s opens where the reader is', (href) => {
    expect(link(href)).toContain(OWN(href))
  })

  it.each([
    'https://peakd.com/@alice/recap/2026',
    'https://ecency.com.example.com/@alice/recap/2026',
    'https://ecency.com@example.com/@alice/recap/2026',
    'http://example.com/@alice/recap/2026'
  ])('%s is a page of another site', (href) => {
    expect(link(href)).toContain(EXTERNAL(href))
  })

  it.each(['//example.com/@alice/recap/2026', '/\\example.com/@alice/recap/2026', '/\t/example.com/@alice/recap/2026', '/&#9;/@peakd.com/a/b', '/&#13;/@hive.blog/a/b', '/&#10;/@peakd.com:81/a/b'])(
    '%j does not pass for one of ours',
    (href) => {
      const html = render(`<a href="${href}">text</a>`)
      expect(html).toContain('markdown-external-link')
      expect(html).toContain('rel="nofollow ugc noopener"')
    }
  )

  it('is left to the app, and to the site it is on when that has no such pages', () => {
    const href = 'https://ecency.com/@alice/recap/2026'
    expect(link(href, true)).toContain('markdown-external-link')
    const blog = markdown2Html(
      { author: 'links', permlink: 'blog', last_update: '2026-12-29', body: `[text](${href})` } as never,
      false, false, undefined, undefined, { externalProfileBase: 'https://ecency.com' } as never
    )
    expect(blog).toContain('markdown-external-link')
  })
})
