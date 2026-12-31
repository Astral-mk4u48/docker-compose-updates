"use client";

import { useEffect } from "react";
import { IconX } from "@tabler/icons-react";

interface ShortcutModalProps {
  open: boolean;
  onClose: () => void;
}

const SHORTCUTS = [
  { keys: ["Ctrl / Cmd", "Enter"], action: "Generate Pull Request bundle" },
  { keys: ["Ctrl / Cmd", "Shift", "S"], action: "Scan Docker Compose images" },
  { keys: ["1"], action: "Switch to Pull Request tab" },
  { keys: ["2"], action: "Switch to Git Diff tab" },
  { keys: ["3"], action: "Switch to Changelog tab" },
  { keys: ["4"], action: "Switch to renovate.json tab" },
  { keys: ["N"], action: "Add a new image service entry" },
  { keys: ["?"], action: "Open or close keyboard shortcuts" },
  { keys: ["Esc"], action: "Close active dialog" },
];

export function ShortcutModal({ open, onClose }: ShortcutModalProps) {
  useEffect(() => {
    if (!open) return;
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
      }
    };
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-ink/25 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="shortcuts-dialog-title"
      onClick={onClose}
    >
      <div
        className="animate-popover-open w-full max-w-md rounded-md border border-border bg-surface p-6 shadow-modal"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-border pb-3">
          <h2 id="shortcuts-dialog-title" className="text-base font-semibold text-ink">
            Keyboard Shortcuts
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close keyboard shortcuts"
            className="inline-flex h-10 w-10 items-center justify-center rounded-sm text-ink-muted transition-colors duration-150 hover:bg-surface-muted hover:text-ink"
          >
            <IconX size={18} stroke={1.5} />
          </button>
        </div>

        <ul className="mt-4 divide-y divide-border">
          {SHORTCUTS.map((item) => (
            <li
              key={item.action}
              className="flex items-center justify-between gap-4 py-2.5 text-sm"
            >
              <span className="text-ink-secondary">{item.action}</span>
              <span className="flex shrink-0 items-center gap-1">
                {item.keys.map((key) => (
                  <kbd
                    key={key}
                    className="rounded-xs border border-border-strong bg-surface-muted px-2 py-0.5 font-mono text-xs font-medium text-ink"
                  >
                    {key}
                  </kbd>
                ))}
              </span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
