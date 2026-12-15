/** Dibujos sencillos de cada producto para las tarjetas del paso 1. */

import type { ProductIcon as Kind } from "@/lib/products";

const DARK = "#26221f";
const CREAM = "#f3ede2";
const WOOD = "#d8b98c";
const WOOD_DARK = "#8a6440";
const LINE = "#2a221c";

/** Paisaje claro sobre fondo oscuro (foto grabada). */
function PhotoMark({ x, y, s, dark = true }: { x: number; y: number; s: number; dark?: boolean }) {
  const fg = dark ? CREAM : WOOD_DARK;
  return (
    <g transform={`translate(${x} ${y}) scale(${s})`}>
      <circle cx="13" cy="9" r="4" fill={fg} />
      <path d="M2 26 L11 15 L17 21 L22 16 L30 26 Z" fill={fg} />
    </g>
  );
}

export function ProductIcon({ kind, className = "" }: { kind: Kind; className?: string }) {
  return (
    <svg viewBox="0 0 72 72" className={className} aria-hidden="true">
      {kind === "tile" && (
        <>
          <rect x="10" y="10" width="52" height="52" rx="4" fill={DARK} />
          <PhotoMark x={18} y={20} s={1.15} />
        </>
      )}
      {kind === "magnet-photo" && (
        <>
          <rect x="16" y="16" width="40" height="40" rx="5" fill={DARK} />
          <PhotoMark x={22} y={24} s={0.9} />
          <rect x="28" y="8" width="16" height="7" rx="2" fill="#9a9a9a" />
        </>
      )}
      {kind === "frame" && (
        <>
          <rect x="8" y="12" width="56" height="48" rx="3" fill={WOOD} stroke={WOOD_DARK} strokeWidth="2" />
          <rect x="18" y="21" width="36" height="30" fill="#efe3cf" stroke={WOOD_DARK} strokeWidth="1.5" />
          <PhotoMark x={21} y={24} s={0.95} dark={false} />
        </>
      )}
      {kind === "bottle" && (
        <>
          <rect x="10" y="40" width="52" height="22" rx="3" fill={WOOD} stroke={WOOD_DARK} strokeWidth="2" />
          <path d="M30 6 h12 v10 q6 4 6 12 v14 h-24 v-14 q0 -8 6 -12 z" fill="#6f8f6a" stroke={LINE} strokeWidth="1.5" />
          <PhotoMark x={22} y={44} s={0.75} dark={false} />
        </>
      )}
      {kind === "notebook" && (
        <>
          <rect x="16" y="8" width="42" height="56" rx="3" fill={WOOD} stroke={WOOD_DARK} strokeWidth="2" />
          {[16, 26, 36, 46, 56].map((y) => (
            <circle key={y} cx="16" cy={y} r="3" fill="none" stroke={LINE} strokeWidth="2" />
          ))}
          <PhotoMark x={25} y={22} s={0.9} dark={false} />
        </>
      )}
      {kind === "keychain" && (
        <>
          <circle cx="36" cy="12" r="7" fill="none" stroke="#8b8b8b" strokeWidth="3" />
          <path
            d="M36 19 c-4 0 -6 4 -9 6 c-5 -6 -12 -3 -12 4 c0 5 4 7 6 9 c-3 6 -3 13 1 18 c5 6 23 6 28 0 c4 -5 4 -12 1 -18 c2 -2 6 -4 6 -9 c0 -7 -7 -10 -12 -4 c-3 -2 -5 -6 -9 -6 z"
            fill={WOOD}
            stroke={WOOD_DARK}
            strokeWidth="2"
          />
          <circle cx="36" cy="22" r="2.6" fill="#fff" stroke={WOOD_DARK} strokeWidth="1.5" />
          <circle cx="30" cy="40" r="2.2" fill={LINE} />
          <circle cx="42" cy="40" r="2.2" fill={LINE} />
          <path d="M33 47 q3 3 6 0" fill="none" stroke={LINE} strokeWidth="2" />
        </>
      )}
      {kind === "cutout" && (
        <>
          <path
            d="M36 60 C14 44 8 32 14 22 C20 12 32 14 36 24 C40 14 52 12 58 22 C64 32 58 44 36 60 Z"
            fill={WOOD}
            stroke={LINE}
            strokeWidth="2"
            strokeDasharray="5 3"
          />
        </>
      )}
      {kind === "magnet-wood" && (
        <>
          <path
            d="M36 8 L43 26 L62 27 L47 39 L52 58 L36 47 L20 58 L25 39 L10 27 L29 26 Z"
            fill={WOOD}
            stroke={LINE}
            strokeWidth="2"
            strokeDasharray="5 3"
          />
          <circle cx="36" cy="36" r="5" fill="#9a9a9a" />
        </>
      )}
      {kind === "auto" && (
        <>
          <circle cx="36" cy="36" r="27" fill="#efe6f7" stroke={LINE} strokeWidth="2" />
          <text x="36" y="47" textAnchor="middle" fontSize="32" fontWeight="700" fill={LINE} fontFamily="Georgia, serif">
            ?
          </text>
        </>
      )}
    </svg>
  );
}
