"use client";

import { createContext, useContext, useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { useClickOutside } from "@/hooks/useClickOutside";

const CloseMenu = createContext<() => void>(() => {});

/** A button that opens a menu of <MenuItem>s. Opening focuses the first item;
 *  arrows move, Escape closes, and closing gives the focus back. */
export default function Menu({ label, button, buttonClassName, children }: {
  /** Names the button and the menu for screen readers */
  label: string;
  button: ReactNode;
  buttonClassName: string;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  useClickOutside(rootRef, () => setOpen(false));

  const items = () => [...(menuRef.current?.querySelectorAll<HTMLElement>("[role^=menuitem]") ?? [])];
  useEffect(() => {
    if (open) items()[0]?.focus();
  }, [open]);

  function close() {
    buttonRef.current?.focus();
    setOpen(false);
  }

  function handleKeyDown(e: KeyboardEvent) {
    const all = items();
    const at = all.indexOf(document.activeElement as HTMLElement);
    const next = { ArrowDown: (at + 1) % all.length, ArrowUp: (at - 1 + all.length) % all.length, Home: 0, End: all.length - 1 }[e.key];
    if (next !== undefined) {
      e.preventDefault();
      all[next].focus();
    } else if (e.key === "Escape" || e.key === "Tab") {
      // Tab then moves on from the button
      close();
    }
  }

  return (
    <div className="relative" ref={rootRef}>
      <button
        type="button"
        ref={buttonRef}
        onClick={() => setOpen((v) => !v)}
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        className={buttonClassName}
      >
        {button}
      </button>
      {open && (
        <div
          ref={menuRef}
          role="menu"
          aria-label={label}
          onKeyDown={handleKeyDown}
          className="absolute right-0 top-full z-10 mt-1 min-w-[190px] rounded-xl border border-border bg-surface py-1 shadow-warm-lg"
        >
          <CloseMenu value={close}>{children}</CloseMenu>
        </div>
      )}
    </div>
  );
}

export function MenuItem({ onSelect, checked, className = "text-text", children }: {
  onSelect: () => void;
  /** For a menu that picks one of several */
  checked?: boolean;
  className?: string;
  children: ReactNode;
}) {
  const close = useContext(CloseMenu);
  return (
    <button
      type="button"
      tabIndex={-1}
      role={checked === undefined ? "menuitem" : "menuitemradio"}
      aria-checked={checked}
      onClick={() => {
        close();
        onSelect();
      }}
      className={`block min-h-11 w-full whitespace-nowrap px-3 text-left text-sm transition-colors hover:bg-border-light focus-visible:bg-border-light ${className}`}
    >
      {children}
    </button>
  );
}

export function MoreIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <circle cx="12" cy="5" r="2" />
      <circle cx="12" cy="12" r="2" />
      <circle cx="12" cy="19" r="2" />
    </svg>
  );
}
