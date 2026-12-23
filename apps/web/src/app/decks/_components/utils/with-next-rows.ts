interface Row {
  id: string | number;
}

/** What follows the last row on screen is added below. Anything else that is new waits behind the button. */
export function withRowsBelow<T extends Row>(visible: T[], data: T[]): T[] {
  const isVisible = ({ id }: T) => visible.some((row) => row.id === id);
  // From the bottom up: the last ones may not be listed any more.
  for (const { id } of [...visible].reverse()) {
    const at = data.findIndex((row) => row.id === id);
    if (at >= 0) {
      return [...visible, ...data.slice(at + 1).filter((row) => !isVisible(row))];
    }
  }
  return visible;
}
