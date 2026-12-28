let locks = 0;

/**
 * Keeps the page from scrolling until the function it gives back is called. Counted across
 * everything that locks it: when one part closes in the same update that another opens (search,
 * then a dialog), a plain remove would unlock the page under the part that is still open.
 */
export function lockPageScroll() {
  let isLocked = true;
  locks += 1;
  document.body.classList.add("overflow-hidden");

  return () => {
    if (!isLocked) return;
    isLocked = false;
    locks -= 1;
    if (locks === 0) {
      document.body.classList.remove("overflow-hidden");
    }
  };
}
