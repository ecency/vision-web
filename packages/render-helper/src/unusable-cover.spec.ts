import { describe, expect, it } from 'vitest'
import { getEntryCardImage, getEntryCardImageRawUrl, getEntryImageRawUrl, getEntryLcpImage } from './card-image'
import { catchPostImage } from './catch-post-image'
import { proxifyImageSrc } from './proxify-image-src'

const PICTURE = 'https://example.com/body.jpg'
const COVER = 'https://example.com/cover.jpg'

let n = 0
const entry = (json_metadata: unknown, body = `text\n\n![](${PICTURE})`) =>
  ({ author: 'cover', permlink: `c${n++}`, last_update: '2026-12-29', body, json_metadata }) as never

const covers = (json_metadata: unknown, body?: string) => ({
  shared: catchPostImage(entry(json_metadata, body), 600, 500, 'match'),
  fast: catchPostImage(entry(json_metadata, body), 600, 500, 'match', { fast: true }),
  card: getEntryCardImage(entry(json_metadata, body), 600, 500),
  cardRaw: getEntryCardImageRawUrl(entry(json_metadata, body)),
  raw: getEntryImageRawUrl(entry(json_metadata, body)),
  lcp: getEntryLcpImage(entry(json_metadata, body))
})
const showing = (url: string) => {
  const proxied = proxifyImageSrc(url, 600, 500)
  expect(proxied).not.toBe('')
  return { shared: proxied, fast: proxied, card: proxied, cardRaw: url, raw: url, lcp: { url, poster: false } }
}

describe('the cover of a post', () => {
  it.each([
    ['a word', { image: ['not a url'] }],
    ['a path', { image: ['/relative.jpg'] }],
    ['a string that is no address', { image: 'relative.jpg' }],
    ['an object', { image: [{ url: COVER }] }],
    ['an address that is too long', { image: [`https://example.com/${'a'.repeat(5000)}.jpg`] }],
    ['a thumbnail and a picture that are none', { thumbnails: ['x'], image: ['y'] }],
    ['metadata as text', JSON.stringify({ image: ['not a url'] })]
  ])('is the picture of its text when the metadata has %s', (_, metadata) => {
    expect(covers(metadata)).toEqual(showing(PICTURE))
  })

  it('is the one of the metadata when that is a picture', () => {
    expect(covers({ image: [COVER] })).toEqual(showing(COVER))
    expect(covers({ image: COVER })).toEqual(showing(COVER))
    expect(covers({ thumbnails: ['x'], image: [COVER] })).toEqual(showing(COVER))
  })

  it('is missing when neither has one', () => {
    expect(covers({ image: ['not a url'] }, 'text')).toEqual(
      { shared: null, fast: null, card: null, cardRaw: null, raw: null, lcp: null }
    )
  })
})
