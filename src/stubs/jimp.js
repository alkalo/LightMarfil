// Sustituto vacío de Jimp para el navegador.
// potrace lo usa solo para leer ficheros de imagen; LightMarfil le pasa la
// luminancia ya calculada (ver src/lib/convert/trace.ts), así que nunca se llama.
function Jimp() {
  throw new Error("Jimp no está disponible en el navegador.");
}
Jimp.read = function read(_target, cb) {
  const err = new Error("Jimp no está disponible en el navegador.");
  if (typeof cb === "function") cb(err);
  return Promise.reject(err);
};
module.exports = Jimp;
