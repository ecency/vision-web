import { describe, expect, it } from 'vitest'
import {
  getThreeSpeakVideoId,
  getThreeSpeakWatchApiUrl,
  pickThreeSpeakThumbnail,
  readThreeSpeakThumbnail
} from './three-speak'

// #2232: a 3Speak video linked as a bare player address has no thumbnail in the body; the web and the native port
// share these helpers to find one (json_metadata first, then 3Speak's watch API).
describe('getThreeSpeakVideoId', () => {
  it('reads author/permlink from the player addresses render-helper writes and authors paste', () => {
    expect(getThreeSpeakVideoId('https://play.3speak.tv/watch?v=spike-user/abcdefgh&mode=iframe')).toBe('spike-user/abcdefgh')
    expect(getThreeSpeakVideoId('https://play.3speak.tv/embed?v=spike-user/abc_DEF-1')).toBe('spike-user/abc_DEF-1')
    expect(getThreeSpeakVideoId('https://play.3speak.tv/watch?mode=iframe&v=a.b-c/xyz')).toBe('a.b-c/xyz')
  })

  it('takes the ids render-helper writes from what authors paste: a trailing slash, capitals, short names', () => {
    expect(getThreeSpeakVideoId('https://play.3speak.tv/watch?v=alice/abc/&mode=iframe')).toBe('alice/abc')
    expect(getThreeSpeakVideoId('https://play.3speak.tv/watch?v=Alice/ABC&mode=iframe')).toBe('Alice/ABC')
    expect(getThreeSpeakVideoId('https://play.3speak.tv/watch?v=ab/x1&mode=iframe')).toBe('ab/x1')
  })

  it('refuses other hosts, paths and malformed ids', () => {
    expect(getThreeSpeakVideoId('https://play.3speak.tv.evil.example/watch?v=spike-user/abc')).toBeNull()
    expect(getThreeSpeakVideoId('http://play.3speak.tv/watch?v=spike-user/abc')).toBeNull()
    expect(getThreeSpeakVideoId('https://play.3speak.tv/shorts?v=spike-user/abc')).toBeNull()
    expect(getThreeSpeakVideoId('https://play.3speak.tv/watch?v=spike-user')).toBeNull()
    expect(getThreeSpeakVideoId('https://play.3speak.tv/watch?v=spike-user/abc/def')).toBeNull()
    expect(getThreeSpeakVideoId('https://play.3speak.tv/watch?v=Spike%20User/abc')).toBeNull()
    expect(getThreeSpeakVideoId('https://play.3speak.tv/watch?v=spike-user/a%3Fb')).toBeNull()
    expect(getThreeSpeakVideoId('not a url')).toBeNull()
    expect(getThreeSpeakVideoId('')).toBeNull()
  })
})

describe('pickThreeSpeakThumbnail', () => {
  const src = 'https://play.3speak.tv/watch?v=spike-user/abcdefgh&mode=iframe'

  it('prefers an image naming the permlink, then a 3Speak CDN image, then the first image', () => {
    expect(pickThreeSpeakThumbnail(['https://i.example/a.png', 'https://i.example/abcdefgh.png'], src)).toBe('https://i.example/abcdefgh.png')
    expect(pickThreeSpeakThumbnail(['https://i.example/a.png', 'https://img.3speak.tv/x/post.png'], src)).toBe('https://img.3speak.tv/x/post.png')
    expect(pickThreeSpeakThumbnail(['https://i.example/a.png', 'https://i.example/b.png'], src)).toBe('https://i.example/a.png')
  })

  it('ignores what is not a list of absolute http(s) addresses', () => {
    expect(pickThreeSpeakThumbnail('https://i.example/a.png', src)).toBeUndefined()
    expect(pickThreeSpeakThumbnail(undefined, src)).toBeUndefined()
    expect(pickThreeSpeakThumbnail([], src)).toBeUndefined()
    expect(pickThreeSpeakThumbnail([42, 'javascript:alert(1)', '/relative.png'], src)).toBeUndefined()
    expect(pickThreeSpeakThumbnail([42, ' https://i.example/a.png'], src)).toBe('https://i.example/a.png')
  })
})

describe('getThreeSpeakWatchApiUrl', () => {
  it('asks the watch API for the video, in its info form', () => {
    // the full answer gives an embed video's stored thumbnail as is (ipfs:// or a bare CID); info=true turns every
    // one into an https address
    expect(getThreeSpeakWatchApiUrl('spike-user/abcdefgh')).toBe('https://play.3speak.tv/api/watch?v=spike-user%2Fabcdefgh&info=true')
  })
})

describe('readThreeSpeakThumbnail', () => {
  it('reads an https thumbnail from the watch API answer', () => {
    expect(readThreeSpeakThumbnail({ success: true, thumbnail: 'https://images.3speak.tv/images/1-ab.webp' })).toBe('https://images.3speak.tv/images/1-ab.webp')
  })

  it('returns null for anything else', () => {
    expect(readThreeSpeakThumbnail(null)).toBeNull()
    expect(readThreeSpeakThumbnail('https://images.3speak.tv/x.webp')).toBeNull()
    expect(readThreeSpeakThumbnail({ thumbnail: null })).toBeNull()
    expect(readThreeSpeakThumbnail({ thumbnail: 42 })).toBeNull()
    expect(readThreeSpeakThumbnail({ thumbnail: 'http://images.3speak.tv/x.webp' })).toBeNull()
    expect(readThreeSpeakThumbnail({ thumbnail: 'javascript:alert(1)' })).toBeNull()
    expect(readThreeSpeakThumbnail({ thumbnail: '' })).toBeNull()
    // review: parsed as a URL, not matched by shape
    expect(readThreeSpeakThumbnail({ thumbnail: 'https://?/image.webp' })).toBeNull()
  })

  it('takes any absolute https address, with or without a path', () => {
    expect(readThreeSpeakThumbnail({ thumbnail: 'https://images.example' })).toBe('https://images.example/')
    expect(readThreeSpeakThumbnail({ thumbnail: ' https://images.3speak.tv/a.webp ' })).toBe('https://images.3speak.tv/a.webp')
  })
})
