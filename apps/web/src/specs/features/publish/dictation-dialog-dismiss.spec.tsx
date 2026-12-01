import { vi } from "vitest";
import React from "react";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import "@testing-library/jest-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

// A transcription that never answers: the dialog stays in its paid, in-flight state.
const transcribe = vi.fn(() => new Promise(() => {}));

vi.mock("@ecency/sdk", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  getAiTranscribePriceQueryOptions: () => ({
    queryKey: ["price"],
    queryFn: async () => ({ unit_seconds: 30, unit_cost: 15, free_remaining: 0, max_seconds: 300 })
  }),
  getPointsQueryOptions: () => ({
    queryKey: ["points"],
    queryFn: async () => ({ points: "1000" })
  }),
  useAiTranscribe: () => ({ mutateAsync: transcribe })
}));
vi.mock("@/core/react-query", () => ({
  withFeatureFlag: (_flag: unknown, options: unknown) => options
}));
vi.mock("@/features/shared", () => ({ error: vi.fn() }));
vi.mock("@/features/shared/points-topup-cta", () => ({ PointsTopupCta: () => null }));
// A finished recording, so the dialog submits it as soon as pricing is ready. One
// result for every render: the dialog sends each recording once, keyed on its blob,
// and a fresh blob per render would read as a new recording after the first answer.
const recording = vi.hoisted(() => ({ blob: new Blob(["a"]), durationMs: 12000 }));
vi.mock("@/app/publish/_hooks/use-dictation-recorder", () => ({
  useDictationRecorder: () => ({
    state: "stopped",
    seconds: 12,
    result: recording,
    start: vi.fn(),
    stop: vi.fn(),
    reset: vi.fn()
  })
}));

import { useActiveAccount } from "@/core/hooks/use-active-account";
import { PublishEditorDictationDialog } from "@/app/publish/_components/publish-editor-dictation-dialog";

describe("PublishEditorDictationDialog dismissal", () => {
  test("Escape does not hide the dialog while a paid transcription is in flight", async () => {
    // Points are charged when the request lands. The Modal used to hide itself on
    // Escape and backdrop clicks before asking onHide, so the in-flight guard never
    // held: the dialog vanished, the parent still thought it open, and the button
    // could not bring it (or its Retry) back.
    vi.mocked(useActiveAccount).mockReturnValue({
      activeUser: { username: "alice" },
      username: "alice"
    } as unknown as ReturnType<typeof useActiveAccount>);
    const setShow = vi.fn();
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });

    render(
      <QueryClientProvider client={queryClient}>
        <div id="modal-dialog-container" />
        <PublishEditorDictationDialog show={true} setShow={setShow} onInsert={vi.fn()} />
      </QueryClientProvider>
    );

    await waitFor(() => expect(transcribe).toHaveBeenCalled());
    const header = screen.getByText("publish.dictation");

    act(() => {
      fireEvent.keyDown(document, { key: "Escape" });
      fireEvent.keyUp(document, { key: "Escape" });
    });

    // Past the Modal's exit animation, which is when an internal hide unmounts it.
    await act(() => new Promise((r) => setTimeout(r, 400)));

    expect(setShow).not.toHaveBeenCalled();
    expect(header).toBeInTheDocument();
    expect(screen.getByText("publish.dictation")).toBeVisible();
  });

  test("after a transcript goes in, the dialog stays open with no Done button; the close button closes it", async () => {
    // Done only closed the dialog, which the header close button already does.
    vi.mocked(useActiveAccount).mockReturnValue({
      activeUser: { username: "alice" },
      username: "alice"
    } as unknown as ReturnType<typeof useActiveAccount>);
    transcribe.mockClear();
    transcribe.mockImplementationOnce(() => Promise.resolve({ text: "Hello there." }));
    const setShow = vi.fn();
    const onInsert = vi.fn();
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });

    render(
      <QueryClientProvider client={queryClient}>
        <div id="modal-dialog-container" />
        <PublishEditorDictationDialog show={true} setShow={setShow} onInsert={onInsert} />
      </QueryClientProvider>
    );

    await waitFor(() => expect(onInsert).toHaveBeenCalledWith("Hello there."));
    expect(screen.queryByText("publish.dictation-done")).not.toBeInTheDocument();
    expect(setShow).not.toHaveBeenCalled();

    // Sent once: the answer did not start a second, paid request.
    expect(transcribe).toHaveBeenCalledTimes(1);
    // The X comes back once the request settles, a render after the insert.
    fireEvent.click(await screen.findByLabelText("g.close"));
    expect(setShow).toHaveBeenCalledWith(false);
  });
});
