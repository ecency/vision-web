import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { useActiveAccount } from "@/core/hooks/use-active-account";

const h = vi.hoisted(() => ({ count: 0, downloads: [] as string[] }));

vi.mock("@tanstack/react-query", async () => ({
  ...(await vi.importActual<Record<string, unknown>>("@tanstack/react-query")),
  useQuery: () => ({ data: undefined }),
  useQueryClient: () => ({})
}));
vi.mock("@/utils/master-password", () => ({ generateMasterPassword: () => `P5password${++h.count}` }));
vi.mock("@/features/wallet", () => ({
  useDownloadKeys: (password: string) => () => void h.downloads.push(password)
}));
vi.mock(
  "@/app/(dynamicPages)/profile/[username]/permissions/_components/add-keys-steps/step-3-review-keys",
  () => ({
    Step3ReviewKeys: ({ onNext, onBack }: { onNext: (keys: unknown) => void; onBack: () => void }) => (
      <>
        <button onClick={onBack}>review back</button>
        <button onClick={() => onNext({ owner: [], active: [], posting: [], memo: [] })}>review next</button>
      </>
    )
  })
);
vi.mock(
  "@/app/(dynamicPages)/profile/[username]/permissions/_components/add-keys-steps/step-4-confirm",
  () => ({ Step4Confirm: ({ masterPassword }: { masterPassword: string }) => <p>applies {masterPassword}</p> })
);

import { ManageKeysDialog } from "@/app/(dynamicPages)/profile/[username]/permissions/_components/manage-keys-dialog";

// #2298: Back made a new password without a word
describe("going back in the add-keys steps", () => {
  beforeEach(() => {
    h.count = 0;
    h.downloads = [];
    vi.mocked(useActiveAccount).mockReturnValue({ activeUser: { username: "alice" } } as never);
    render(<ManageKeysDialog show={true} onHide={vi.fn()} />);
    fireEvent.click(screen.getByText("permissions.manage-keys.add-title"));
  });
  const next = () => fireEvent.click(screen.getByText("g.continue"));
  const shown = () => screen.getByText(/^P5password/).textContent;

  it("keeps the generated password and does not download it twice", () => {
    const first = shown();
    next();
    fireEvent.click(screen.getByText("review back"));
    expect(shown()).toBe(first);
    next();
    fireEvent.click(screen.getByText("review next"));
    expect(screen.getByText(`applies ${first}`)).toBeTruthy();
    expect(h.downloads).toEqual([first]);
  });

  it("changes and downloads it when asked for a new one", () => {
    const first = shown();
    next();
    fireEvent.click(screen.getByText("review back"));
    fireEvent.click(screen.getByLabelText("permissions.add-keys.step2.regenerate"));
    const second = shown();
    expect(second).not.toBe(first);
    next();
    expect(h.downloads).toEqual([first, second]);
  });

  it("keeps it on the way back to the first choice too", () => {
    const first = shown();
    fireEvent.click(screen.getByText("g.back"));
    fireEvent.click(screen.getByText("permissions.manage-keys.add-title"));
    expect(shown()).toBe(first);
    next();
    expect(h.downloads).toEqual([first]);
  });
});
