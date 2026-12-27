"use client";

import type {
  KeyboardEvent as ReactKeyboardEvent,
  PointerEvent as ReactPointerEvent,
  ReactNode,
} from "react";
import type {
  WindowRect,
  WorkspaceWindow,
} from "@/modules/workspace/window-manager";
import { useI18n } from "@/modules/i18n/i18n-provider";

const KEY_STEP = 16;
const ARROWS: Record<string, [number, number]> = {
  ArrowLeft: [-KEY_STEP, 0],
  ArrowRight: [KEY_STEP, 0],
  ArrowUp: [0, -KEY_STEP],
  ArrowDown: [0, KEY_STEP],
};

const CONTROL_CLASS =
  "rounded px-1.5 py-0.5 text-[var(--text-secondary)] transition-colors hover:text-[var(--text-primary)]";

interface FloatingWindowProps {
  window: WorkspaceWindow;
  title: string;
  focused: boolean;
  toolbar?: ReactNode;
  children: ReactNode;
  onFocus: () => void;
  onMinimize: () => void;
  onToggleMaximize: () => void;
  onClose: () => void;
  onDetach?: (() => void) | undefined;
  onChangeRect: (rect: WindowRect) => void;
}

// Janela não modal: não prende o foco, para o editor continuar utilizável.
export function FloatingWindow({
  window: item,
  title,
  focused,
  toolbar,
  children,
  onFocus,
  onMinimize,
  onToggleMaximize,
  onClose,
  onDetach,
  onChangeRect,
}: FloatingWindowProps) {
  const { t } = useI18n();
  const maximized = item.state === "maximized";

  function startDrag(event: ReactPointerEvent<HTMLElement>, resize: boolean) {
    if (maximized || (event.target as HTMLElement).closest("button, select")) {
      return;
    }
    event.preventDefault();
    const handle = event.currentTarget;
    const origin = { x: event.clientX, y: event.clientY };
    const start = item.rect;
    // Captura do ponteiro evita perder o arraste sobre iframes de preview.
    handle.setPointerCapture(event.pointerId);
    const move = (next: PointerEvent) => {
      const dx = next.clientX - origin.x;
      const dy = next.clientY - origin.y;
      onChangeRect(
        resize
          ? { ...start, width: start.width + dx, height: start.height + dy }
          : { ...start, x: start.x + dx, y: start.y + dy },
      );
    };
    const stop = () => {
      handle.removeEventListener("pointermove", move);
      handle.removeEventListener("lostpointercapture", stop);
    };
    handle.addEventListener("pointermove", move);
    handle.addEventListener("lostpointercapture", stop);
  }

  function handleTitleKeyDown(event: ReactKeyboardEvent<HTMLDivElement>) {
    const delta = ARROWS[event.key];
    if (!delta || maximized || event.target !== event.currentTarget) return;
    event.preventDefault();
    const [dx, dy] = delta;
    onChangeRect(
      event.shiftKey
        ? {
            ...item.rect,
            width: item.rect.width + dx,
            height: item.rect.height + dy,
          }
        : { ...item.rect, x: item.rect.x + dx, y: item.rect.y + dy },
    );
  }

  return (
    <section
      aria-label={title}
      hidden={item.state === "minimized"}
      onPointerDownCapture={onFocus}
      onFocusCapture={onFocus}
      style={
        maximized
          ? { zIndex: item.z, inset: 0 }
          : {
              zIndex: item.z,
              left: item.rect.x,
              top: item.rect.y,
              width: item.rect.width,
              height: item.rect.height,
            }
      }
      className={`pointer-events-auto absolute flex-col overflow-hidden rounded-md border bg-[var(--bg-surface)] shadow-xl ${
        item.state === "minimized" ? "hidden" : "flex"
      } ${focused ? "border-[var(--accent-primary)]" : "border-[var(--border-strong)]"}`}
    >
      <div
        tabIndex={0}
        role="toolbar"
        aria-label={t("floatingWindow.titleArrowKeysMoveShiftWith", { title })}
        onPointerDown={(event) => startDrag(event, false)}
        onKeyDown={handleTitleKeyDown}
        onDoubleClick={onToggleMaximize}
        className="flex h-8 shrink-0 cursor-move select-none items-center justify-between gap-2 border-b border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2 font-mono text-[11px] text-[var(--text-primary)]"
      >
        <span className="truncate">{title}</span>
        <div className="flex shrink-0 items-center gap-1">
          {toolbar}
          {onDetach ? (
            <button
              type="button"
              aria-label={t("floatingWindow.popTitleOutToAnotherWindow", { title })}
              onClick={onDetach}
              className={CONTROL_CLASS}
            >
              ⧉
            </button>
          ) : null}
          <button
            type="button"
            aria-label={`Minimizar ${title}`}
            onClick={onMinimize}
            className={CONTROL_CLASS}
          >
            _
          </button>
          <button
            type="button"
            aria-label={`${maximized ? t("floatingWindow.restoreTheSizeOf") : t("floatingWindow.maximize")} ${title}`}
            aria-pressed={maximized}
            onClick={onToggleMaximize}
            className={CONTROL_CLASS}
          >
            {maximized ? "❐" : "□"}
          </button>
          <button
            type="button"
            aria-label={t("floatingWindow.closeTitle", { title })}
            onClick={onClose}
            className={CONTROL_CLASS}
          >
            ✕
          </button>
        </div>
      </div>
      <div className="flex min-h-0 flex-1 flex-col">{children}</div>
      {maximized ? null : (
        <div
          aria-hidden="true"
          onPointerDown={(event) => startDrag(event, true)}
          className="absolute bottom-0 right-0 h-4 w-4 cursor-nwse-resize border-b-2 border-r-2 border-[var(--border-strong)]"
        />
      )}
    </section>
  );
}
