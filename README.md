# LightMarfil

Convierte fotos y dibujos en SVG o DXF listos para el láser xTool S1 (XCS).
Es la herramienta LightMarfil del panel de El Rincón de Marfil, sacada a una
web propia que funciona **entera en el navegador**: no hay servidor ni base de
datos y las fotos no salen del ordenador.

## Cómo se usa

1. **Subir imagen.** En modo Automático, LightMarfil mira si es una foto o un
   dibujo:
   - **Foto** → grabado bitmap para baldosa (Stucki, grises, invertir).
   - **Dibujo en blanco y negro** → vector para corte o llavero.
2. Revisa el mensaje «Detectado: …». Mueve, escala o gira la pieza. Usa
   «Desagrupar» para separar piezas y «Borrar» para quitar las que sobren.
3. **Descargar SVG** (o DXF) y ábrelo en XCS.

Los ajustes técnicos (velocidad, potencia, pasadas, líneas/cm…) están en
«Avanzado».

## Ajustes del taller

Los valores por defecto de cada modo están en `src/lib/laser-params.ts`
(`MODE_DEFAULTS`). Para cambiar alguno sin tocar ese fichero, edítalo en
`src/lib/presets.ts`, por ejemplo:

```ts
export const LASER_PRESETS: LaserPresetsMap = {
  baldosa: { powerPercent: 22, speedMmS: 140 },
};
```

## Desarrollo

```powershell
npm install
npm run dev
```

`npm run build` genera la web estática en `dist/`, que se puede subir a
cualquier hosting estático (GitHub Pages, Cloudflare Pages, Netlify…).

## Publicación

Cada `git push` a `main` publica la web en GitHub Pages con
`.github/workflows/deploy.yml` (en el repositorio: Settings → Pages → Source:
GitHub Actions).

## Cómo funciona por dentro

- `src/components/lightmarfil-app.tsx`: el editor (el mismo de la tienda).
- `src/lib/convert/`: la conversión, que corre en un Web Worker. Reproduce lo
  que hacía `sharp` en el servidor, en el mismo orden que libvips: gris en luz
  lineal, ampliar con Catmull-Rom, reducir con Lanczos3, enfocar y normalizar
  sobre L*. Se comprobó contra el servidor con las mismas imágenes: el vector
  coincide en un 98–99,9 % de los píxeles.
- `potrace` (GPL-2.0, ver `POTRACE-LICENSE.txt`) hace el trazado vectorial.
