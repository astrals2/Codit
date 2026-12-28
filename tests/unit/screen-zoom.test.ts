import { describe, expect, it } from "vitest";
import {
  FIT_VIEW,
  MAX_SCREEN_ZOOM,
  panBy,
  zoomAt,
} from "../../src/modules/messaging/screen-zoom";

const size = { width: 400, height: 200 };

describe("zoom da tela compartilhada", () => {
  it("mantém parado o ponto sob o cursor", () => {
    const point = { x: 300, y: 50 };
    const before = zoomAt(FIT_VIEW, 2, point, size);
    const after = zoomAt(before, 3, point, size);
    const contentAt = (view: typeof before) => (point.x - view.x) / view.scale;
    expect(contentAt(before)).toBeCloseTo(300);
    expect(contentAt(after)).toBeCloseTo(300);
  });

  it("não passa dos limites e volta ao encaixe em 100%", () => {
    const point = { x: 10, y: 10 };
    expect(zoomAt(FIT_VIEW, 99, point, size).scale).toBe(MAX_SCREEN_ZOOM);
    expect(zoomAt({ scale: 2, x: -100, y: -50 }, 0.2, point, size)).toEqual(FIT_VIEW);
  });

  it("não deixa a imagem descolar das bordas ao arrastar", () => {
    const view = { scale: 2, x: -100, y: -50 };
    expect(panBy(view, 900, 900, size)).toEqual({ scale: 2, x: 0, y: 0 });
    expect(panBy(view, -900, -900, size)).toEqual({ scale: 2, x: -400, y: -200 });
    expect(panBy(FIT_VIEW, 30, 30, size)).toEqual(FIT_VIEW);
  });

  it("ao reduzir perto da borda, reencaixa em vez de mostrar vazio", () => {
    const corner = { scale: 4, x: -1200, y: -600 };
    const reduced = zoomAt(corner, 2, { x: 0, y: 0 }, size);
    expect(reduced.x).toBeGreaterThanOrEqual(-400);
    expect(reduced.y).toBeGreaterThanOrEqual(-200);
  });
});
