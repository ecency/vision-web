import { describe, expect, it } from 'vitest'
import { markdown2Html } from './markdown-2-html'

// Opening a page must not contact a host the post's author chose: third-party
// media loads only when the reader presses play.
const count = (html: string, attribute: string) => html.split(` ${attribute}="`).length - 1

describe.each([false, true])('third-party media in a rendered body (forApp %s)', (forApp) => {
  it.each([
    ['video', '<video src="https://media.example/a.mp4"></video>'],
    ['video with controls', '<video controls src="https://media.example/a.mp4"></video>'],
    ['video asking for a preload', '<video preload="auto" src="https://media.example/a.mp4" autoplay></video>'],
    ['audio', '<audio src="http://media.example/a.mp3"></audio>'],
    ['audio asking for metadata', '<audio preload="metadata" controls src="http://media.example/a.mp3"></audio>'],
    ['a look-alike host', '<audio preload="metadata" src="https://cdn.liketu.com.media.example/a.mp3"></audio>'],
  ])('waits for the reader: %s', (_name, body) => {
    const html = markdown2Html(body, forApp)
    expect(html).toContain('media.example/a.mp')
    expect(html).toContain(' preload="none"')
    expect(count(html, 'preload')).toBe(1)
    expect(count(html, 'controls')).toBe(1)
  })

  it('leaves the players render-helper itself writes as they were', () => {
    const audio = markdown2Html('[Listen](https://cdn.liketu.com/liketu/speak/a/b.webm)', forApp)
    expect(audio).toContain('preload="metadata"')
    const video = markdown2Html('<iframe src="https://ipfs.skatehive.app/ipfs/bafybeigdyrzt5sfp7udm7hu76uh7y26nf3efuylqabf3oclgtqy55fbzdi"></iframe>', forApp)
    expect(video).toContain('<video')
    expect(video).not.toContain('preload')
  })
})
