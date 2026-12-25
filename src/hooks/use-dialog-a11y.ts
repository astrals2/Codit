"use client";

import { useEffect, useRef, type RefObject } from "react";

const FOCUSABLE_SELECTOR = [
  'a[href]:not([tabindex="-1"])',
  'button:not([disabled]):not([tabindex="-1"])',
  'textarea:not([disabled]):not([tabindex="-1"])',
  'input:not([disabled]):not([type="hidden"]):not([tabindex="-1"])',
  'select:not([disabled]):not([tabindex="-1"])',
  '[tabindex]:not([tabindex="-1"])',
].join(", ");

function getFocusableElements(container: HTMLElement): HTMLElement[] {
  return Array.from(
    container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR),
  ).filter(
    (element) =>
      !element.hasAttribute("disabled") &&
      element.getAttribute("aria-hidden") !== "true" &&
      element.offsetParent !== null,
  );
}

interface OpenDialog {
  close: () => void;
}

const activeDialogStack: OpenDialog[] = [];

/** Fecha o que está aberto por cima da tela; `false` se não há nada. */
export function closeTopDialog(): boolean {
  const dialog = activeDialogStack[activeDialogStack.length - 1];
  dialog?.close();
  return dialog !== undefined;
}

export interface UseDialogA11yOptions {
  open: boolean;
  containerRef: RefObject<HTMLElement | null>;
  onClose?: () => void;
  initialFocusRef?: RefObject<HTMLElement | null>;
}

export function useDialogA11y({
  open,
  containerRef,
  onClose,
  initialFocusRef,
}: UseDialogA11yOptions): void {
  const onCloseRef = useRef(onClose);
  const previousFocusRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    if (!open) {
      return;
    }

    const dialog: OpenDialog = { close: () => onCloseRef.current?.() };
    activeDialogStack.push(dialog);
    const isTopMostDialog = () =>
      activeDialogStack[activeDialogStack.length - 1] === dialog;

    previousFocusRef.current =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;

    const frame = window.requestAnimationFrame(() => {
      if (!isTopMostDialog()) {
        return;
      }
      const container = containerRef.current;
      if (!container) {
        return;
      }

      const preferred = initialFocusRef?.current;
      if (preferred && container.contains(preferred)) {
        preferred.focus();
        return;
      }

      const focusables = getFocusableElements(container);
      if (focusables.length > 0) {
        focusables[0]?.focus();
      } else {
        if (!container.hasAttribute("tabindex")) {
          container.setAttribute("tabindex", "-1");
        }
        container.focus();
      }
    });

    function handleKeyDown(event: KeyboardEvent) {
      if (!isTopMostDialog()) {
        return;
      }
      const container = containerRef.current;
      if (!container) {
        return;
      }
      // Terminais precisam receber Escape e Tab; eles oferecem saída própria.
      if (
        event.target instanceof Element &&
        event.target.closest("[data-captures-keys]")
      ) {
        return;
      }

      if (event.key === "Escape") {
        if (onCloseRef.current) {
          event.preventDefault();
          event.stopPropagation();
          onCloseRef.current();
        }
        return;
      }

      if (event.key !== "Tab") {
        return;
      }

      const focusables = getFocusableElements(container);
      if (focusables.length === 0) {
        event.preventDefault();
        container.focus();
        return;
      }

      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      const active = document.activeElement;

      if (event.shiftKey) {
        if (active === first || !container.contains(active)) {
          event.preventDefault();
          last?.focus();
        }
      } else if (active === last || !container.contains(active)) {
        event.preventDefault();
        first?.focus();
      }
    }

    document.addEventListener("keydown", handleKeyDown, true);

    return () => {
      const idx = activeDialogStack.lastIndexOf(dialog);
      if (idx !== -1) {
        activeDialogStack.splice(idx, 1);
      }
      window.cancelAnimationFrame(frame);
      document.removeEventListener("keydown", handleKeyDown, true);

      const previous = previousFocusRef.current;
      previousFocusRef.current = null;
      if (previous && previous.isConnected) {
        previous.focus();
      }
    };
  }, [open, containerRef, initialFocusRef]);
}
