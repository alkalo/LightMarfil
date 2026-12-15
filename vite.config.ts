import { fileURLToPath, URL } from "node:url";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

const jimpStub = fileURLToPath(new URL("./src/stubs/jimp.js", import.meta.url));

export default defineConfig({
  // Rutas relativas: la web funciona igual en GitHub Pages (/LightMarfil/),
  // en un dominio propio o abriendo dist/ desde cualquier hosting estático.
  base: "./",
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
      // potrace solo usa Jimp para leer ficheros; aquí le damos los píxeles ya leídos.
      jimp: jimpStub,
    },
  },
  worker: {
    format: "es",
  },
  optimizeDeps: {
    include: ["potrace/lib/Potrace", "potrace/lib/types/Bitmap"],
  },
});
