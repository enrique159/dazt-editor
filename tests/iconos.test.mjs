import { test } from "node:test";
import assert from "node:assert/strict";
import {
  baseRuta,
  esTemaIconos,
  extensionDe,
  iconoPara,
  resolverMaterial,
} from "../src/iconos.ts";

const datos = new Map();
globalThis.localStorage = {
  getItem: (clave) => datos.get(clave) ?? null,
  setItem: (clave, valor) => datos.set(clave, valor),
};

test("baseRuta usa el último segmento con / o \\", () => {
  assert.equal(baseRuta("/a/b/c.rs"), "c.rs");
  assert.equal(baseRuta("C:\\a\\Dockerfile"), "Dockerfile");
  assert.equal(baseRuta("solo"), "solo");
});

test("extensionDe ignora el punto inicial y minúsculas", () => {
  assert.equal(extensionDe("main.RS"), "rs");
  assert.equal(extensionDe("sin-extension"), "");
  assert.equal(extensionDe(".gitignore"), "");
});

test("esTemaIconos solo acepta los tres temas", () => {
  assert.equal(esTemaIconos("material"), true);
  assert.equal(esTemaIconos("vscode"), true);
  assert.equal(esTemaIconos("dazt"), true);
  assert.equal(esTemaIconos("devicon"), false);
});

const manifiesto = {
  iconDefinitions: {
    file: { iconPath: "./../icons/file.svg" },
    folder: { iconPath: "./../icons/folder.svg" },
    folder_open: { iconPath: "./../icons/folder-open.svg" },
    rust: { iconPath: "./../icons/rust.svg" },
    docker: { iconPath: "./../icons/docker.svg" },
  },
  file: "file",
  folder: "folder",
  folderExpanded: "folder_open",
  fileExtensions: { rs: "rust" },
  fileNames: { dockerfile: "docker" },
};

test("resolverMaterial prioriza nombre exacto, extensión y repliegue", () => {
  assert.equal(resolverMaterial(manifiesto, "Dockerfile", false, false, false), "iconos/material/docker.svg");
  assert.equal(resolverMaterial(manifiesto, "main.rs", false, false, false), "iconos/material/rust.svg");
  assert.equal(resolverMaterial(manifiesto, "raro.zzz", false, false, false), "iconos/material/file.svg");
});

test("resolverMaterial distingue carpeta abierta y cerrada", () => {
  assert.equal(resolverMaterial(manifiesto, "src", true, false, false), "iconos/material/folder.svg");
  assert.equal(resolverMaterial(manifiesto, "src", true, true, false), "iconos/material/folder-open.svg");
});

test("iconoPara cae al símbolo integrado sin datos cargados", () => {
  datos.clear();
  assert.equal(iconoPara("main.rs", "/p/main.rs", false, false), "#i-file");
  assert.equal(iconoPara("src", "/p/src", true, true), "#i-folder");
});
