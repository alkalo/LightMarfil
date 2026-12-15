/**
 * Parámetros de grabado para xTool S1 / XCS.
 * Baldosa fotográfica: importar SVG/PNG como bitmap (Stucki + grises + invertir).
 * Velocidad en mm/s (como en la UI de XCS).
 */

export type LaserMode =
  | "baldosa"
  | "iman"
  | "iman-nevera"
  | "corte"
  | "marco"
  | "portabotellas"
  | "libreta"
  | "llavero";

export type BitmapMode =
  | "Grayscale"
  | "Stucki"
  | "Jarvis"
  | "Floyd"
  | "Atkinson"
  | "Sierra"
  | "Bayer";

export type LaserParams = {
  /** Tamaño del grabado en mm (lado del SVG). */
  sizeMm: number;
  /**
   * Velocidad en mm/s (UI XCS).
   * Compat: si llega un valor antiguo muy alto (>500) se interpreta como mm/min y se convierte.
   */
  speedMmS: number;
  /** Potencia 0–100 % (diodo S1). */
  powerPercent: number;
  /** Multiplicador de contraste al regenerar (1 = neutro). */
  contrast: number;
  /** Brillo relativo −30…30 (offset). */
  brightness: number;
  /** Pasadas de grabado. */
  passes: number;
  material: string;
  /** Modo bitmap XCS (baldosa fotográfica). */
  bitmapMode: BitmapMode;
  /** Líneas por cm (XCS). */
  linesPerCm: number;
  /** Escala de grises en XCS. */
  greyscale: boolean;
  /** Invertir en XCS (baldosa oscura). */
  invert: boolean;
  /** Grabado bidireccional. */
  bidirectional: boolean;
  /** Texto corto para el taller. */
  notes: string;
  suggestedBy: "photo-analysis" | "manual" | "defaults";
};

export type PhotoQualityHints = {
  mean?: number;
  stdev?: number;
  warnings?: string[];
};

export const LASER_MODES: LaserMode[] = [
  "baldosa",
  "iman",
  "iman-nevera",
  "corte",
  "marco",
  "portabotellas",
  "libreta",
  "llavero",
];

export const LASER_MODE_LABELS: Record<LaserMode, string> = {
  baldosa: "Baldosa con foto",
  iman: "Imán de madera recortado",
  "iman-nevera": "Imán de cerámica con foto",
  corte: "Silueta recortada",
  marco: "Marco con foto",
  portabotellas: "Portabotellas con foto",
  libreta: "Libreta con foto",
  llavero: "Llavero de mascota",
};

/** Lo que hace el láser con el archivo. */
export type LaserOperation = "engrave-photo" | "engrave-vector" | "cut";

/** Productos que se recortan (silueta de madera). El resto solo se graba. */
export function isCutMode(mode: LaserMode) {
  return mode === "corte" || mode === "iman" || mode === "llavero";
}

/**
 * Modo cuyos valores de láser se usan según lo que sale del archivo:
 * - foto (bitmap) en un producto de corte → valores de grabado en madera (llavero);
 * - silueta (vector) en el llavero → valores de corte (el preset del llavero es de grabado).
 */
export function recipeSourceMode(mode: LaserMode, kind: "bitmap" | "vector"): LaserMode {
  if (kind === "bitmap") return usesBitmapEngrave(mode) ? mode : "llavero";
  if (isCutMode(mode)) return usesBitmapEngrave(mode) ? "corte" : mode;
  return mode;
}

export function operationFor(mode: LaserMode, kind: "bitmap" | "vector"): LaserOperation {
  if (kind === "bitmap") return "engrave-photo";
  return isCutMode(mode) ? "cut" : "engrave-vector";
}

export type LaserPresetFields = Pick<
  LaserParams,
  | "sizeMm"
  | "speedMmS"
  | "powerPercent"
  | "passes"
  | "material"
  | "bitmapMode"
  | "linesPerCm"
  | "greyscale"
  | "invert"
  | "bidirectional"
>;

/** Defaults de UI LightMarfil (preset + contraste/brillo/notas). */
export type LightMarfilModeDefaultFields = LaserPresetFields &
  Pick<LaserParams, "contrast" | "brightness" | "notes">;

export type LightMarfilModeDefaults = Partial<
  Record<LaserMode, LightMarfilModeDefaultFields>
>;

export type LaserPresetsMap = Partial<Record<LaserMode, Partial<LaserPresetFields>>>;

/** Presets calibrados con baldosa real del taller (Stucki, 20%, 150 mm/s). */
const MODE_DEFAULTS: Record<LaserMode, LaserPresetFields> = {
  baldosa: {
    sizeMm: 100,
    speedMmS: 150,
    powerPercent: 20,
    passes: 1,
    material: "Baldosa cerámica oscura (placa base)",
    bitmapMode: "Stucki",
    linesPerCm: 100,
    greyscale: true,
    invert: true,
    bidirectional: true,
  },
  iman: {
    sizeMm: 45,
    speedMmS: 3,
    powerPercent: 55,
    passes: 1,
    material: "Madera fina / imán (corte)",
    bitmapMode: "Grayscale",
    linesPerCm: 100,
    greyscale: false,
    invert: false,
    bidirectional: true,
  },
  "iman-nevera": {
    sizeMm: 75,
    speedMmS: 150,
    powerPercent: 20,
    passes: 1,
    material: "Imán cerámico / baldosa 7.5×7.5 cm",
    bitmapMode: "Stucki",
    linesPerCm: 100,
    greyscale: true,
    invert: true,
    bidirectional: true,
  },
  corte: {
    sizeMm: 50,
    speedMmS: 3.5,
    powerPercent: 85,
    passes: 1,
    material: "Corte silueta madera",
    bitmapMode: "Grayscale",
    linesPerCm: 100,
    greyscale: false,
    invert: false,
    bidirectional: false,
  },
  marco: {
    sizeMm: 80,
    speedMmS: 150,
    powerPercent: 25,
    passes: 1,
    material: "Marco madera",
    bitmapMode: "Stucki",
    linesPerCm: 100,
    greyscale: true,
    invert: true,
    bidirectional: true,
  },
  portabotellas: {
    sizeMm: 55,
    speedMmS: 150,
    powerPercent: 28,
    passes: 1,
    material: "Placa madera portabotellas",
    bitmapMode: "Stucki",
    linesPerCm: 100,
    greyscale: true,
    invert: true,
    bidirectional: true,
  },
  libreta: {
    sizeMm: 50,
    speedMmS: 150,
    powerPercent: 25,
    passes: 1,
    material: "Placa madera libreta",
    bitmapMode: "Stucki",
    linesPerCm: 100,
    greyscale: true,
    invert: true,
    bidirectional: true,
  },
  llavero: {
    sizeMm: 40,
    speedMmS: 150,
    powerPercent: 28,
    passes: 1,
    material: "Silueta madera mascota (~40–50 mm)",
    bitmapMode: "Stucki",
    linesPerCm: 100,
    greyscale: true,
    invert: true,
    bidirectional: true,
  },
};

export function builtInLaserPresets(): Record<LaserMode, LaserPresetFields> {
  return { ...MODE_DEFAULTS };
}

export function parseLaserPresets(raw: string | null | undefined): LaserPresetsMap {
  if (!raw?.trim() || raw.trim() === "{}") return {};
  try {
    return JSON.parse(raw) as LaserPresetsMap;
  } catch {
    return {};
  }
}

export function serializeLaserPresets(presets: LaserPresetsMap): string {
  return JSON.stringify(presets);
}

/** Velocidad máxima del xTool S1 (mm/s). */
export const MAX_SPEED_MM_S = 600;

/**
 * Velocidad guardada: el valor en mm/s se respeta tal cual (solo se acota a lo que
 * admite el S1). Únicamente el campo antiguo `speedMmMin` se pasa de mm/min a mm/s.
 */
export function normalizeSpeedMmS(
  raw: number | undefined,
  fallback: number,
  opts?: { legacyMmMin?: boolean },
) {
  if (!Number.isFinite(raw as number)) return fallback;
  const n = Number(raw);
  if (opts?.legacyMmMin) return Math.round((n / 60) * 10) / 10;
  return n;
}

export function resolveModePreset(
  mode: LaserMode,
  stored?: LaserPresetsMap | null,
): LaserPresetFields {
  const builtIn = MODE_DEFAULTS[mode] || MODE_DEFAULTS.baldosa;
  const override = stored?.[mode] as Partial<LaserPresetFields & { speedMmMin?: number }> | undefined;
  if (!override) return { ...builtIn };

  const legacyMmMin = (override as { speedMmMin?: number }).speedMmMin;
  const speedMmS =
    override.speedMmS != null
      ? normalizeSpeedMmS(override.speedMmS, builtIn.speedMmS)
      : legacyMmMin != null
        ? normalizeSpeedMmS(legacyMmMin, builtIn.speedMmS, { legacyMmMin: true })
        : builtIn.speedMmS;

  return {
    sizeMm: override.sizeMm ?? builtIn.sizeMm,
    speedMmS,
    powerPercent: override.powerPercent ?? builtIn.powerPercent,
    passes: override.passes ?? builtIn.passes,
    material: override.material ?? builtIn.material,
    bitmapMode: override.bitmapMode ?? builtIn.bitmapMode,
    linesPerCm: override.linesPerCm ?? builtIn.linesPerCm,
    greyscale: override.greyscale ?? builtIn.greyscale,
    invert: override.invert ?? builtIn.invert,
    bidirectional: override.bidirectional ?? builtIn.bidirectional,
  };
}

export function defaultLaserParams(
  mode: LaserMode = "baldosa",
  storedPresets?: LaserPresetsMap | null,
): LaserParams {
  const base = resolveModePreset(mode, storedPresets);
  return {
    ...base,
    contrast: 1,
    brightness: 0,
    notes:
      mode === "baldosa"
        ? "XCS: Bitmap Stucki · Escala de grises ON · Invertir ON · Bidireccional."
        : "Valores del preset de material.",
    suggestedBy: "defaults",
  };
}

/**
 * Analiza la foto (media/contraste) y sugiere ajustes suaves.
 * Parte del preset calibrado (baldosa: 20% / 150 mm/s).
 */
export function suggestLaserParams(
  mode: LaserMode,
  quality?: PhotoQualityHints | null,
  storedPresets?: LaserPresetsMap | null,
): LaserParams {
  const base = defaultLaserParams(mode, storedPresets);
  const mean = quality?.mean ?? 128;
  const stdev = quality?.stdev ?? 50;
  const notes: string[] = [
    mode === "baldosa"
      ? "XCS: Stucki + grises + invertir."
      : "Preset de material.",
  ];

  let { speedMmS, powerPercent, contrast, brightness } = base;

  if (mode === "baldosa") {
    // Ajustes finos alrededor del preset real del taller (20% / 150).
    if (mean < 55) {
      powerPercent = Math.min(28, powerPercent + 4);
      brightness = 8;
      notes.push("Foto oscura: +potencia suave.");
    } else if (mean < 90) {
      powerPercent = Math.min(24, powerPercent + 2);
      brightness = 4;
      notes.push("Foto algo oscura: toque de potencia.");
    } else if (mean > 200) {
      powerPercent = Math.max(16, powerPercent - 3);
      brightness = -4;
      notes.push("Foto muy clara: menos potencia.");
    }
    if (stdev < 28) {
      contrast = 1.06;
      notes.push("Poco contraste: +6%.");
    }
  } else if (usesBitmapEngrave(mode)) {
    // Grabado de foto en madera: solo retoques suaves y nunca por encima del preset
    // más un poco (antes «menos potencia» podía subirla de 28 % a 45 %).
    if (mean < 55) {
      powerPercent = Math.min(base.powerPercent + 4, powerPercent + 4);
      brightness = 8;
      notes.push("Foto oscura: toque de potencia.");
    } else if (mean > 200) {
      powerPercent = Math.max(5, powerPercent - 3);
      brightness = -4;
      notes.push("Foto muy clara: algo menos de potencia.");
    }
    if (stdev < 28) contrast = 1.06;
  }
  // Corte (silueta): la potencia y la velocidad no dependen de la imagen.

  return {
    ...base,
    speedMmS: Math.round(speedMmS * 10) / 10,
    powerPercent: Math.round(powerPercent),
    contrast: Math.round(contrast * 100) / 100,
    brightness: Math.round(brightness),
    notes: notes.join(" "),
    suggestedBy: "photo-analysis",
  };
}

export function parseLaserParams(
  raw: string | null | undefined,
  mode: LaserMode = "baldosa",
  storedPresets?: LaserPresetsMap | null,
): LaserParams {
  const fallback = defaultLaserParams(mode, storedPresets);
  if (!raw?.trim()) return fallback;
  try {
    const data = JSON.parse(raw) as Partial<LaserParams> & { speedMmMin?: number };
    const speedMmS =
      data.speedMmS != null
        ? normalizeSpeedMmS(data.speedMmS, fallback.speedMmS)
        : normalizeSpeedMmS(data.speedMmMin, fallback.speedMmS, { legacyMmMin: true });
    return clampLaserParams({
      ...fallback,
      ...data,
      speedMmS,
      suggestedBy: data.suggestedBy || "manual",
    });
  } catch {
    return fallback;
  }
}

export function serializeLaserParams(params: LaserParams): string {
  return JSON.stringify(clampLaserParams(params));
}

export function clampLaserParams(params: LaserParams): LaserParams {
  const bitmapModes: BitmapMode[] = [
    "Grayscale",
    "Stucki",
    "Jarvis",
    "Floyd",
    "Atkinson",
    "Sierra",
    "Bayer",
  ];
  const bitmapMode = bitmapModes.includes(params.bitmapMode as BitmapMode)
    ? (params.bitmapMode as BitmapMode)
    : "Stucki";

  return {
    sizeMm: clamp(Math.round(Number(params.sizeMm) * 2) / 2, 10, 490),
    speedMmS: clamp(Math.round((Number(params.speedMmS) || 150) * 10) / 10, 0.5, MAX_SPEED_MM_S),
    powerPercent: clamp(Math.round(params.powerPercent), 1, 100),
    contrast: clamp(Number(params.contrast) || 1, 0.85, 1.35),
    brightness: clamp(Math.round(params.brightness), -30, 30),
    passes: clamp(Math.round(params.passes) || 1, 1, 4),
    material: String(params.material || "Baldosa").slice(0, 80),
    bitmapMode,
    linesPerCm: clamp(Math.round(params.linesPerCm) || 100, 20, 300),
    greyscale: Boolean(params.greyscale),
    invert: Boolean(params.invert),
    bidirectional: Boolean(params.bidirectional),
    notes: String(params.notes || "").slice(0, 400),
    suggestedBy: params.suggestedBy || "manual",
  };
}

export function laserParamsFromForm(
  form: FormData,
  mode: LaserMode = "baldosa",
  storedPresets?: LaserPresetsMap | null,
  opts?: { /** Leer checkboxes XCS aunque el modo no sea bitmap (LightMarfil Avanzado). */ readCheckboxes?: boolean },
): LaserParams {
  const base = defaultLaserParams(mode, storedPresets);
  // Lo que escribe la usuaria se respeta (mm/s); nada de convertir desde mm/min.
  const speedRaw = Number(form.get("speedMmS") || base.speedMmS);
  const bitmapModes: BitmapMode[] = [
    "Grayscale",
    "Stucki",
    "Jarvis",
    "Floyd",
    "Atkinson",
    "Sierra",
    "Bayer",
  ];
  const rawBitmapMode = String(form.get("bitmapMode") || base.bitmapMode);
  const bitmapMode = bitmapModes.includes(rawBitmapMode as BitmapMode)
    ? (rawBitmapMode as BitmapMode)
    : base.bitmapMode;

  const bitmapUi = opts?.readCheckboxes === true || usesBitmapEngrave(mode);

  return clampLaserParams({
    sizeMm: Number(form.get("sizeMm") || base.sizeMm),
    speedMmS: Number.isFinite(speedRaw) && speedRaw > 0 ? speedRaw : base.speedMmS,
    powerPercent: Number(form.get("powerPercent") || base.powerPercent),
    contrast: Number(form.get("contrast") || base.contrast),
    brightness: Number(
      form.has("brightness") ? form.get("brightness") : base.brightness,
    ),
    passes: Number(form.get("passes") || base.passes),
    material: String(form.get("material") || base.material),
    bitmapMode,
    linesPerCm: form.has("linesPerCm")
      ? Number(form.get("linesPerCm") || base.linesPerCm)
      : base.linesPerCm,
    // Checkboxes desmarcados no viajan en FormData: ausencia = false si UI bitmap/avanzado.
    greyscale: bitmapUi ? form.get("greyscale") === "on" : base.greyscale,
    invert: bitmapUi ? form.get("invert") === "on" : base.invert,
    bidirectional: bitmapUi ? form.get("bidirectional") === "on" : base.bidirectional,
    notes: String(form.get("notes") || ""),
    suggestedBy: "manual",
  });
}

/**
 * Valores de láser para lo que de verdad sale del archivo (A2 del informe):
 * tamaño y material del producto elegido; potencia/velocidad del modo que toca
 * (una silueta de llavero se corta con los valores de corte, no con los de grabado).
 * Los retoques según el brillo de la foto solo se aplican al grabado de fotos.
 */
export function paramsForOutput(
  mode: LaserMode,
  kind: "bitmap" | "vector",
  storedPresets?: LaserPresetsMap | null,
  quality?: PhotoQualityHints | null,
): LaserParams {
  const source = recipeSourceMode(mode, kind);
  const product = resolveModePreset(mode, storedPresets);
  const base =
    kind === "bitmap"
      ? suggestLaserParams(source, quality, storedPresets)
      : defaultLaserParams(source, storedPresets);
  const operation = operationFor(mode, kind);
  return {
    ...base,
    sizeMm: product.sizeMm,
    material: product.material,
    notes:
      operation === "cut"
        ? "XCS: Cortar."
        : operation === "engrave-vector"
          ? "XCS: Grabar (relleno)."
          : base.notes,
  };
}

/** Comentario embebido en el SVG (XCS no lo lee; queda como referencia). */
export function svgLaserComment(params: LaserParams, operation?: LaserOperation): string {
  const photo = operation == null || operation === "engrave-photo";
  return [
    "El Rincon de Marfil · xTool S1 / XCS",
    operation === "cut" ? "Proceso: Cortar" : operation === "engrave-vector" ? "Proceso: Grabar" : "",
    `Tamaño: ${params.sizeMm} mm`,
    `Velocidad: ${params.speedMmS} mm/s`,
    `Potencia: ${params.powerPercent}%`,
    `Pasadas: ${params.passes}`,
    photo ? `Bitmap: ${params.bitmapMode}` : "",
    photo ? `Líneas/cm: ${params.linesPerCm}` : "",
    photo ? `Grises: ${params.greyscale ? "ON" : "OFF"}` : "",
    photo ? `Invertir: ${params.invert ? "ON" : "OFF"}` : "",
    photo ? `Bidireccional: ${params.bidirectional ? "ON" : "OFF"}` : "",
    `Material: ${params.material}`,
    params.notes ? `Nota: ${params.notes}` : "",
  ]
    .filter(Boolean)
    .join(" · ");
}

/** true = grabado fotográfico (embeber PNG en SVG estilo XCS). */
export function usesBitmapEngrave(mode: LaserMode) {
  return (
    mode === "baldosa" ||
    mode === "iman-nevera" ||
    mode === "libreta" ||
    mode === "marco" ||
    mode === "portabotellas" ||
    mode === "llavero"
  );
}

function clamp(n: number, min: number, max: number) {
  if (!Number.isFinite(n)) return min;
  return Math.min(max, Math.max(min, n));
}
