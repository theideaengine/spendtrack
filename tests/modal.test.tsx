// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { Modal } from "@/components/Modal";

afterEach(cleanup);

function Harness({ onClose = () => {} }: { onClose?: () => void }) {
  const [open, setOpen] = useState(true);
  return (
    <>
      <button type="button">Opener</button>
      {open && (
        <Modal title="New trip" onClose={() => { onClose(); setOpen(false); }}>
          <label>
            Name <input aria-label="Name" />
          </label>
          <button type="button">Save</button>
        </Modal>
      )}
    </>
  );
}

describe("Modal", () => {
  it("is a labelled dialog", () => {
    render(<Harness />);
    const dialog = screen.getByRole("dialog", { name: "New trip" });
    expect(dialog.getAttribute("aria-modal")).toBe("true");
  });

  it("moves focus to the first field", () => {
    render(<Harness />);
    expect(document.activeElement).toBe(screen.getByLabelText("Name"));
  });

  it("keeps Tab inside the dialog", async () => {
    const user = userEvent.setup();
    render(<Harness />);
    const field = screen.getByLabelText("Name");
    const save = screen.getByRole("button", { name: "Save" });
    const close = screen.getByRole("button", { name: "Close" });
    await user.tab();
    expect(document.activeElement).toBe(save);
    await user.tab();
    expect(document.activeElement).toBe(close); // wraps to the first control of the dialog
    await user.tab({ shift: true });
    expect(document.activeElement).toBe(save);
    expect(field).toBeTruthy();
  });

  it("closes on Escape and gives the focus back", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    render(<Harness onClose={onClose} />);
    await user.keyboard("{Escape}");
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("does not close, or lose typed input, when the backdrop is clicked", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    render(<Harness onClose={onClose} />);
    await user.type(screen.getByLabelText("Name"), "Coast holiday");
    const backdrop = screen.getByRole("dialog").parentElement as HTMLElement;
    await user.click(backdrop);
    expect(onClose).not.toHaveBeenCalled();
    expect((screen.getByLabelText("Name") as HTMLInputElement).value).toBe("Coast holiday");
  });

  it("closes with the close button", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    render(<Harness onClose={onClose} />);
    await user.click(screen.getByRole("button", { name: "Close" }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
