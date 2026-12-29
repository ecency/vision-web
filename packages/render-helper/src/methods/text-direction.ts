import { isHiddenElement } from './render-boundary.method'

type Direction = 'ltr' | 'rtl'

// The first letter or direction mark of a text decides, as `dir="auto"` reads
// it; digits, punctuation and emoji have no direction of their own.
const DIRECTED = /[\p{L}\u200e\u200f\u061c]/u
const RIGHT_TO_LEFT = /[\u0590-\u08ff\u200f\ufb1d-\ufdff\ufe70-\ufeff\u{10800}-\u{10fff}\u{1e800}-\u{1efff}]/u

function directionOf(text: string): Direction | undefined {
  const first = DIRECTED.exec(text)
  return first ? (RIGHT_TO_LEFT.test(first[0]) ? 'rtl' : 'ltr') : undefined
}

const HEADING = /^h[1-6]$/
const DIRECTED_BLOCK = /^(?:ul|ol|li|table|td|th|blockquote|pre)$/

interface Block {
  el: Element
  name: string
  parent?: Block
  /** Of its text. */
  first?: Direction
  /** What its content is laid out in. */
  direction: Direction
}

/** The headings, lists, tables, quotes and code of a document in its order, each with the direction its text starts in. */
function directedBlocks(root: Node): Block[] {
  const blocks: Block[] = []
  let parent: Block | undefined
  // Every open block that no letter was found in yet: the next one is the first of all of them.
  let waiting: Block[] = []
  let node: Node | null = root
  while (node) {
    const name = node.nodeName.toLowerCase()
    if (node.nodeType === 1 && (HEADING.test(name) || DIRECTED_BLOCK.test(name))) {
      parent = { el: node as Element, name, parent, direction: 'ltr' }
      blocks.push(parent)
      waiting.push(parent)
    } else if (node.nodeType === 3 && waiting.length > 0) {
      const first = directionOf(node.nodeValue ?? '')
      if (first) {
        for (const block of waiting) block.first = first
        waiting = []
      }
    }
    let next: Node | null = node.nodeType === 1 && isHiddenElement(node) ? null : node.firstChild
    while (node && !next) {
      if (parent?.el === node) {
        if (waiting[waiting.length - 1] === parent) waiting.pop()
        parent = parent.parent
      }
      if (node === root) return blocks
      next = node.nextSibling
      if (!next) node = node.parentNode
    }
    node = next
  }
  return blocks
}

/**
 * Lays out the headings, lists, tables and quotes of a text that runs from
 * right to left from the right, as p() leaves its paragraphs to the browser.
 *
 * `dir` is written only where the direction changes, so a text that runs from
 * left to right has none. It names the direction rather than `auto`: a list
 * decides for its bullets and a table for the order of its columns, and `auto`
 * does not look into an element that has a `dir`, which every paragraph has.
 */
export function directText(root: Node): void {
  for (const block of directedBlocks(root)) {
    const { el, name, parent, first } = block
    const inherited = parent?.direction ?? 'ltr'
    if (HEADING.test(name)) {
      const written = (el.getAttribute('dir') ?? '').toLowerCase()
      if (written) {
        block.direction = written === 'rtl' || written === 'ltr' ? written : first ?? inherited
        continue
      }
    } else {
      // Only a heading and a paragraph have one of the author.
      el.removeAttribute('dir')
    }
    block.direction = name === 'pre' ? 'ltr' : first ?? inherited
    if (name === 'li' && hasParagraph(el)) block.direction = inherited
    if (block.direction !== inherited) el.setAttribute('dir', block.direction)
  }
}

/** The text of such an item is in its paragraphs, which have a direction of their own. */
function hasParagraph(item: Element): boolean {
  let child = item.firstChild
  while (child && child.nodeType !== 1) child = child.nextSibling
  return child?.nodeName.toLowerCase() === 'p'
}
