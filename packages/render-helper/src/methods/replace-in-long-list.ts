// From this many children on, a parent's index of them is written once, not on every change.
const LONG_LIST = 200

/** Elements whose index is behind, until `finishLongList`. */
const behind = new WeakSet<object>()

/**
 * Replaces `node` by `replacement`. The DOM library writes the index of all children again on every
 * insert and removal, so replacing each of the lines of one long paragraph takes time that grows with the
 * square of their number. For a long list the index is left behind; the links between the nodes, which
 * the walk and the serializer use, are always right.
 */
export function replaceInLongList(node: Node, replacement: Node): void {
  const parent = node.parentNode
  if (!parent) return
  const doc = parent.ownerDocument as unknown as { _inc?: number } | null
  if (!doc?._inc || (!behind.has(parent) && parent.childNodes.length < LONG_LIST)) {
    parent.insertBefore(replacement, node)
    parent.removeChild(node)
    return
  }
  const version = doc._inc
  doc._inc = 0 // "no index to keep"
  try {
    parent.insertBefore(replacement, node)
    parent.removeChild(node)
  } finally {
    doc._inc = version + 2
  }
  behind.add(parent)
}

/** Writes the index of the children, if it is behind. To be called when the walk of `parent` is over. */
export function finishLongList(parent: Node): void {
  if (!behind.delete(parent) || !parent.ownerDocument) return
  const last = parent.appendChild(parent.ownerDocument.createTextNode(''))
  parent.removeChild(last) // a removal writes the whole index
}
