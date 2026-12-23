import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { forwardRef, type TextareaHTMLAttributes } from "react";
import { beforeEach, expect, it, vi } from "vitest";
import type { Entry } from "@/entities";
import { renderWithQueryClient } from "@/specs/test-utils";

const broadcast = vi.hoisted(() => vi.fn());
vi.mock("@/utils", async () => ({ ...(await vi.importActual<object>("@/utils")) }));
vi.mock("@ecency/sdk", async () => ({ ...(await vi.importActual<object>("@ecency/sdk")) }));
vi.mock("next/navigation", async () => ({
  ...(await vi.importActual<object>("next/navigation")),
  useRouter: () => ({ push: vi.fn() })
}));
vi.mock("@/core/hooks/use-active-account", () => ({
  useActiveAccount: () => ({ activeUser: { username: "alice" }, username: "alice" })
}));
vi.mock("@/features/shared/editor-toolbar", () => ({
  EditorToolbar: () => null,
  toolbarEventListener: vi.fn()
}));
vi.mock("@/features/shared/textarea-autocomplete", () => ({
  TextareaAutocomplete: forwardRef<
    HTMLTextAreaElement,
    TextareaHTMLAttributes<HTMLTextAreaElement>
  >(function Box({ value, onChange, disabled }, ref) {
    return <textarea ref={ref} value={value ?? ""} onChange={onChange} disabled={disabled} />;
  })
}));
vi.mock("@/features/shared/comment/comment-preview", () => ({ CommentPreview: () => null }));
vi.mock("@/features/shared/rc-precheck", () => ({ RcPrecheckBanner: () => null }));
vi.mock("@/api/sdk-mutations", async () => ({
  ...(await vi.importActual<object>("@/api/sdk-mutations")),
  useUpdateReplyMutation: () => ({ mutateAsync: broadcast })
}));
vi.mock("@/api/mutations/validate-post-updating", () => ({
  // The node asked does not have the new text yet.
  useValidatePostUpdating: () => ({ mutateAsync: async () => Promise.reject(new Error("behind")) })
}));

const { CommentEditForm } = await import("@/features/shared/comment/comment-edit-form");

const entry = {
  author: "alice",
  permlink: "re-1",
  parent_author: "bob",
  parent_permlink: "p",
  category: "x",
  body: "old text",
  json_metadata: { tags: ["x"] }
} as unknown as Entry;
const box = () => screen.getByRole("textbox") as HTMLTextAreaElement;
const button = () => screen.getByText("g.update").closest("button")!;
const onDone = vi.fn();

let end: { resolve: (v: unknown) => void; reject: (e: Error) => void };
beforeEach(async () => {
  localStorage.clear();
  onDone.mockReset();
  broadcast.mockReset();
  broadcast.mockImplementation(() => new Promise((resolve, reject) => (end = { resolve, reject })));
  renderWithQueryClient(<CommentEditForm entry={entry} onDone={onDone} onCancel={vi.fn()} />);
  fireEvent.change(box(), { target: { value: "a long rewritten comment" } });
  await act(async () => void fireEvent.click(button()));
  expect(broadcast).toHaveBeenCalledTimes(1);
});

it("keeps the edited text when it could not be sent", async () => {
  expect(button().disabled).toBe(true);
  await act(async () => end.reject(new Error("user_cancel")));
  expect(box().value).toBe("a long rewritten comment");
  expect(button().disabled).toBe(false);
  expect(onDone).not.toHaveBeenCalled();
});

it("is done once the edit is sent, even if a node does not show it yet", async () => {
  await act(async () => end.resolve({}));
  await waitFor(() => expect(onDone).toHaveBeenCalledTimes(1));
});
