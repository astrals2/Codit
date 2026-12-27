"use client";

import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";
import { useI18n } from "@/modules/i18n/i18n-provider";
import { FIT_VIEW, MAX_SCREEN_ZOOM, panBy, ZOOM_STEP, zoomAt } from "@/modules/messaging/screen-zoom";

const ARROW_STEP = 48;
const ARROWS: Record<string, [number, number]> = {
  ArrowLeft: [ARROW_STEP, 0],
  ArrowRight: [-ARROW_STEP, 0],
  ArrowUp: [0, ARROW_STEP],
  ArrowDown: [0, -ARROW_STEP],
};

/** Aproxima a tela compartilhada: botões, teclado, Ctrl + roda, pinça e dois cliques. */
export function ZoomableScreen({
  name,
  controlsSide,
  children,
}: {
  name: string;
  controlsSide: "left" | "right";
  children: ReactNode;
}) {
  const { t } = useI18n();
  const [view, setView] = useState(FIT_VIEW);
  const frameRef = useRef<HTMLDivElement | null>(null);
  const pointersRef = useRef(new Map<number, { x: number; y: number }>());
  const zoomed = view.scale > 1;

  function zoomBy(factor: number, clientPoint?: { x: number; y: number }) {
    const frame = frameRef.current?.getBoundingClientRect();
    if (!frame) {
      return;
    }
    const point = clientPoint
      ? { x: clientPoint.x - frame.left, y: clientPoint.y - frame.top }
      : { x: frame.width / 2, y: frame.height / 2 };
    setView((current) => zoomAt(current, current.scale * factor, point, frame));
  }

  function move(dx: number, dy: number) {
    const frame = frameRef.current?.getBoundingClientRect();
    if (frame) {
      setView((current) => panBy(current, dx, dy, frame));
    }
  }

  // O React registra a roda como passiva: sem isto, Ctrl + roda aumentaria a página inteira.
  useEffect(() => {
    const frame = frameRef.current;
    if (!frame) {
      return;
    }
    const onWheel = (event: WheelEvent) => {
      const size = frame.getBoundingClientRect();
      if (event.ctrlKey || event.metaKey) {
        event.preventDefault();
        const point = { x: event.clientX - size.left, y: event.clientY - size.top };
        setView((current) =>
          zoomAt(current, current.scale * Math.exp(-event.deltaY / 200), point, size),
        );
      } else if (zoomed) {
        event.preventDefault();
        setView((current) => panBy(current, -event.deltaX, -event.deltaY, size));
      }
    };
    // A moldura muda de tamanho: a posição antiga apontaria para outro trecho.
    const onFullscreenChange = () => setView(FIT_VIEW);
    frame.addEventListener("wheel", onWheel, { passive: false });
    document.addEventListener("fullscreenchange", onFullscreenChange);
    return () => {
      frame.removeEventListener("wheel", onWheel);
      document.removeEventListener("fullscreenchange", onFullscreenChange);
    };
  }, [zoomed]);

  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.ctrlKey || event.metaKey || event.altKey) {
      return;
    }
    const arrow = ARROWS[event.key];
    if (event.key === "+" || event.key === "=") {
      zoomBy(ZOOM_STEP);
    } else if (event.key === "-") {
      zoomBy(1 / ZOOM_STEP);
    } else if (event.key === "0") {
      setView(FIT_VIEW);
    } else if (arrow && zoomed) {
      move(arrow[0], arrow[1]);
    } else {
      return;
    }
    event.preventDefault();
  }

  function handlePointerDown(event: PointerEvent<HTMLDivElement>) {
    pointersRef.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (zoomed || pointersRef.current.size > 1) {
      event.currentTarget.setPointerCapture(event.pointerId);
    }
  }

  function handlePointerMove(event: PointerEvent<HTMLDivElement>) {
    const pointers = pointersRef.current;
    const previous = pointers.get(event.pointerId);
    if (!previous) {
      return;
    }
    const next = { x: event.clientX, y: event.clientY };
    pointers.set(event.pointerId, next);
    const other = [...pointers].find(([id]) => id !== event.pointerId)?.[1];
    if (!other) {
      move(next.x - previous.x, next.y - previous.y);
      return;
    }
    const gap = (point: { x: number; y: number }) =>
      Math.max(1, Math.hypot(point.x - other.x, point.y - other.y));
    // O meio da pinça acompanha os dedos: aproxima e arrasta no mesmo gesto.
    move((next.x - previous.x) / 2, (next.y - previous.y) / 2);
    zoomBy(gap(next) / gap(previous), {
      x: (next.x + other.x) / 2,
      y: (next.y + other.y) / 2,
    });
  }

  function forgetPointer(event: PointerEvent<HTMLDivElement>) {
    pointersRef.current.delete(event.pointerId);
  }

  const buttonClass =
    "flex h-9 min-w-9 items-center justify-center rounded-md px-1.5 text-xs font-semibold text-white transition-colors hover:bg-white/20 disabled:opacity-40";

  return (
    <>
      <div
        ref={frameRef}
        role="group"
        tabIndex={0}
        aria-label={t("callStage.zoomArea", { name })}
        onKeyDown={handleKeyDown}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={forgetPointer}
        onPointerCancel={forgetPointer}
        onLostPointerCapture={forgetPointer}
        onDoubleClick={(event) =>
          zoomed ? setView(FIT_VIEW) : zoomBy(2, { x: event.clientX, y: event.clientY })
        }
        className={`h-full w-full overflow-hidden outline-offset-[-3px] ${
          zoomed ? "cursor-grab touch-none active:cursor-grabbing" : "touch-pan-y"
        }`}
      >
        <div
          className="h-full w-full origin-top-left"
          style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.scale})` }}
        >
          {children}
        </div>
      </div>
      <div
        className={`absolute bottom-2 flex items-center rounded-lg border border-white/15 bg-black/70 ${
          controlsSide === "left" ? "left-2" : "right-2"
        }`}
      >
        <button
          type="button"
          onClick={() => zoomBy(1 / ZOOM_STEP)}
          disabled={!zoomed}
          aria-label={t("callStage.zoomOut")}
          className={buttonClass}
        >
          −
        </button>
        <button
          type="button"
          onClick={() => setView(FIT_VIEW)}
          disabled={!zoomed}
          aria-label={`${t("callStage.zoomReset")} (${Math.round(view.scale * 100)}%)`}
          className={`${buttonClass} tabular-nums`}
        >
          {Math.round(view.scale * 100)}%
        </button>
        <button
          type="button"
          onClick={() => zoomBy(ZOOM_STEP)}
          disabled={view.scale >= MAX_SCREEN_ZOOM}
          aria-label={t("callStage.zoomIn")}
          className={buttonClass}
        >
          +
        </button>
      </div>
    </>
  );
}
