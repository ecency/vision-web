import { act, screen } from "@testing-library/react";
import React from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useActiveAccount } from "@/core/hooks/use-active-account";
import { mockEntry, renderWithQueryClient } from "@/specs/test-utils";

/** The communities as they are now, whatever their name says. */
const server = vi.hoisted(() => ({ type_id: 1, role: "guest", asked: [] as string[] }));
vi.mock("@ecency/sdk", async () => ({
  ...(await vi.importActual<object>("@ecency/sdk")),
  ...(await vi.importActual<object>("../../../../../../packages/sdk/src/modules/communities/utils")),
  getCommunityContextQueryOptions: (username?: string, name?: string) => ({
    queryKey: ["context", username, name],
    queryFn: async () => ({ role: server.role, subscribed: false }),
    enabled: !!username && !!name
  }),
  getCommunityQueryOptions: (name?: string, _observer?: string, enabled = true) => ({
    queryKey: ["community", name],
    queryFn: async () => {
      server.asked.push(name!);
      return { name, type_id: server.type_id };
    },
    enabled: enabled && !!name
  })
}));
vi.mock("@/features/shared", () => ({
  UserAvatar: () => null,
  AvailableCredits: () => null,
  LoginRequired: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  handleAndReportError: vi.fn()
}));
vi.mock("@/features/shared/editor-toolbar", () => ({ EditorToolbar: () => null, toolbarEventListener: vi.fn() }));
vi.mock("@/features/shared/textarea-autocomplete", () => ({ TextareaAutocomplete: () => <textarea /> }));
vi.mock("@/features/shared/comment/comment-preview", () => ({ CommentPreview: () => null }));
vi.mock("@/features/shared/rc-precheck", () => ({ RcPrecheckBanner: () => null }));
vi.mock("@/utils", async () => ({
  ...(await vi.importActual<object>("@/utils")),
  random: vi.fn(),
  getAccessToken: vi.fn(() => "code")
}));

import { CommunitySelectorItem } from "@/app/submit/_components/community-selector/community-selector-item";
import { Comment } from "@/features/shared/comment";

const settle = () => act(async () => void (await new Promise((resolve) => setTimeout(resolve, 50))));
beforeEach(() => {
  server.asked = [];
  server.role = "guest";
  vi.mocked(useActiveAccount).mockReturnValue({ activeUser: { username: "alice" }, username: "alice" } as never);
});

describe("the comment box", () => {
  const open = async (category: string) => {
    renderWithQueryClient(<Comment entry={mockEntry({ category })} onSubmit={vi.fn()} submitText="Reply" />);
    await settle();
    return screen.queryByRole("textbox");
  };

  it("is not offered to a guest of a community that only members write in now", async () => {
    server.type_id = 3;
    expect(await open("hive-123456")).toBeNull();
  });

  it("is offered to a guest of a community that was opened to all", async () => {
    server.type_id = 1;
    expect(await open("hive-312345")).not.toBeNull();
  });
});

describe("a community in the list of the submit page", () => {
  const show = async (name: string, community?: object) => {
    renderWithQueryClient(
      <CommunitySelectorItem
        name={name}
        title="Tea"
        community={community as never}
        onSelect={vi.fn()}
        onHide={vi.fn()}
      />
    );
    await settle();
    return screen.getByRole("button") as HTMLButtonElement;
  };

  it("can be chosen by a guest once it was opened to all", async () => {
    server.type_id = 1;
    expect((await show("hive-312345")).disabled).toBe(false);
  });

  it("can not be chosen by a guest once only members write in it", async () => {
    expect((await show("hive-123456", { type_id: 3 })).disabled).toBe(true);
  });

  it("is not asked for when its name lets the user write already", async () => {
    server.type_id = 1;
    expect((await show("hive-123456")).disabled).toBe(false);
    expect(server.asked).toEqual([]);
  });
});
