"use client";

import { useState } from "react";

interface ShopBarProps {
  checkedCount: number;
  totalCount: number;
  /** Resolves to whether the item was added. */
  onAdd: (name: string) => Promise<boolean>;
  onCopy: () => void;
  copied: boolean;
  onEdit: () => void;
}

/** Shop mode's controls, always in reach at the bottom of the list. */
export default function ShopBar({ checkedCount, totalCount, onAdd, onCopy, copied, onEdit }: ShopBarProps) {
  const [name, setName] = useState("");
  const [adding, setAdding] = useState(false);

  async function add() {
    if (adding || !name.trim()) return;
    setAdding(true);
    // The name stays in the field until it is saved, so a bad connection
    // can't lose it
    if (await onAdd(name.trim())) setName("");
    setAdding(false);
  }

  return (
    // `shop-bar`: globals.css drops the padding of <main> below it. The
    // negative margin reaches past the padding at its sides.
    <div className="shop-bar sticky bottom-0 z-10 -mx-4 space-y-2 border-t border-border bg-bg px-4 py-2 sm:mx-0">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void add();
        }}
        className="flex gap-2"
      >
        <input
          type="text"
          value={name}
          onChange={(e) => setName(e.target.value)}
          readOnly={adding}
          aria-label="Add an item"
          placeholder="Add an item..."
          autoComplete="off"
          enterKeyHint="done"
          className="min-h-11 min-w-0 flex-1 rounded-lg border border-border px-3"
        />
        <button
          type="submit"
          disabled={adding || !name.trim()}
          className="min-h-11 shrink-0 rounded-lg bg-primary px-4 text-sm font-medium text-white shadow-warm transition-colors hover:bg-primary-dark disabled:opacity-50"
        >
          {adding ? "Adding..." : "Add"}
        </button>
      </form>
      <div className="flex items-center justify-between gap-2">
        <p className="whitespace-nowrap text-sm font-medium text-text">
          {checkedCount} of {totalCount}<span className="sr-only"> checked</span>
        </p>
        <div className="flex gap-2">
          <button
            onClick={onCopy}
            className="min-h-11 whitespace-nowrap rounded-lg border border-border px-3 text-sm text-text-secondary transition-colors hover:bg-border-light"
          >
            {copied ? "Copied!" : "Copy to Notes"}
          </button>
          <button
            onClick={onEdit}
            className="min-h-11 whitespace-nowrap rounded-lg border border-border px-3 text-sm text-text-secondary transition-colors hover:bg-border-light"
          >
            Back to Edit
          </button>
        </div>
      </div>
    </div>
  );
}
