import { describe, expect, it } from 'vitest'
import { markdown2Html } from './markdown-2-html'

let n = 0
const render = (body: string, forApp = false) =>
  markdown2Html({ author: 'media', permlink: `m${n++}`, last_update: '2026-12-29', body } as never, forApp, false)

const MP4 = 'https://example.com/a.mp4?x=1&amp;y=2'
const OGG = 'https://example.com/a.ogg'
const HELD = 'preload="none" controls="controls"'

describe.each<[string, (body: string) => string]>([
  ['web', (body) => render(body)],
  ['app', (body) => render(body, true)],
  ['repaired markup', (body) => render(`${body}\n\n<div><b></div>`)]
])('%s: a player whose address is in a source', (_, html) => {
  it.each(['video', 'audio'])('plays the first one: %s', (tag) => {
    expect(html(`<${tag} controls><source src="${MP4}" type="${tag}/mp4"><source src="${OGG}"></${tag}>`))
      .toContain(`<${tag} src="${MP4}" ${HELD}></${tag}>`)
    expect(html(`<${tag} controls>\n<source src="${MP4}" type="${tag}/mp4" />\nNo player here.\n</${tag}>`))
      .toContain(`<${tag} src="${MP4}" ${HELD}>`)
  })

  it.each([
    ['<source src="https://example.com/a.ogg"><source src="https://example.com/a.MP3?x=1">', 'https://example.com/a.MP3?x=1'],
    ['<source src="https://example.com/a.webm" type="video/webm"><source src="https://example.com/a.mp4" type="video/mp4">', 'https://example.com/a.mp4'],
    ['<source src="https://example.com/a.webm"><source src="https://example.com/a.ogg">', 'https://example.com/a.webm']
  ])('plays the one that every browser can play: %s', (sources, src) => {
    expect(html(`<audio controls>${sources}</audio>`)).toContain(`<audio src="${src}" ${HELD}></audio>`)
  })

  it('passes over what is no address of a file', () => {
    expect(html(`<video><source src="/a.mp4"><source src="data:video/mp4;base64,AAAA"><source><source src="${OGG}"></video>`))
      .toContain(`<video src="${OGG}" ${HELD}></video>`)
    expect(html('<video controls><source src="javascript:a.mp4"></video>')).not.toMatch(/src=|javascript/)
  })

  it('keeps an address of its own', () => {
    expect(html(`<video src="${OGG}"><source src="${MP4}"></video>`)).toContain(`<video src="${OGG}" ${HELD}></video>`)
  })

  it('leaves a source outside of a player out', () => {
    expect(html(`<div><source src="${MP4}"></div>`)).not.toContain('example.com')
    expect(html(`<picture><source src="${MP4}" type="image/webp"></picture>`)).not.toContain('example.com')
  })
})

it.each([false, true])('a player goes by the type of a source whose address does not tell it (forApp %s)', (forApp) => {
  const html = render('<audio><source src="https://example.com/a" type="audio/ogg"><source src="https://example.com/b" type="audio/mpeg"></audio>', forApp)
  expect(html).toContain(`<audio src="https://example.com/b" ${HELD}></audio>`)
})

it.each(['', '\n\n<div><b></div>'])('takes the source every browser plays by its type, also in a text that needs a repair%s', (tail) => {
  const out = render(
    `<div><audio controls><source src="https://example.com/a" type="audio/ogg"><source src="https://example.com/b" type="audio/mpeg"></audio></div>${tail}`
  )
  expect(out).toContain('<audio src="https://example.com/b"')
  expect(out).not.toMatch(/type="audio/)
})
