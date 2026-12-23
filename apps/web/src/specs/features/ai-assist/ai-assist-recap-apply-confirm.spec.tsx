import "@testing-library/jest-dom";
import { vi, describe, it, expect, beforeEach } from "vitest";
import { fireEvent, screen, waitFor } from "@testing-library/react";

/*
  #1973: "Recap" + "Apply to post" replaced the whole post body with the summary in one
  click. Applying a Recap now asks first; other actions still apply directly.
*/

const { runAssist } = vi.hoisted(() => ({ runAssist: vi.fn() }));

vi.mock("@ecency/sdk", async () => ({
  ...(await vi.importActual<Record<string, unknown>>("@ecency/sdk")),
  useAiAssist: vi.fn(() => ({ mutateAsync: runAssist, isPending: false })),
  getAiAssistPriceQueryOptions: vi.fn(() => ({
    queryKey: ["spec", "ai-assist-prices"],
    queryFn: async () => [
      { action: "summarize", cost: 5, free_remaining: 1 },
      { action: "improve", cost: 5, free_remaining: 1 }
    ]
  })),
  getPointsQueryOptions: vi.fn(() => ({
    queryKey: ["spec", "points"],
    queryFn: async () => ({ points: "100" })
  }))
}));
vi.mock("@/utils", async () => ({
  ...(await vi.importActual("@/utils")),
  getAccessToken: vi.fn(() => "access-token"),
  ensureValidToken: vi.fn(async () => "fresh-token")
}));
vi.mock("@/features/shared", () => ({ error: vi.fn(), success: vi.fn() }));
vi.mock("@/features/shared/points-topup-cta", () => ({ PointsTopupCta: () => null }));
vi.mock("@/config", () => ({
  EcencyConfigManager: {
    CONFIG: { visionFeatures: { points: { enabled: true } } },
    useConfig: vi.fn(() => true)
  }
}));

import { AiAssist } from "@/features/shared/ai-assist";
import { useActiveAccount } from "@/core/hooks/use-active-account";
import { mockActiveUser, renderWithQueryClient } from "@/specs/test-utils";

beforeEach(() => {
  runAssist.mockReset();
  vi.mocked(useActiveAccount).mockReturnValue({
    activeUser: mockActiveUser({ username: "alice" }),
    username: "alice",
    account: null,
    isLoading: false,
    isPending: false,
    isError: false,
    isSuccess: true,
    error: null,
    refetch: vi.fn()
  } as ReturnType<typeof useActiveAccount>);
});

async function runAction(
  action: "summarize" | "improve",
  onApply: ReturnType<typeof vi.fn>,
  { post = "x".repeat(200), output = "the result" } = {}
) {
  runAssist.mockResolvedValueOnce({ action, output });
  renderWithQueryClient(<AiAssist initialText={post} onApply={onApply} />);
  fireEvent.click(await screen.findByRole("button", { name: new RegExp(`^ai-assist\\.action-${action}`) }));
  await waitFor(() =>
    expect(
      screen.getByRole<HTMLButtonElement>("button", { name: /ai-assist\.submit-button/ }).disabled
    ).toBe(false)
  );
  fireEvent.click(screen.getByRole("button", { name: /ai-assist\.submit-button/ }));
  await screen.findByRole("button", { name: "ai-assist.copy-button" });
}

describe("AiAssist apply", () => {
  it("asks before a Recap replaces the post", async () => {
    const onApply = vi.fn();
    await runAction("summarize", onApply);

    fireEvent.click(screen.getByRole("button", { name: "ai-assist.apply-button" }));
    expect(onApply).not.toHaveBeenCalled();
    expect(screen.getByText("ai-assist.apply-summarize-confirm")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "ai-assist.apply-summarize-confirm-button" }));
    expect(onApply).toHaveBeenCalledWith("the result", "summarize");
  });

  it("cancelling the Recap confirm applies nothing", async () => {
    const onApply = vi.fn();
    await runAction("summarize", onApply);

    fireEvent.click(screen.getByRole("button", { name: "ai-assist.apply-button" }));
    fireEvent.click(screen.getByRole("button", { name: "g.cancel" }));
    expect(onApply).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "ai-assist.apply-button" })).toBeInTheDocument();
  });

  it("applies other actions directly", async () => {
    const onApply = vi.fn();
    const output = "y".repeat(200);
    await runAction("improve", onApply, { output });

    fireEvent.click(screen.getByRole("button", { name: "ai-assist.apply-button" }));
    expect(onApply).toHaveBeenCalledWith(output, "improve");
  });

  const post = `## My trip\n\nWe went to [Vilnius](https://example.com/my\\_page) by train.\n\n<img src="https://images.ecency.com/DQmA/photo.jpg" alt="" />\n\nThe end.`;

  it("applies a corrected post that still has its pictures and links", async () => {
    const onApply = vi.fn();
    const output = post.replace("by train", "by a train").replace("my\\_page", "my_page");
    await runAction("improve", onApply, { post, output });

    fireEvent.click(screen.getByRole("button", { name: "ai-assist.apply-button" }));
    expect(onApply).toHaveBeenCalledWith(output, "improve");
  });

  it.each([
    ["a picture is missing", post, post.replace(/<img[^>]*>/, ""), "ai-assist.apply-loses-parts"],
    ["a link is missing", post, post.replace(/\[Vilnius\]\([^)]*\)/, "Vilnius"), "ai-assist.apply-loses-parts"],
    ["its last lines were cut off", "word ".repeat(2050), "word ".repeat(2000), "ai-assist.apply-part-sent"],
    ["only the beginning was sent", "word ".repeat(2500), "word ".repeat(2000), "ai-assist.apply-part-sent"],
    [
      "only its picture is left",
      `${"One paragraph. ".repeat(30)}\n\n![](https://e.com/${"a".repeat(600)}.png)`,
      `![](https://e.com/${"a".repeat(600)}.png)`,
      "ai-assist.apply-loses-parts"
    ],
    [
      "most of its paragraphs are missing",
      `${"Long. ".repeat(170)}\n\n${"Short paragraph. ".repeat(5)}${"\n\nAnother paragraph.".repeat(6)}`,
      `${"Long. ".repeat(170)}\n\n${"Short paragraph. ".repeat(5)}`,
      "ai-assist.apply-loses-parts"
    ],
    ["most of the text is missing", "One paragraph. ".repeat(40), "One paragraph.", "ai-assist.apply-loses-parts"]
  ])("does not replace the post when %s", async (_case, original, output, reason) => {
    await runAction("improve", vi.fn(), { post: original, output });

    expect(screen.queryByRole("button", { name: "ai-assist.apply-button" })).toBeNull();
    expect(screen.getByText(reason)).toBeInTheDocument();
  });

  it("does not replace the post when a part of it was taken out of the box", async () => {
    const whole = "One paragraph. ".repeat(40);
    const part = whole.slice(0, 450);
    runAssist.mockResolvedValueOnce({ action: "improve", output: part });
    renderWithQueryClient(<AiAssist initialText={whole} onApply={vi.fn()} />);
    fireEvent.click(await screen.findByRole("button", { name: /^ai-assist\.action-improve/ }));
    fireEvent.change(screen.getByRole("textbox"), { target: { value: part } });
    const submit = screen.getByRole<HTMLButtonElement>("button", { name: /ai-assist\.submit-button/ });
    await waitFor(() => expect(submit.disabled).toBe(false));
    fireEvent.click(submit);
    expect(await screen.findByText("ai-assist.apply-part-sent")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "ai-assist.apply-button" })).toBeNull();
  });

  it("applies the answer when only a word was taken out of the box", async () => {
    const whole = "One paragraph. ".repeat(40);
    const sent = whole.replace("One ", "");
    runAssist.mockResolvedValueOnce({ action: "improve", output: sent });
    renderWithQueryClient(<AiAssist initialText={whole} onApply={vi.fn()} />);
    fireEvent.click(await screen.findByRole("button", { name: /^ai-assist\.action-improve/ }));
    fireEvent.change(screen.getByRole("textbox"), { target: { value: sent } });
    const submit = screen.getByRole<HTMLButtonElement>("button", { name: /ai-assist\.submit-button/ });
    await waitFor(() => expect(submit.disabled).toBe(false));
    fireEvent.click(submit);
    expect(await screen.findByRole("button", { name: "ai-assist.apply-button" })).toBeInTheDocument();
  });

  it("does not replace the post when a short paragraph was taken out of the box", async () => {
    const sent = "One paragraph. ".repeat(40).trim();
    const whole = `${sent}\n\nBring water.`;
    runAssist.mockResolvedValueOnce({ action: "improve", output: sent });
    renderWithQueryClient(<AiAssist initialText={whole} onApply={vi.fn()} />);
    fireEvent.click(await screen.findByRole("button", { name: /^ai-assist\.action-improve/ }));
    fireEvent.change(screen.getByRole("textbox"), { target: { value: sent } });
    const submit = screen.getByRole<HTMLButtonElement>("button", { name: /ai-assist\.submit-button/ });
    await waitFor(() => expect(submit.disabled).toBe(false));
    fireEvent.click(submit);
    expect(await screen.findByText("ai-assist.apply-part-sent")).toBeInTheDocument();
  });

  it("goes by the text that was sent, not by what the box holds when the answer comes", async () => {
    const whole = "One paragraph. ".repeat(40);
    const part = whole.slice(0, 450);
    let answer = (_: unknown) => {};
    runAssist.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)));
    renderWithQueryClient(<AiAssist initialText={whole} onApply={vi.fn()} />);
    fireEvent.click(await screen.findByRole("button", { name: /^ai-assist\.action-improve/ }));
    fireEvent.change(screen.getByRole("textbox"), { target: { value: part } });
    const submit = screen.getByRole<HTMLButtonElement>("button", { name: /ai-assist\.submit-button/ });
    await waitFor(() => expect(submit.disabled).toBe(false));
    fireEvent.click(submit);
    await waitFor(() => expect(runAssist).toHaveBeenCalled());
    fireEvent.change(screen.getByRole("textbox"), { target: { value: whole } });
    answer({ action: "improve", output: part });
    expect(await screen.findByText("ai-assist.apply-part-sent")).toBeInTheDocument();
  });
});
