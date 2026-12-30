import { describe, expect, it } from 'vitest'
import { markdown2Html } from './markdown-2-html'

let n = 0
const render = (body: string, forApp = false, parentDomain = 'ecency.com', options?: object) =>
  markdown2Html(
    { author: 'players', permlink: `p${n++}`, last_update: '2026-12-29', body } as never,
    forApp,
    false,
    parentDomain,
    undefined,
    options
  )

const attribute = (html: string, name: string) =>
  (new RegExp(`\\s${name}="([^"]*)"`).exec(html)?.[1] ?? '').replace(/&amp;/g, '&')
const pasted = (src: string, parentDomain?: string) =>
  attribute(render(`<iframe src="${src}"></iframe>`, false, parentDomain), 'src')

const ID = 'dQw4w9WgXcQ'
const PLAYER = `https://www.youtube.com/embed/${ID}`

describe('a YouTube link with a start time', () => {
  it.each([
    [`https://youtu.be/${ID}?t=90`, 90],
    [`https://www.youtube.com/watch?v=${ID}&t=1m30s`, 90],
    [`https://www.youtube.com/watch?v=${ID}&start=45`, 45]
  ])('%s plays from there', (href, start) => {
    expect(attribute(render(href), 'data-embed-src')).toBe(`${PLAYER}?autoplay=1&start=${start}`)
    expect(attribute(render(href, true), 'data-embed-src')).toBe(`${PLAYER}?autoplay=1&start=${start}`)
    // In an HTML block the address is still text when the video is found.
    expect(attribute(render(`<div>${href}</div>`), 'data-embed-src')).toBe(`${PLAYER}?autoplay=1&start=${start}`)
    const embedded = render(href, false, 'ecency.com', { embedVideosDirectly: true })
    expect(embedded).toContain(`src="${PLAYER}?start=${start}"`)
  })

  it.each([`https://youtu.be/${ID}`, `https://youtu.be/${ID}?t=0`, `https://youtu.be/${ID}?t=soon`])(
    '%s plays from the beginning',
    (href) => {
      expect(attribute(render(href), 'data-embed-src')).toBe(`${PLAYER}?autoplay=1`)
      expect(render(href, false, 'ecency.com', { embedVideosDirectly: true })).toContain(`src="${PLAYER}"`)
    }
  )
})

describe('a pasted YouTube player', () => {
  it.each([
    [`${PLAYER}?start=90`, `${PLAYER}?start=90`],
    [`${PLAYER}?rel=0&amp;start=90&amp;end=120&amp;autoplay=1`, `${PLAYER}?start=90&end=120`],
    [`//www.youtube.com/embed/${ID}?start=90`, `${PLAYER}?start=90`],
    [`https://www.youtube.com/shorts/${ID}?start=5`, `${PLAYER}?start=5`],
    [
      'https://www.youtube.com/embed/videoseries?list=PLabc_-123',
      'https://www.youtube.com/embed/videoseries?list=PLabc_-123'
    ],
    [`${PLAYER}?list=PLabc&amp;si=x`, `${PLAYER}?list=PLabc`],
    // Only a time and the name of a playlist.
    [`${PLAYER}?start=1e9&amp;end=-1`, PLAYER],
    [`${PLAYER}?list=PL%26autoplay%3D1`, PLAYER],
    [`${PLAYER}?origin=https://example.com&amp;autoplay=1`, PLAYER]
  ])('%s', (src, player) => {
    expect(pasted(src)).toBe(player)
  })
})

describe('an unlisted Vimeo video', () => {
  const HASH = '0a1b2c3d4e'
  const VIMEO = 'https://player.vimeo.com/video/123456789'

  it.each([
    [`https://vimeo.com/123456789/${HASH}`, `${VIMEO}?h=${HASH}`],
    ['https://vimeo.com/123456789/f0a1b2c3d4', `${VIMEO}?h=f0a1b2c3d4`],
    ['https://vimeo.com/123456789/1234567890', `${VIMEO}?h=1234567890`],
    [`https://vimeo.com/123456789/${HASH}?share=copy`, `${VIMEO}?h=${HASH}`],
    [`https://player.vimeo.com/video/123456789?h=${HASH}`, `${VIMEO}?h=${HASH}`],
    // A listed one has none.
    ['https://vimeo.com/123456789', VIMEO],
    ['https://vimeo.com/123456789/likes', VIMEO],
    ['https://vimeo.com/channels/staffpicks/123456789', VIMEO]
  ])('%s', (href, player) => {
    expect(attribute(render(href), 'src')).toBe(player)
  })

  it.each([
    [`${VIMEO}?h=${HASH}&amp;title=0`, `${VIMEO}?h=${HASH}`],
    [`${VIMEO}?title=0&amp;h=${HASH}#t=1`, `${VIMEO}?h=${HASH}`],
    [`${VIMEO}?h=x%26autoplay%3D1`, VIMEO],
    [`${VIMEO}?autoplay=1`, VIMEO]
  ])('pasted as %s', (src, player) => {
    expect(pasted(src)).toBe(player)
  })
})

describe('a Twitch player', () => {
  const TWITCH = 'https://player.twitch.tv/'

  it.each([
    [`${TWITCH}?channel=foo&amp;parent=www.example.com`, `${TWITCH}?channel=foo&parent=blog.test&autoplay=false`],
    [
      `${TWITCH}?parent=www.example.com&amp;channel=foo&amp;parent=example.org&amp;autoplay=true`,
      `${TWITCH}?parent=blog.test&channel=foo&autoplay=true`
    ],
    [`${TWITCH}?channel=foo`, `${TWITCH}?channel=foo&parent=blog.test&autoplay=false`],
    [TWITCH, `${TWITCH}?parent=blog.test&autoplay=false`]
  ])('pasted as %s names the site it is on', (src, player) => {
    expect(pasted(src, 'blog.test')).toBe(player)
  })

  it.each([
    'https://www.twitch.tv/somebody/clip/FunnyName-abc_123',
    'https://www.twitch.tv/directory/game/Chess',
    'https://www.twitch.tv/directory'
  ])('%s stays a link', (href) => {
    const html = render(href)
    expect(html).not.toContain('<iframe')
    expect(html).toContain(`<a href="${href}" class="markdown-external-link"`)
  })

  it.each([
    ['https://www.twitch.tv/somebody', '?channel=somebody'],
    ['https://www.twitch.tv/directoryfan?sr=a', '?channel=directoryfan'],
    ['https://www.twitch.tv/videos/123456789', '?video=123456789']
  ])('%s plays', (href, query) => {
    expect(attribute(render(href), 'src')).toBe(`${TWITCH}${query}&parent=ecency.com&autoplay=false`)
  })
})
