// Proyección isométrica 2:1. Ejes de grilla: gx hacia abajo-derecha, gy hacia abajo-izquierda.
export const TW = 96;
export const TH = 48;

export const iso = (gx: number, gy: number, z = 0) => ({
  x: ((gx - gy) * TW) / 2,
  y: ((gx + gy) * TH) / 2 - z,
});

const pts = (list: { x: number; y: number }[]) => list.map((p) => `${p.x},${p.y}`).join(' ');

/** Rombo del piso desde (gx,gy) con ancho w y profundidad d. */
export const diamond = (gx: number, gy: number, w = 1, d = 1, z = 0) =>
  pts([iso(gx, gy, z), iso(gx + w, gy, z), iso(gx + w, gy + d, z), iso(gx, gy + d, z)]);

/** Caras visibles de una caja: superior, frontal-izquierda y frontal-derecha. */
export function box(gx: number, gy: number, w: number, d: number, h: number, z = 0) {
  const top = diamond(gx, gy, w, d, z + h);
  const left = pts([iso(gx, gy + d, z), iso(gx + w, gy + d, z), iso(gx + w, gy + d, z + h), iso(gx, gy + d, z + h)]);
  const right = pts([iso(gx + w, gy, z), iso(gx + w, gy + d, z), iso(gx + w, gy + d, z + h), iso(gx + w, gy, z + h)]);
  return { top, left, right };
}

/** Oscurece un color hex (f < 1) mezclándolo con negro. */
export function shade(hex: string, f: number) {
  const n = parseInt(hex.slice(1), 16);
  const c = (v: number) => Math.round(v * f).toString(16).padStart(2, '0');
  return `#${c((n >> 16) & 255)}${c((n >> 8) & 255)}${c(n & 255)}`;
}
