import { useEffect } from "react";
import { useLatest } from "react-use";
import { useResizeDetector } from "react-resize-detector";
import { DeckThreadItemHeader } from "./deck-thread-item-header";
import { ThreadItemEntry } from "../deck-threads-manager";
import { DeckThreadsForm } from "../../deck-threads-form";

interface Props {
  entry: ThreadItemEntry;
  onSuccess: () => void;
  onResize: () => void;
}

export const DeckThreadEditItem = ({ entry, onSuccess, onResize }: Props) => {
  // The list keeps the height it measured, and the form grows with its text and pictures.
  const { height, ref } = useResizeDetector();
  const onResizeRef = useLatest(onResize);
  useEffect(() => {
    if (height !== undefined) onResizeRef.current();
  }, [height, onResizeRef]);

  return (
    <div ref={ref} className="thread-item">
      <DeckThreadItemHeader entry={entry} pure={false} hasParent={false} />
      <DeckThreadsForm entry={entry} hideAvatar={true} inline={true} onSuccess={onSuccess} />
    </div>
  );
};
