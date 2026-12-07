# dazt-editor (Tauri v2) — atajos de desarrollo.
# Uso: `make <objetivo>`. `make help` lista los objetivos.

.PHONY: help install dev build test test-front test-back clippy fmt fmt-check clean ci

help: ## Muestra esta ayuda
	@grep -E '^[a-zA-Z_-]+:.*?## .*$$' $(MAKEFILE_LIST) | sort | awk 'BEGIN {FS = ":.*?## "}; {printf "  \033[32m%-12s\033[0m %s\n", $$1, $$2}'

install: ## Instala dependencias del frontend
	npm install

dev: ## Corre en modo desarrollo (Vite + ventana Tauri)
	npm run tauri dev

build: ## Compila el instalador release (.dmg/.deb/.msi según el SO)
	npm run tauri build

test-front: ## Tipos y pruebas del frontend
	npx tsc --noEmit
	npm test

test-back: ## Tests del backend Rust
	cargo test --manifest-path src-tauri/Cargo.toml

test: test-front test-back ## Todo lo testeable sin empaquetar

clippy: ## Linter estricto del backend (obligatorio en verde antes de abrir PR)
	cargo clippy --manifest-path src-tauri/Cargo.toml --all-targets -- -D warnings

fmt: ## Formatea el backend Rust con rustfmt
	cargo fmt --manifest-path src-tauri/Cargo.toml

fmt-check: ## Verifica el formato sin modificar archivos (lo que corre el CI)
	cargo fmt --manifest-path src-tauri/Cargo.toml -- --check

clean: ## Borra artefactos de compilación (conserva node_modules)
	rm -rf dist src-tauri/target

ci: fmt-check clippy test build ## Puerta de PR: formato + clippy + tests + bundle
