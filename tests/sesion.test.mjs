import { test } from "node:test";
import assert from "node:assert/strict";
import { leerSesion, escribirSesion } from "../src/sesion.ts";
const datos = new Map();
globalThis.localStorage = {
  getItem: (clave) => datos.get(clave) ?? null,
  setItem: (clave, valor) => datos.set(clave, valor),
};

test("restaura carpeta, pestañas y contenido sin guardar", () => {
  datos.clear();
  const sesion = {
    version: 1, carpeta: "/proyecto", actual: 1,
    division: { orientacion: "lado", principal: 0, secundaria: 1, activa: "secundaria" },
    documentos: [
      { ruta: "/proyecto/a.txt", guardado: "guardado", contenido: "editado" },
      { ruta: null, guardado: "", contenido: "sin guardar" },
    ],
  };
  escribirSesion(sesion);
  assert.deepEqual(leerSesion(), sesion);
});

test("rechaza divisiones que apuntan a una pestaña inexistente", () => {
  datos.clear();
  escribirSesion({
    version: 1, carpeta: null, actual: 0,
    documentos: [{ ruta: null, guardado: "", contenido: "texto" }],
    division: { orientacion: "lado", principal: 0, secundaria: 2, activa: "principal" },
  });
  assert.throws(() => leerSesion(), /división de sesión inválida/);
});

test("rechaza datos dañados sin sobrescribir el respaldo", () => {
  datos.clear();
  const corrupto = JSON.stringify({ version: 1, carpeta: null, actual: 3, documentos: [] });
  datos.set("dazt-sesion-v1", corrupto);
  assert.throws(() => leerSesion(), /sesión inválido/);
  assert.equal(datos.get("dazt-sesion-v1"), corrupto);
});
