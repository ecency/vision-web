import { vi } from "vitest";
import React from "react";
import { act, fireEvent, render, screen } from "@testing-library/react";
import "@testing-library/jest-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

// The dialog's recording, pricing and Points flow has its own specs under
// features/publish; here it only needs to hand a transcript back.
vi.mock("@/app/publish/_components/publish-editor-dictation-dialog", () => ({
  PublishEditorDictationDialog: ({ onInsert }: { onInsert: (text: string) => void }) => (
    <button type="button" onClick={() => onInsert("spoken words")}>
      insert-transcript
    </button>
  )
}));
vi.mock("@/core/global-store", () => ({
  useGlobalStore: (selector: (s: { toggleUiProp: () => void }) => unknown) =>
    selector({ toggleUiProp: vi.fn() })
}));

import { useActiveAccount } from "@/core/hooks/use-active-account";
import { WaveFormToolbar } from "@/features/waves/components/wave-form/wave-form-toolbar";
import { DeckThreadsFormToolbar } from "@/app/decks/_components/deck-threads-form/deck-threads-form-toolbar";
import { DeckThreadsFormControl } from "@/app/decks/_components/deck-threads-form/deck-threads-form-control";
import { useTextareaDictation } from "@/features/waves/components/wave-form/use-textarea-dictation";

function renderToolbar(props: Partial<React.ComponentProps<typeof WaveFormToolbar>> = {}) {
  const onDictation = vi.fn();
  render(
    <QueryClientProvider client={new QueryClient()}>
      <WaveFormToolbar
        onAddImage={vi.fn()}
        onEmojiPick={vi.fn()}
        onAddVideo={vi.fn()}
        onDictation={onDictation}
        {...props}
      />
    </QueryClientProvider>
  );
  return onDictation;
}

describe("WaveFormToolbar dictation", () => {
  beforeEach(() => {
    vi.mocked(useActiveAccount).mockReturnValue({
      activeUser: { username: "alice" },
      username: "alice"
    } as unknown as ReturnType<typeof useActiveAccount>);
  });

  test("hands each transcript to the composer and keeps the dialog open", async () => {
    const onDictation = renderToolbar();

    fireEvent.click(screen.getByRole("button", { name: "publish.action-bar.dictation" }));
    fireEvent.click(await screen.findByRole("button", { name: "insert-transcript" }));
    fireEvent.click(screen.getByRole("button", { name: "insert-transcript" }));

    expect(onDictation).toHaveBeenCalledTimes(2);
    expect(onDictation).toHaveBeenCalledWith("spoken words");
  });

  test("is disabled while the form is", () => {
    renderToolbar({ disabled: true });

    expect(screen.getByRole("button", { name: "publish.action-bar.dictation" })).toBeDisabled();
  });
});

describe("DeckThreadsFormToolbar dictation", () => {
  test("hands the transcript to the decks wave composer", async () => {
    vi.mocked(useActiveAccount).mockReturnValue({
      activeUser: { username: "alice" },
      username: "alice"
    } as unknown as ReturnType<typeof useActiveAccount>);
    const onDictation = vi.fn();
    render(
      <QueryClientProvider client={new QueryClient()}>
        <DeckThreadsFormToolbar
          onAddImage={vi.fn()}
          onEmojiPick={vi.fn()}
          onAddVideo={vi.fn()}
          onDictation={onDictation}
        />
      </QueryClientProvider>
    );

    fireEvent.click(screen.getByRole("button", { name: "publish.action-bar.dictation" }));
    fireEvent.click(await screen.findByRole("button", { name: "insert-transcript" }));

    expect(onDictation).toHaveBeenCalledWith("spoken words");
  });
});

describe("useTextareaDictation (wave composer)", () => {
  function Composer({ initial }: { initial: string }) {
    const ref = React.useRef<HTMLTextAreaElement | null>(null);
    const [text, setText] = React.useState(initial);
    const dictate = useTextareaDictation(ref, text, setText);
    return (
      <>
        <textarea aria-label="wave" ref={ref} value={text} onChange={(e) => setText(e.target.value)} />
        <button type="button" onClick={() => dictate("spoken words")}>
          dictate
        </button>
      </>
    );
  }

  test("inserts at the caret into React state, after any selection, and does not take focus", async () => {
    render(<Composer initial="alpha beta" />);
    const box = screen.getByRole("textbox", { name: "wave" }) as HTMLTextAreaElement;
    box.focus();
    box.setSelectionRange(0, 5);
    box.blur();

    fireEvent.click(screen.getByRole("button", { name: "dictate" }));
    await new Promise((r) => requestAnimationFrame(() => r(null)));

    expect(box).toHaveValue("alpha spoken words beta");
    expect(box.selectionStart).toBe("alpha spoken words".length);
    expect(document.activeElement).not.toBe(box);
  });

  test("consecutive segments append after the previous one", async () => {
    render(<Composer initial="alpha" />);
    const box = screen.getByRole("textbox", { name: "wave" }) as HTMLTextAreaElement;
    box.setSelectionRange(5, 5);

    fireEvent.click(screen.getByRole("button", { name: "dictate" }));
    await new Promise((r) => requestAnimationFrame(() => r(null)));
    fireEvent.click(screen.getByRole("button", { name: "dictate" }));

    expect(box).toHaveValue("alpha spoken words spoken words");
  });
});

describe("wave composer dictation timing and cleared state", () => {
  test("a transcript arriving outside a React event is committed with its caret at once", () => {
    // The dialog calls onInsert after an await, outside any event, so the update
    // is not flushed synchronously. A caret restored later raced React's commit,
    // which moved the caret to the end: segment two then landed after the text.
    const handle: { dictate: (t: string) => void } = { dictate: () => {} };
    function Composer() {
      const ref = React.useRef<HTMLTextAreaElement | null>(null);
      const [text, setText] = React.useState("alpha beta");
      handle.dictate = useTextareaDictation(ref, text, setText);
      return <textarea aria-label="wave" ref={ref} value={text} onChange={(e) => setText(e.target.value)} />;
    }
    render(<Composer />);
    const box = screen.getByRole("textbox", { name: "wave" }) as HTMLTextAreaElement;
    box.setSelectionRange(5, 5);

    handle.dictate("one");

    expect(box).toHaveValue("alpha one beta");
    expect(box.selectionStart).toBe("alpha one".length);
  });

  test("the decks composer after a post cleared its text inserts instead of throwing", async () => {
    // useLocalStorage's remove sets undefined; reading .length on it threw after
    // the transcription had been charged, and Retry replayed the same throw.
    vi.mocked(useActiveAccount).mockReturnValue({
      activeUser: { username: "alice" },
      username: "alice"
    } as unknown as ReturnType<typeof useActiveAccount>);
    const setText = vi.fn();
    render(
      <QueryClientProvider client={new QueryClient()}>
        <DeckThreadsFormControl
          text={undefined as unknown as string}
          setText={setText}
          video={undefined}
          selectedImage={undefined}
          onClearImage={vi.fn()}
          onAddImage={vi.fn()}
          onAddVideo={vi.fn()}
          onTextareaFocus={vi.fn()}
        />
      </QueryClientProvider>
    );

    fireEvent.click(screen.getByRole("button", { name: "publish.action-bar.dictation" }));
    fireEvent.click(await screen.findByRole("button", { name: "insert-transcript" }));

    expect(setText).toHaveBeenCalledWith("spoken words");
  });
});

describe("DeckThreadsFormControl dictation", () => {
  test("inserts at the caret, not at the end", async () => {
    vi.mocked(useActiveAccount).mockReturnValue({
      activeUser: { username: "alice" },
      username: "alice"
    } as unknown as ReturnType<typeof useActiveAccount>);
    function Deck() {
      const [text, setText] = React.useState("hello world");
      return (
        <DeckThreadsFormControl
          text={text}
          setText={setText}
          video={undefined}
          selectedImage={undefined}
          onClearImage={vi.fn()}
          onAddImage={vi.fn()}
          onAddVideo={vi.fn()}
          onTextareaFocus={vi.fn()}
        />
      );
    }
    render(
      <QueryClientProvider client={new QueryClient()}>
        <Deck />
      </QueryClientProvider>
    );
    const box = screen.getByRole("textbox") as HTMLTextAreaElement;
    box.setSelectionRange(5, 5);

    fireEvent.click(screen.getByRole("button", { name: "publish.action-bar.dictation" }));
    fireEvent.click(await screen.findByRole("button", { name: "insert-transcript" }));

    expect(box).toHaveValue("hello spoken words world");
  });
});

describe("DeckThreadsFormControl after a post clears the draft", () => {
  test("the box empties and dictation does not bring the posted text back", async () => {
    // useLocalStorage's remove sets undefined. value={undefined} turned the
    // textarea uncontrolled, so the DOM kept the posted text, and dictation
    // (which reads the DOM) copied it into the new draft.
    vi.mocked(useActiveAccount).mockReturnValue({
      activeUser: { username: "alice" },
      username: "alice"
    } as unknown as ReturnType<typeof useActiveAccount>);
    const handle: { clear: () => void } = { clear: () => {} };
    function Deck() {
      const [text, setText] = React.useState<string | undefined>("posted wave");
      handle.clear = () => setText(undefined);
      return (
        <DeckThreadsFormControl
          text={text as string}
          setText={setText}
          video={undefined}
          selectedImage={undefined}
          onClearImage={vi.fn()}
          onAddImage={vi.fn()}
          onAddVideo={vi.fn()}
          onTextareaFocus={vi.fn()}
        />
      );
    }
    render(
      <QueryClientProvider client={new QueryClient()}>
        <Deck />
      </QueryClientProvider>
    );
    act(() => handle.clear());
    const box = screen.getByRole("textbox") as HTMLTextAreaElement;
    expect(box).toHaveValue("");

    fireEvent.click(screen.getByRole("button", { name: "publish.action-bar.dictation" }));
    fireEvent.click(await screen.findByRole("button", { name: "insert-transcript" }));

    expect(box).toHaveValue("spoken words");
  });
});
