# LightMarfil

Prepara fotos y dibujos para el láser xTool S1 (XCS): baldosas, imanes,
marcos, portabotellas, libretas, llaveros y siluetas recortadas.

Funciona **entera en el navegador**: no hay servidor ni base de datos y las
fotos no salen del ordenador.

Web: <https://alkalo.github.io/LightMarfil/>

## Cómo se usa (tres pasos)

1. **¿Qué vas a hacer?** Eliges la pieza (baldosa, imán, llavero…). Cada pieza
   trae su tamaño y sus valores de láser. Si no lo sabes, «Otra cosa o no lo
   sé» decide si es foto o dibujo.
2. **La foto.** Botón grande para elegirla, o arrastrarla a la página, o
   pegarla con Ctrl + V. Hay una ayuda para fotos que llegan por WhatsApp.
3. **Revisa y descarga.** Se ve la foto y cómo quedará (simulación del grabado
   o la pieza recortada). Ajustes sencillos: encuadre, acercar, claridad,
   realzar detalles; en dibujos, detalle y grosor de líneas; en llaveros,
   agujero para la anilla y borde. Al descargar aparece la **receta para XCS**
   (proceso, potencia, velocidad, pasadas…), que se puede imprimir o copiar,
   porque XCS no lee esos valores del archivo.

El trabajo se guarda solo en el navegador: si se cierra la pestaña, al volver
se puede seguir con la pieza a medias.

«Opciones para expertos» (plegado) tiene: retocar a mano con el editor (mover,
girar, borrar piezas), cambiar los valores del láser de una pieza o guardarlos
para las próximas, forzar foto o silueta, tamaño del agujero del llavero,
descargar DXF o PNG, y guardar o cargar una copia de los ajustes.

## Ajustes del taller

Los valores de fábrica de cada pieza están en `src/lib/laser-params.ts`
(`MODE_DEFAULTS`) y `src/lib/presets.ts`. Los que se guardan desde la web
(«Guardar para las próximas») quedan en el navegador (`localStorage`) y se
pueden exportar e importar como archivo JSON.

## Desarrollo

```powershell
npm install
npm run dev
```

`npm run build` genera la web estática en `dist/`, que se puede subir a
cualquier hosting estático (GitHub Pages, Cloudflare Pages, Netlify…).

## Publicación

Cada `git push` a `main` publica la web en GitHub Pages con
`.github/workflows/deploy.yml`.

## Cómo funciona por dentro

- `src/components/wizard/`: el asistente de tres pasos.
- `src/components/lightmarfil-app.tsx`: el editor para retocar a mano.
- `src/lib/convert/`: la conversión, que corre en un Web Worker
  (`job.ts`). Reproduce lo que hacía `sharp` en el servidor, en el mismo orden
  que libvips: gris en luz lineal, ampliar con Catmull-Rom, reducir con
  Lanczos3, enfocar y normalizar sobre L*. Las fotos se incrustan en el SVG a
  12,5 px/mm como mínimo (o a las líneas/cm de la receta, si son más), y la
  vista previa simula el tramado Stucki.
- `potrace` hace el trazado vectorial.

## Licencia

LightMarfil se distribuye bajo la **GPL-2.0-or-later** (ver `LICENSE`),
porque incluye `potrace` (GPL-2.0) en la web publicada.
