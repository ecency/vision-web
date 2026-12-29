import { DOMParser as XMLDOMParser, XMLSerializer as XMLDOMSerializer } from '@xmldom/xmldom'

// The limit for tags without an end in one document, in characters. A document over it is left to the
// caller, which repairs it.
const MAX_CHARS_AGAIN = 5_000_000

// Lenient error handler for xmldom - suppresses parse errors without throwing.
// This is critical: xmldom 0.9+ throws on fatalError by default, which causes the
// render pipeline to fall through to the HTML-escaping fallback, showing raw tags.
export function createParser(maxCharsAgain: number) {
  let left = 0
  const parser = new XMLDOMParser({
    onError(level: string, msg: string) {
      // A tag without an end. The parser takes its `<` as text and goes on. Only a bad name is seen at once.
      if (level === 'error' && /^element parse error: (?!Error: (?:unexpected <|invalid tagName))/.test(msg) && --left < 0) {
        throw new Error('too many tags without an end')
      }
    },
  })
  const parse = parser.parseFromString.bind(parser)
  parser.parseFromString = (source: string, mimeType: string) => {
    left = maxCharsAgain / source.length
    return parse(source, mimeType)
  }
  return parser
}

// Pure: a bundle that never uses the parser drops it and @xmldom/xmldom (#2113).
export const DOMParser = /* @__PURE__ */ createParser(MAX_CHARS_AGAIN)

export { XMLDOMSerializer as XMLSerializer }
