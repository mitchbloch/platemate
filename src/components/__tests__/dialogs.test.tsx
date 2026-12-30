// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";

const router = vi.hoisted(() => ({ refresh: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router, usePathname: () => "/recipes" }));
import CompletionModal from "../CompletionModal";
import Menu, { MenuItem } from "../Menu";
import PageError from "../PageError";

describe("the All done pop-up", () => {
  function Page({ onComplete = () => {} }: { onComplete?: () => void }) {
    const [open, setOpen] = useState(false);
    return (
      <>
        <button onClick={() => setOpen(true)}>Last item</button>
        {open && <CompletionModal onGoBack={() => setOpen(false)} onComplete={onComplete} />}
      </>
    );
  }

  it("takes the focus without choosing a button, and keeps Tab inside", async () => {
    const user = userEvent.setup();
    const onComplete = vi.fn();
    render(<Page onComplete={onComplete} />);
    await user.click(screen.getByRole("button", { name: "Last item" }));
    const dialog = screen.getByRole("dialog", { name: "All done!" });
    expect(dialog).toHaveFocus();
    await user.keyboard(" {Enter}");
    expect(onComplete).not.toHaveBeenCalled();

    const [back, complete] = [screen.getByRole("button", { name: "Go Back" }), screen.getByRole("button", { name: /Complete/ })];
    await user.tab();
    expect(back).toHaveFocus();
    await user.tab();
    expect(complete).toHaveFocus();
    await user.tab();
    expect(back).toHaveFocus();
    await user.tab({ shift: true });
    expect(complete).toHaveFocus();
  });

  it("closes on Escape and gives the focus back", async () => {
    const user = userEvent.setup();
    render(<Page />);
    await user.click(screen.getByRole("button", { name: "Last item" }));
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByRole("button", { name: "Last item" })).toHaveFocus();
  });
});

describe("Menu", () => {
  function setup() {
    const onSelect = vi.fn();
    render(
      <>
        <Menu label="Actions for Eggs" button="..." buttonClassName="">
          <MenuItem onSelect={() => onSelect("edit")}>Edit</MenuItem>
          <MenuItem onSelect={() => onSelect("store")} checked>Store</MenuItem>
          <MenuItem onSelect={() => onSelect("remove")}>Remove</MenuItem>
        </Menu>
        <button>After</button>
      </>,
    );
    return { user: userEvent.setup(), onSelect, button: screen.getByRole("button", { name: "Actions for Eggs" }) };
  }

  it("works from the keyboard", async () => {
    const { user, onSelect, button } = setup();
    button.focus();
    await user.keyboard("{Enter}");
    expect(button).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByRole("menuitem", { name: "Edit" })).toHaveFocus();
    await user.keyboard("{ArrowUp}");
    expect(screen.getByRole("menuitem", { name: "Remove" })).toHaveFocus();
    await user.keyboard("{ArrowDown}{ArrowDown}");
    expect(screen.getByRole("menuitemradio", { name: "Store", checked: true })).toHaveFocus();
    await user.keyboard("{Enter}");
    expect(onSelect.mock.calls).toEqual([["store"]]);
    expect(screen.queryByRole("menu")).toBeNull();
    expect(button).toHaveFocus();
  });

  it("closes on Escape, on Tab, and on a tap elsewhere", async () => {
    const { user, onSelect, button } = setup();
    await user.click(button);
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("menu")).toBeNull();
    expect(button).toHaveFocus();
    await user.click(button);
    await user.tab();
    expect(screen.queryByRole("menu")).toBeNull();
    expect(screen.getByRole("button", { name: "After" })).toHaveFocus();
    await user.click(button);
    await user.click(document.body);
    expect(screen.queryByRole("menu")).toBeNull();
    expect(onSelect).not.toHaveBeenCalled();
  });
});

it("an error page keeps the navigation, and asks the server again", async () => {
  const reset = vi.fn();
  render(<PageError title="Couldn't load your recipes" reset={reset} />);
  expect(screen.getAllByRole("link", { name: /Plan$/ }).length).toBeGreaterThan(0);
  await userEvent.click(screen.getByRole("button", { name: "Try again" }));
  expect(router.refresh).toHaveBeenCalledOnce();
  expect(reset).toHaveBeenCalledOnce();
});
