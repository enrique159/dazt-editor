import { test } from "node:test";
import assert from "node:assert/strict";
import { analizarDiff } from "../src/gutter.ts";

test("fragmento mixto marca modificación en el rango nuevo", () => {
  const diff = [
    "diff --git a/f.txt b/f.txt",
    "--- a/f.txt",
    "+++ b/f.txt",
    "@@ -1,3 +1,4 @@",
    " uno",
    "-dos",
    "+DOS",
    "+extra",
    " tres",
    "",
  ].join("\n");
  assert.deepEqual(analizarDiff(diff), [{ linea: 1, hasta: 4, clase: "modificado" }]);
});

test("fragmento solo con añadidos marca líneas nuevas", () => {
  const diff = "@@ -5,0 +6,2 @@\n+seis\n+siete\n";
  assert.deepEqual(analizarDiff(diff), [{ linea: 6, hasta: 7, clase: "nuevo" }]);
});

test("fragmento solo con borrados señala la línea vecina", () => {
  assert.deepEqual(analizarDiff("@@ -3,2 +2,0 @@\n-tres\n-cuatro\n"), [
    { linea: 2, hasta: 2, clase: "eliminado" },
  ]);
  assert.deepEqual(analizarDiff("@@ -1,2 +0,0 @@\n-uno\n-dos\n"), [
    { linea: 1, hasta: 1, clase: "eliminado" },
  ]);
});

test("varios fragmentos y aviso de salto de línea final", () => {
  const diff = [
    "@@ -1 +1 @@",
    "-uno",
    "+UNO",
    "\\ No newline at end of file",
    "@@ -10,0 +11,2 @@",
    "+once",
    "+doce",
    "",
  ].join("\n");
  assert.deepEqual(analizarDiff(diff), [
    { linea: 1, hasta: 1, clase: "modificado" },
    { linea: 11, hasta: 12, clase: "nuevo" },
  ]);
});

test("archivo nuevo contra vacío y diff vacío", () => {
  const diff = [
    "diff --git a/dev/null b/nuevo.txt",
    "--- /dev/null",
    "+++ b/nuevo.txt",
    "@@ -0,0 +1,2 @@",
    "+a",
    "+b",
    "",
  ].join("\n");
  assert.deepEqual(analizarDiff(diff), [{ linea: 1, hasta: 2, clase: "nuevo" }]);
  assert.deepEqual(analizarDiff(""), []);
});
