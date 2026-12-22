interface Row {
  id: string | number;
}

/**
 * What a column shows now that it lists `data`. Rows on screen do not move by themselves: those
 * that follow the last of them are added below, any other new one waits for the reader behind the
 * button.
 */
export function withNextRows<T extends Row>(visible: T[], data: T[]): T[] {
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
