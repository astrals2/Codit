/** Zoom e posição da tela compartilhada, em pixels da moldura (origem no canto superior esquerdo). */
export interface ZoomView {
  scale: number;
  x: number;
  y: number;
}

export interface ViewSize {
  width: number;
  height: number;
}

export const MAX_SCREEN_ZOOM = 5;
export const ZOOM_STEP = 1.5;
export const FIT_VIEW: ZoomView = { scale: 1, x: 0, y: 0 };

/** A imagem nunca descola das bordas: sem isso, um arraste a perderia de vista. */
function clampView(view: ZoomView, size: ViewSize): ZoomView {
  const clampAxis = (offset: number, length: number) =>
    Math.min(0, Math.max(length * (1 - view.scale), offset));
  return {
    scale: view.scale,
    x: clampAxis(view.x, size.width),
    y: clampAxis(view.y, size.height),
  };
}

/** Muda o zoom mantendo sob o dedo ou o cursor o mesmo ponto da tela compartilhada. */
export function zoomAt(
  view: ZoomView,
  nextScale: number,
  point: { x: number; y: number },
  size: ViewSize,
): ZoomView {
  const scale = Math.min(MAX_SCREEN_ZOOM, Math.max(1, nextScale));
  if (scale === 1) {
    return FIT_VIEW;
  }
  const ratio = scale / view.scale;
  return clampView(
    {
      scale,
      x: point.x - (point.x - view.x) * ratio,
      y: point.y - (point.y - view.y) * ratio,
    },
    size,
  );
}

export function panBy(view: ZoomView, dx: number, dy: number, size: ViewSize): ZoomView {
  return clampView({ scale: view.scale, x: view.x + dx, y: view.y + dy }, size);
}
