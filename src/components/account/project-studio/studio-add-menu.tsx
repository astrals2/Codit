"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useDialogA11y } from "@/hooks/use-dialog-a11y";
import { useI18n } from "@/modules/i18n/i18n-provider";

export interface StudioMenuItem {
  label: string;
  hint: string;
  onSelect: () => void;
  /** Para alternâncias: marca o item como ligado. */
  active?: boolean;
  disabled?: boolean;
  /** Só faz sentido em telas largas. */
  wide?: boolean;
}

/** Botão "+" que reúne as ações e ferramentas do estúdio. */
export function StudioAddMenu({ items }: { items: StudioMenuItem[] }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const close = useCallback(() => setOpen(false), []);

  useEffect(() => {
    if (!open) return;
    function handlePointer(event: PointerEvent) {
      if (!rootRef.current?.contains(event.target as Node)) close();
    }
    document.addEventListener("pointerdown", handlePointer);
    return () => document.removeEventListener("pointerdown", handlePointer);
  }, [open, close]);

  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        aria-label={t("studioAdd.openToolsMenu")}
        aria-haspopup="menu"
        aria-expanded={open}
        title={t("studioAdd.studioTools")}
        onClick={() => setOpen((prev) => !prev)}
        className={`inline-flex h-8 w-8 items-center justify-center rounded-full border text-base leading-none transition-colors ${
          open
            ? "border-[var(--accent-primary)] bg-[var(--accent-soft)] text-[var(--text-primary)]"
            : "border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
        }`}
      >
        +
      </button>
      {open ? <Menu items={items} onClose={close} /> : null}
    </div>
  );
}

function Menu({
  items,
  onClose,
}: {
  items: StudioMenuItem[];
  onClose: () => void;
}) {
  const { t } = useI18n();
  const menuRef = useRef<HTMLDivElement | null>(null);
  useDialogA11y({ open: true, containerRef: menuRef, onClose });

  return (
    <div
      ref={menuRef}
      role="menu"
      aria-label={t("studioAdd.studioTools")}
      className="absolute right-0 top-full z-[60] mt-1.5 max-h-[60vh] w-60 overflow-y-auto rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] p-1.5 shadow-lg"
    >
      {items.map((item) => (
        <button
          key={item.label}
          type="button"
          role={item.active === undefined ? "menuitem" : "menuitemcheckbox"}
          aria-checked={item.active}
          disabled={item.disabled}
          onClick={() => {
            onClose();
            item.onSelect();
          }}
          className={`min-h-10 w-full items-center justify-between gap-2 rounded-lg px-3 py-1.5 text-left transition-colors hover:bg-[var(--bg-elevated)] disabled:opacity-50 ${
            item.wide ? "hidden lg:flex" : "flex"
          }`}
        >
          <span className="min-w-0">
            <span className="block text-xs font-medium text-[var(--text-primary)]">
              {item.label}
            </span>
            <span className="block text-[11px] text-[var(--text-muted)]">
              {item.hint}
            </span>
          </span>
          {item.active ? (
            <span aria-hidden="true" className="text-[var(--accent-primary)]">
              ✓
            </span>
          ) : null}
        </button>
      ))}
    </div>
  );
}
