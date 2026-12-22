import { act, render } from "@testing-library/react";
import { useContext } from "react";
import { beforeEach, describe, expect, it } from "vitest";
import { PollsContext, PollsManager } from "@/app/submit/_hooks/polls-manager";
import type { PollSnapshot } from "@/features/polls";

const poll = (title: string) =>
  ({ title, choices: ["a", "b"], endTime: "2027-01-01T00:00:00.000Z" }) as unknown as PollSnapshot;

let context: React.ContextType<typeof PollsContext>;
function Probe() {
  context = useContext(PollsContext);
  return null;
}
const mount = (persist: boolean) =>
  render(
    <PollsManager persist={persist}>
      <Probe />
    </PollsManager>
  );

describe("the poll of a draft", () => {
  beforeEach(() => {
    localStorage.clear();
    const view = mount(true);
    act(() => context.setActivePoll(poll("new post")));
    view.unmount();
  });

  it("stays with the draft, and the new post keeps its own", () => {
    const draft = mount(false);
    expect(context.activePoll).toBeUndefined();
    act(() => context.setActivePoll(poll("draft")));
    expect(context.activePoll?.title).toBe("draft");
    // Drafts come from the server with text dates; publishing needs a real one.
    expect(context.activePoll?.endTime).toBeInstanceOf(Date);
    act(() => context.setActivePoll(undefined));
    expect(context.activePoll).toBeUndefined();
    act(() => context.clearActivePoll());
    draft.unmount();

    mount(true);
    expect(context.activePoll?.title).toBe("new post");
  });
});
