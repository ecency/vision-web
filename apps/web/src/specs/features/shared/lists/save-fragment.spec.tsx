import "@testing-library/jest-dom";
import { AddFragment } from "@/features/shared/fragments/add-fragment";
import { EditFragment } from "@/features/shared/fragments/edit-fragment";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ save: vi.fn(), error: vi.fn() }));
vi.mock("@ecency/sdk", async (importActual) => ({
  ...(await importActual<object>()),
  useAddFragment: () => ({ mutateAsync: h.save, isPending: false }),
  useEditFragment: () => ({ mutateAsync: h.save, isPending: false })
}));
vi.mock("@/utils", async () => await vi.importActual("@/utils"));
vi.mock("@/core/hooks/use-active-account", () => ({
  useActiveAccount: () => ({ activeUser: { username: "alice" } })
}));
vi.mock("@/features/shared/feedback", () => ({ error: h.error }));

const item = { id: "one", title: "Greeting", body: "Hello", created: "", modified: "" };
const done = vi.fn();

beforeEach(() => vi.clearAllMocks());

describe.each([
  ["new", () => <AddFragment onAdd={done} onCancel={vi.fn()} />, "g.add"],
  ["changed", () => <EditFragment item={item} onUpdate={done} onCancel={vi.fn()} />, "g.update"]
])("a %s snippet", (_name, form, button) => {
  function submit() {
    const { container } = render(form());
    const [title] = container.getElementsByTagName("input");
    const [body] = container.getElementsByTagName("textarea");
    fireEvent.change(title, { target: { value: "Greeting 2" } });
    fireEvent.change(body, { target: { value: "Hello 2" } });
    fireEvent.click(screen.getByText(button));
  }

  it("that could not be saved says so and keeps the form", async () => {
    h.save.mockRejectedValue(new Error("500"));
    submit();

    await waitFor(() => expect(h.error).toHaveBeenCalledWith("g.server-error"));
    expect(done).not.toHaveBeenCalled();
    expect(screen.getByDisplayValue("Greeting 2")).toBeInTheDocument();
  });

  it("that was saved closes the form", async () => {
    h.save.mockResolvedValue({});
    submit();

    await waitFor(() => expect(done).toHaveBeenCalled());
    expect(h.error).not.toHaveBeenCalled();
  });
});
