import React from "react";
import "@testing-library/jest-dom";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { QueryClient } from "@tanstack/react-query";
import { renderWithQueryClient } from "@/specs/test-utils";
import {
  installFetchRouter,
  jsonResponse,
  makeOverlay,
  makePost,
  makeRoster,
  makeRosterPage,
  makeRow,
  makeStatus,
  NOW
} from "./curation-test-utils";

// The real drawer in the real queue: a note is text of the curator, and only a saved one may go.
vi.mock("@ecency/sdk", async () => ({
  ...(await vi.importActual<Record<string, unknown>>("@ecency/sdk")),
  getAccountPostsQueryOptions: () => ({
    queryKey: ["author-posts"],
    queryFn: async () => [],
    enabled: false
  }),
  getEntryActiveVotesQueryOptions: () => ({
    queryKey: ["votes"],
    queryFn: async () => [],
    enabled: false
  })
}));
vi.mock("@/utils", async () => ({
  ...(await vi.importActual<Record<string, unknown>>("@/utils")),
  ensureValidToken: vi.fn(async () => "code-1")
}));
const signedIn = vi.hoisted(() => ({ username: "curator1" }));
vi.mock("@/core/hooks/use-active-username", () => ({
  useActiveUsername: () => signedIn.username
}));
vi.mock("@/core/hooks/use-active-account", () => ({
  useActiveAccount: () => ({
    activeUser: { username: signedIn.username },
    account: null,
    isLoading: false
  })
}));
vi.mock("@/core/global-store", () => ({
  useGlobalStore: (selector: (s: unknown) => unknown) =>
    selector({ toggleUiProp: vi.fn(), activeUser: { username: signedIn.username } })
}));
vi.mock("@/core/caches", () => ({
  EcencyEntriesCacheManagement: {
    getEntryQueryByPath: (author?: string, permlink?: string) => ({
      queryKey: ["entry", author, permlink],
      queryFn: async () => ({
        author,
        permlink,
        body: "b",
        json_metadata: {},
        top_votes: [],
        stats: {}
      }),
      enabled: !!author && !!permlink
    })
  }
}));
vi.mock("@/features/shared/post-content-renderer", () => ({ PostContentRenderer: () => null }));
vi.mock("@/features/shared/entry-vote-btn", () => ({ EntryVoteBtn: () => null }));
vi.mock("@/features/shared/entry-votes", () => ({ EntryVotes: () => null }));
vi.mock("@/features/shared/entry-payout", () => ({ EntryPayout: () => null }));
vi.mock("@/features/shared/entry-tip-btn", () => ({ EntryTipBtn: () => null }));
vi.mock("@/features/shared/comment", () => ({ Comment: () => null }));
vi.mock("@/features/shared/user-avatar", () => ({ UserAvatar: () => null }));
vi.mock("@/features/shared/profile-popover", () => ({ ProfilePopover: () => null }));
vi.mock("@/features/shared/feedback", () => ({ success: vi.fn(), error: vi.fn(), info: vi.fn() }));
vi.mock("@/api/mutations", () => ({ useCreateReply: () => ({ mutateAsync: vi.fn() }) }));
vi.mock("@/api/format-error", () => ({ formatError: (e: unknown) => [String(e), "common"] }));
vi.mock("@/api/sdk-mutations/use-curation-recommend-mutation", () => ({
  useCurationRecommendMutation: () => ({ mutateAsync: vi.fn(), isPending: false })
}));
vi.mock("@ui/modal/modal-sidebar", () => ({
  ModalSidebar: ({ show, children }: { show: boolean; children: React.ReactNode }) =>
    show ? <aside aria-label="drawer">{children}</aside> : null
}));
vi.mock("@/config", () => ({
  EcencyConfigManager: {
    CONFIG: { visionFeatures: { points: { enabled: true } } },
    useConfig: (read: (c: unknown) => unknown) =>
      read({
        visionFeatures: { curationDesk: { enabled: true, recommendations: { enabled: true } } }
      })
  }
}));
vi.mock("next/dynamic", () => ({
  default: (load: () => Promise<unknown>) => {
    const Loaded = React.lazy(async () => {
      const m = (await load()) as Record<string, unknown>;
      return {
        default: ("default" in m && !("$$typeof" in m) ? m.default : m) as React.ComponentType
      };
    });
    return (props: object) => (
      <React.Suspense fallback={null}>
        <Loaded {...props} />
      </React.Suspense>
    );
  }
}));
vi.mock("react-virtuoso", () => ({
  Virtuoso: React.forwardRef(function VirtuosoStub(
    props: { data: unknown[]; itemContent: (i: number, x: unknown) => React.ReactNode },
    ref
  ) {
    React.useImperativeHandle(ref, () => ({ scrollIntoView: vi.fn() }));
    return (
      <div>
        {props.data.map((x, i) => (
          <React.Fragment key={i}>{props.itemContent(i, x)}</React.Fragment>
        ))}
      </div>
    );
  })
}));

import { CurationQueueView } from "@/features/curation-desk/curation-queue-view";
import { error as errorToast, info as infoToast } from "@/features/shared/feedback";

const TEXT = "Copied from example.org, third paragraph";
const wait = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
const drawer = () => within(screen.getByLabelText("drawer"));
const note = () => drawer().getByLabelText("curation-desk.note.placeholder") as HTMLTextAreaElement;
const save = () => drawer().getByRole("button", { name: "curation-desk.note.save" });

describe("a curator's note", () => {
  let router: ReturnType<typeof installFetchRouter>;
  let tickRows: unknown[] = [];
  let mounted = 0;
  let desk: ReturnType<typeof renderWithQueryClient>;

  beforeEach(async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    // The desk compares times across its mounts, so the clock never goes back.
    vi.setSystemTime(+NOW + 120_000 * mounted++);
    vi.mocked(errorToast).mockClear();
    vi.mocked(infoToast).mockClear();
    tickRows = [];
    const rows = [1, 2, 3].map((id) => makeRow({ post_id: id, overlay: makeOverlay() }));
    router = installFetchRouter()
      .on(/curation-desk\/status/, () => makeStatus({ latest_post_id: undefined }))
      .on(/curation-desk\/roster$/, () => makeRoster(["curator1", "curator2"]))
      .on(/curation-desk\/post\//, () => makePost(rows[0]))
      .on(/curation-desk\/roster-feed/, () => makeRosterPage(rows, { next_cursor: null }))
      .on(/curation-desk\/marks?$/, () => ({ ok: true, row: rows[0] }))
      .on(/curation-desk\/tick/, () => ({
        overlay: [],
        deltas: { marks: [], flags: [], signals: [], rows: tickRows },
        team_cursor: { post_id: null, created: null },
        active_curators: [],
        trail_alerts: [],
        generated_at: new Date().toISOString(),
        truncated: false
      }));
    signedIn.username = "curator1";
    desk = renderWithQueryClient(<CurationQueueView />, {
      queryClient: new QueryClient({
        defaultOptions: { queries: { retry: false, refetchOnMount: false, staleTime: 60_000 } }
      })
    });
    await waitFor(() => expect(screen.getAllByRole("article")).toHaveLength(3));
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
    window.localStorage.clear();
    window.sessionStorage.clear();
  });

  const open = async () => {
    fireEvent.click(screen.getAllByLabelText("curation-desk.actions.read-key")[0]);
    await wait(300);
  };

  const leaveQueue = async () => {
    tickRows = [{ post_id: 1, state: 1, trailed_by: "curator1", voted_by: [], votes: 20 }];
    await wait(15_100);
    await waitFor(() => expect(screen.getAllByRole("article")).toHaveLength(2));
    await wait(100);
  };

  it("keeps the post for what was typed while an earlier text was saved", async () => {
    await open();
    fireEvent.change(note(), { target: { value: TEXT } });
    router.on(/curation-desk\/marks?$/, async () => {
      await new Promise((resolve) => setTimeout(resolve, 2000));
      return { ok: true, row: makeRow({ post_id: 1, overlay: makeOverlay() }) };
    });
    fireEvent.click(save());
    await wait(500);
    fireEvent.change(note(), { target: { value: `${TEXT}, and the fourth` } });
    await wait(3000);
    await leaveQueue();
    expect(note().value).toBe(`${TEXT}, and the fourth`);
  });

  it("stays in the drawer when its post leaves the queue, and can be saved then", async () => {
    await open();
    fireEvent.change(note(), { target: { value: TEXT } });
    // The team's vote follows the curator's own within seconds.
    await leaveQueue();
    expect(note().value).toBe(TEXT);
    expect(infoToast).not.toHaveBeenCalled();

    fireEvent.click(save());
    await wait(300);
    expect(router.callsTo(/desk\/marks?$/).map((c) => c.body)).toEqual([
      expect.objectContaining({ state: "noted", note: TEXT })
    ]);
    expect(note().value).toBe("");
  });

  it("does not hold the drawer for an emptied field", async () => {
    await open();
    fireEvent.change(note(), { target: { value: TEXT } });
    fireEvent.change(note(), { target: { value: " " } });
    await leaveQueue();
    expect(screen.queryByLabelText("drawer")).toBeNull();
  });

  it("belongs to one post", async () => {
    await open();
    fireEvent.change(note(), { target: { value: TEXT } });
    fireEvent.click(drawer().getByLabelText("curation-desk.actions.next-key"));
    await wait(300);
    expect(note().value).toBe("");
  });

  it("belongs to the account that typed it", async () => {
    await open();
    fireEvent.change(note(), { target: { value: TEXT } });
    signedIn.username = "curator2";
    desk.rerender(<CurationQueueView />);
    await wait(500);
    await waitFor(() => expect(screen.getAllByRole("article")).toHaveLength(3));
    if (!screen.queryByLabelText("drawer")) await open();
    expect(note().value).toBe("");
    // Nor does it hold the post for the other one.
    await leaveQueue();
    expect(screen.queryByLabelText("drawer")).toBeNull();
  });

  it("is not cleared for the next account by a save of the one before", async () => {
    await open();
    fireEvent.change(note(), { target: { value: TEXT } });
    router.on(/curation-desk\/marks?$/, async () => {
      await new Promise((resolve) => setTimeout(resolve, 3000));
      return { ok: true, row: makeRow({ post_id: 1, overlay: makeOverlay() }) };
    });
    fireEvent.click(save());
    await wait(100);
    signedIn.username = "curator2";
    desk.rerender(<CurationQueueView />);
    await wait(500);
    await waitFor(() => expect(screen.getAllByRole("article")).toHaveLength(3));
    if (!screen.queryByLabelText("drawer")) await open();
    expect(note().value).toBe("");
    fireEvent.change(note(), { target: { value: TEXT } });
    await wait(4000);
    expect(note().value).toBe(TEXT);
  });

  it.each(["note", "flag"])("in the %s dialog is not left to the next account", async (action) => {
    fireEvent.click(screen.getAllByLabelText(`curation-desk.actions.${action}`)[0]);
    const field = () => screen.queryByRole("textbox", { name: /placeholder/ });
    fireEvent.change(field()!, { target: { value: TEXT } });
    signedIn.username = "curator2";
    desk.rerender(<CurationQueueView />);
    await wait(500);
    expect(field()).toBeNull();
  });

  it("does not wait for a save of the account before", async () => {
    await open();
    fireEvent.change(note(), { target: { value: TEXT } });
    let answer = (_: unknown) => {};
    router.on(/curation-desk\/marks?$/, () => new Promise((done) => (answer = done)));
    fireEvent.click(save());
    await wait(100);
    expect(save()).toBeDisabled();
    signedIn.username = "curator2";
    desk.rerender(<CurationQueueView />);
    await wait(500);
    await waitFor(() => expect(screen.getAllByRole("article")).toHaveLength(3));
    if (!screen.queryByLabelText("drawer")) await open();
    fireEvent.change(note(), { target: { value: `${TEXT}, and the fourth` } });
    expect(save()).toBeEnabled();
    // Its own save is not ended by the answer to the earlier one.
    const first = answer;
    fireEvent.click(save());
    await wait(100);
    first({ ok: true, row: makeRow({ post_id: 1, overlay: makeOverlay() }) });
    await wait(300);
    expect(save()).toBeDisabled();
  });

  it("waits for its own save also after another account saved one", async () => {
    const answers: ((_: unknown) => void)[] = [];
    router.on(/curation-desk\/marks?$/, () => new Promise((done) => answers.push(done)));
    const comeAs = async (username: string) => {
      signedIn.username = username;
      desk.rerender(<CurationQueueView />);
      await wait(500);
      await waitFor(() => expect(screen.getAllByRole("article")).toHaveLength(3));
      if (!screen.queryByLabelText("drawer")) await open();
      fireEvent.change(note(), { target: { value: `${TEXT}, says ${username}` } });
    };
    await open();
    fireEvent.change(note(), { target: { value: TEXT } });
    fireEvent.click(save());
    await wait(100);
    await comeAs("curator2");
    fireEvent.click(save());
    await wait(100);
    await comeAs("curator1");
    expect(answers).toHaveLength(2);
    expect(save()).toBeDisabled();
    answers[0]({ ok: true, row: makeRow({ post_id: 1, overlay: makeOverlay() }) });
    await waitFor(() => expect(save()).toBeEnabled());
    expect(note()).toHaveValue(`${TEXT}, says curator1`);
  });

  it("stays for the same account when the roster is read again", async () => {
    await open();
    fireEvent.change(note(), { target: { value: TEXT } });
    fireEvent.click(screen.getAllByLabelText("curation-desk.actions.flag")[0]);
    const inDialog = () => screen.queryByRole("textbox", { name: "curation-desk.flag.note-placeholder" });
    fireEvent.change(inDialog()!, { target: { value: TEXT } });
    router.on(/curation-desk\/roster$/, () => makeRoster(["curator1", "curator2", "curator3"]));
    await act(async () => void (await desk.queryClient.invalidateQueries()));
    await wait(500);
    expect(inDialog()).toHaveValue(TEXT);
    expect(note().value).toBe(TEXT);
  });

  it("stays in the drawer when it could not be saved", async () => {
    router.on(/curation-desk\/marks?$/, () => jsonResponse({ error: "busy" }, 503));
    await open();
    fireEvent.change(note(), { target: { value: TEXT } });
    fireEvent.click(save());
    await wait(500);
    expect(errorToast).toHaveBeenCalled();
    expect(note().value).toBe(TEXT);
    expect(save()).toBeEnabled();
  });

  it("stays in its dialog when it could not be saved", async () => {
    let answer = () => jsonResponse({ error: "busy" }, 503);
    router.on(/curation-desk\/marks?$/, () => answer());
    fireEvent.click(screen.getAllByLabelText("curation-desk.actions.note")[0]);
    const field = () =>
      screen.queryByLabelText("curation-desk.note.placeholder") as HTMLTextAreaElement | null;
    const saveButton = () => screen.getByRole("button", { name: "curation-desk.note.save" });
    fireEvent.change(field()!, { target: { value: TEXT } });
    fireEvent.click(saveButton());
    await wait(500);
    expect(errorToast).toHaveBeenCalled();
    expect(field()?.value).toBe(TEXT);

    answer = () => jsonResponse({ ok: true, row: makeRow({ post_id: 1 }) }, 200);
    fireEvent.click(saveButton());
    await wait(500);
    expect(field()).toBeNull();
  });

  it("takes nothing more in its dialog while it is saved, as the dialog closes then", async () => {
    let answer = (_: Response) => {};
    router.on(/curation-desk\/marks?$/, () => new Promise<Response>((done) => (answer = done)));
    fireEvent.click(screen.getAllByLabelText("curation-desk.actions.note")[0]);
    const field = () =>
      screen.queryByLabelText("curation-desk.note.placeholder") as HTMLTextAreaElement | null;
    fireEvent.change(field()!, { target: { value: TEXT } });
    expect(field()!.readOnly).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "curation-desk.note.save" }));
    await wait(100);
    expect(field()!.readOnly).toBe(true);
    answer(jsonResponse({ error: "busy" }, 503));
    await wait(500);
    expect(field()!.readOnly).toBe(false);
  });
});
