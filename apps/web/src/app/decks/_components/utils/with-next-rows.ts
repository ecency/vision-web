interface Row {
  id: string | number;
}

/**
 * What a column shows when it listed `before` and lists `data` now. Rows on screen do not move by
 * themselves: the next page is added below them, any other new row waits for the reader behind the
 * button.
 */
export function withNextRows<T extends Row>(visible: T[], data: T[], before: T[]): T[] {
  // It is no next page when a row has gone or another one has come between.
  const top = data.findIndex(({ id }) => id === before[0]?.id);
  if (before.some(({ id }, index) => id !== data[top + index]?.id)) {
    return visible;
  }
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
