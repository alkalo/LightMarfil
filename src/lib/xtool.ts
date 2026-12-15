/**
 * Máquina del taller: xTool S1 (láser de diodo cerrado, software XCS).
 * Área útil: 498 × 319 mm con el módulo de 40 W y 498 × 330 mm con el de 20 W
 * (usamos la más pequeña para ir sobre seguro). Velocidad máxima 600 mm/s.
 */
export const XTOOL_S1 = {
  name: "xTool S1",
  widthMm: 498,
  heightMm: 319,
  maxSpeedMmS: 600,
} as const;

/** ¿Cabe la pieza en la cama (en cualquier orientación)? */
export function fitsXtoolS1(widthMm: number, heightMm: number) {
  const { widthMm: W, heightMm: H } = XTOOL_S1;
  return (widthMm <= W && heightMm <= H) || (widthMm <= H && heightMm <= W);
}
