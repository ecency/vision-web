import { createTestQueryClient, renderWithQueryClient } from "@/specs/test-utils";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi, type Mock } from "vitest";
import { installOutsideWriter } from "@/specs/outside-writer";

vi.mock("@/utils", async () => ({
  ...(await vi.importActual("@/utils")),
  random: vi.fn(),
  getAccessToken: vi.fn(() => "mock-token"),
  ensureValidToken: vi.fn(async () => "mock-token")
}));

import { useActiveAccount } from "@/core/hooks/use-active-account";
import { QueryKeys, useGenerateImage } from "@ecency/sdk";
import { AiImageGenerator } from "@/features/shared/ai-image-generator/ai-image-generator";

const writer = installOutsideWriter();

describe("AiImageGenerator prompt with an outside writer", () => {
  const generateMock = vi.fn();

  beforeEach(() => {
    generateMock.mockReset();
    generateMock.mockResolvedValue({ url: "https://images.test/done.png" });
    (useGenerateImage as Mock).mockReturnValue({ mutateAsync: generateMock, isPending: false });
    (useActiveAccount as Mock).mockReturnValue({ activeUser: { username: "alice" }, username: "alice" });
  });

  it("does not loop when a script puts back a prompt over the limit, and sends it capped", async () => {
    const queryClient = createTestQueryClient();
    queryClient.setQueryData(QueryKeys.ai.prices(), {
      prices: [{ aspect_ratio: "1:1", cost: 150 }],
      power: [{ power: 1, multiplier: 1 }]
    });
    renderWithQueryClient(<AiImageGenerator showInsertAction={false} />, { queryClient });
    const box = screen.getByPlaceholderText(
      "ai-image-generator.prompt-placeholder"
    ) as HTMLTextAreaElement;
    const long = "a".repeat(1005);
    writer.hold(box, long);

    expect(() => fireEvent.change(box, { target: { value: long } })).not.toThrow();
    expect(writer.writes()).toBeLessThan(5);
    writer.release(box);

    fireEvent.click(screen.getByText("ai-image-generator.generate-button"));
    await waitFor(() => expect(generateMock).toHaveBeenCalledTimes(1));
    expect(generateMock.mock.calls[0][0].prompt).toBe("a".repeat(1000));
  });
});
