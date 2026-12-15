import type { LaserPresetsMap } from "@/lib/laser-params";

/**
 * Ajustes propios del taller por modo (sustituyen a los de fábrica de laser-params.ts).
 * En la tienda se guardaban en «Ajustes tienda»; aquí van en este fichero.
 *
 * Ejemplo: para que la baldosa salga a 22 % y 140 mm/s:
 *   baldosa: { powerPercent: 22, speedMmS: 140 },
 *
 * Vacío = se usan los valores calibrados de laser-params.ts (MODE_DEFAULTS).
 */
export const LASER_PRESETS: LaserPresetsMap = {};
