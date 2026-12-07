import { defineConfig } from "vite";

const host = process.env.TAURI_DEV_HOST;

// Configuración vanilla recomendada por Tauri para Vite.
export default defineConfig({
  clearScreen: false,
  server: {
    port: 1420,
    strictPort: true,
    host: host || false,
    hmr: host ? { protocol: "ws", host, port: 1421 } : undefined,
    watch: { ignored: ["**/src-tauri/**"] },
  },
  build: {
    // es2020 en vez del safari13 de la plantilla: esbuild no sabe emitir
    // safari13 para la sintaxis de Monaco, y es2020 corre en todos los
    // webviews soportados por Tauri.
    target: "es2020",
    minify: !process.env.TAURI_ENV_DEBUG ? "esbuild" : false,
    sourcemap: !!process.env.TAURI_ENV_DEBUG,
  },
});
