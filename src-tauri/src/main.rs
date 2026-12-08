//! dazt-editor en Tauri: comandos de archivos y PTY para el frontend.

mod archivos;
mod busqueda;
mod ext_runtime;
mod extensiones;
mod git;
mod lsp;
mod menu;
mod pty;

use tauri::{Emitter, Manager};

// --- Archivos ---

#[tauri::command]
fn listar_dir(ruta: String) -> Result<Vec<archivos::Entrada>, String> {
    archivos::listar(&ruta).map_err(|e| e.to_string())
}

#[tauri::command]
fn leer_archivo(ruta: String) -> Result<String, String> {
    archivos::leer(&ruta).map_err(|e| e.to_string())
}

#[tauri::command]
fn leer_archivo_opcional(ruta: String) -> Result<Option<String>, String> {
    archivos::leer_opcional(&ruta).map_err(|e| e.to_string())
}

#[tauri::command]
fn escribir_archivo(
    ruta: String,
    contenido: String,
    esperado: Option<String>,
) -> Result<(), String> {
    archivos::escribir(&ruta, &contenido, esperado.as_deref()).map_err(|e| e.to_string())
}

#[tauri::command]
fn renombrar_archivo(ruta: String, nuevo: String) -> Result<String, String> {
    archivos::renombrar(&ruta, &nuevo).map_err(|e| e.to_string())
}

#[tauri::command]
fn duplicar_archivo(ruta: String) -> Result<String, String> {
    archivos::duplicar(&ruta).map_err(|e| e.to_string())
}

#[tauri::command]
fn eliminar_archivo(ruta: String) -> Result<(), String> {
    archivos::eliminar(&ruta).map_err(|e| e.to_string())
}

#[tauri::command]
fn revelar_archivo(ruta: String) -> Result<(), String> {
    archivos::revelar(&ruta).map_err(|e| e.to_string())
}

#[tauri::command]
async fn buscar_proyecto(
    carpeta: String,
    consulta: String,
    expresion: bool,
    mayusculas: bool,
) -> Result<busqueda::Resultado, String> {
    tauri::async_runtime::spawn_blocking(move || {
        busqueda::buscar(&carpeta, &consulta, expresion, mayusculas)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn archivos_proyecto(carpeta: String) -> Result<busqueda::ListaArchivos, String> {
    tauri::async_runtime::spawn_blocking(move || busqueda::listar(&carpeta))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn lsp_iniciar(
    app: tauri::AppHandle,
    sesion: String,
    carpeta: String,
    ejecutable: String,
    argumentos: Vec<String>,
) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        app.state::<lsp::Estado>()
            .iniciar(app.clone(), sesion, carpeta, ejecutable, argumentos)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn lsp_enviar(
    app: tauri::AppHandle,
    sesion: String,
    contenido: serde_json::Value,
) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        app.state::<lsp::Estado>().enviar(&sesion, contenido)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn lsp_detener(app: tauri::AppHandle, sesion: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || app.state::<lsp::Estado>().detener(&sesion))
        .await
        .map_err(|e| e.to_string())?
}

#[derive(Default)]
struct EstadoExtensiones(std::sync::Mutex<()>);

#[derive(serde::Deserialize)]
struct SolicitudExtension {
    accion: String,
    id: Option<String>,
    comando: Option<String>,
    manifiesto: Option<String>,
    modulo: Option<String>,
    habilitada: Option<bool>,
    texto: Option<String>,
}

#[tauri::command]
async fn extensiones_accion(
    app: tauri::AppHandle,
    solicitud: SolicitudExtension,
) -> Result<serde_json::Value, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let SolicitudExtension {
            accion,
            id,
            comando,
            manifiesto,
            modulo,
            habilitada,
            texto,
        } = solicitud;
        let estado = app.state::<EstadoExtensiones>();
        let _guardia = estado.0.lock().map_err(|e| e.to_string())?;
        let base = app
            .path()
            .app_data_dir()
            .map_err(|e| e.to_string())?
            .join("extensions-v1");
        let resultado = match accion.as_str() {
            "listar" => {
                serde_json::to_value(extensiones::listar(&base)?).map_err(|e| e.to_string())?
            }
            "instalar" => {
                extensiones::instalar(
                    &base,
                    std::path::Path::new(manifiesto.as_deref().ok_or("falta manifiesto")?),
                    std::path::Path::new(modulo.as_deref().ok_or("falta módulo")?),
                )?;
                serde_json::Value::Null
            }
            "habilitar" => {
                extensiones::habilitar(
                    &base,
                    id.as_deref().ok_or("falta identificador")?,
                    habilitada.ok_or("falta estado")?,
                )?;
                serde_json::Value::Null
            }
            "ejecutar" => serde_json::to_value(extensiones::ejecutar(
                &base,
                id.as_deref().ok_or("falta identificador")?,
                comando.as_deref().ok_or("falta comando")?,
                texto.as_deref(),
            )?)
            .map_err(|e| e.to_string())?,
            "eliminar" => {
                extensiones::eliminar(&base, id.as_deref().ok_or("falta identificador")?)?;
                serde_json::Value::Null
            }
            _ => return Err("acción de extensión desconocida".into()),
        };
        Ok(resultado)
    })
    .await
    .map_err(|e| e.to_string())?
}

// --- PTY ---

#[tauri::command]
fn pty_iniciar(app: tauri::AppHandle, cwd: Option<String>) -> Result<u32, String> {
    app.state::<pty::Estado>().iniciar(app.clone(), cwd)
}

#[tauri::command]
fn pty_escribir(id: u32, datos: Vec<u8>, estado: tauri::State<pty::Estado>) -> Result<(), String> {
    estado.escribir(id, &datos)
}

#[tauri::command]
fn pty_redimensionar(
    id: u32,
    columnas: u16,
    filas: u16,
    estado: tauri::State<pty::Estado>,
) -> Result<(), String> {
    estado.redimensionar(id, columnas, filas)
}

#[tauri::command]
fn pty_reiniciar(app: tauri::AppHandle, id: u32, cwd: Option<String>) -> Result<(), String> {
    app.state::<pty::Estado>().reiniciar(app.clone(), id, cwd)
}

#[tauri::command]
fn pty_cerrar(id: u32, estado: tauri::State<pty::Estado>) -> Result<(), String> {
    estado.cerrar(id)
}

#[tauri::command]
async fn git_estado(carpeta: String) -> Result<git::EstadoGit, String> {
    tauri::async_runtime::spawn_blocking(move || git::estado(&carpeta))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn git_accion(
    carpeta: String,
    accion: String,
    argumento: Option<String>,
    fragmento: Option<usize>,
    version: Option<String>,
) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let valor = argumento.as_deref().unwrap_or("");
        match accion.as_str() {
            "preparar" => git::preparar(&carpeta, valor).map(|_| String::new()),
            "retirar" => git::retirar(&carpeta, valor).map(|_| String::new()),
            "diff" => git::diferencia(&carpeta, valor, false),
            "diff_preparado" => git::diferencia(&carpeta, valor, true),
            "diff_gutter" => git::diferencia_gutter(&carpeta, valor),
            "preparar_fragmento" | "retirar_fragmento" => git::aplicar_fragmento(
                &carpeta,
                valor,
                accion == "retirar_fragmento",
                fragmento.ok_or("falta el fragmento")?,
                version.as_deref().ok_or("falta la versión del diff")?,
            )
            .map(|_| String::new()),
            "commit" => git::confirmar(&carpeta, valor).map(|_| String::new()),
            "ramas" => git::ramas(&carpeta)
                .and_then(|ramas| serde_json::to_string(&ramas).map_err(|e| e.to_string())),
            "cambiar_rama" => git::cambiar_rama(&carpeta, valor, false).map(|_| String::new()),
            "crear_rama" => git::cambiar_rama(&carpeta, valor, true).map(|_| String::new()),
            "ramas_detalle" => git::ramas_detalle(&carpeta)
                .and_then(|ramas| serde_json::to_string(&ramas).map_err(|e| e.to_string())),
            "stash_lista" => git::stash_lista(&carpeta)
                .and_then(|guardados| serde_json::to_string(&guardados).map_err(|e| e.to_string())),
            "stash_aplicar" => valor
                .parse::<usize>()
                .map_err(|_| "índice de guardado inválido".to_string())
                .and_then(|indice| git::stash_aplicar(&carpeta, indice))
                .map(|_| String::new()),
            "historial" => git::historial(&carpeta),
            "pull" => git::remoto(&carpeta, false),
            "push" => git::remoto(&carpeta, true),
            _ => Err("acción de Git desconocida".into()),
        }
    })
    .await
    .map_err(|e| e.to_string())?
}

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .manage(pty::Estado::nuevo())
        .manage(lsp::Estado::nuevo())
        .manage(EstadoExtensiones::default())
        .setup(|app| {
            let menu = menu::crear(app.handle())?;
            app.set_menu(menu)?;
            Ok(())
        })
        .on_menu_event(|app, event| {
            let id = event.id().as_ref();
            if menu::accion_permitida(id) {
                if let Err(error) = app.emit_to("main", "menu-accion", id) {
                    eprintln!("no se pudo enviar la acción del menú: {error}");
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            listar_dir,
            buscar_proyecto,
            archivos_proyecto,
            extensiones_accion,
            lsp_iniciar,
            lsp_enviar,
            lsp_detener,
            leer_archivo,
            leer_archivo_opcional,
            escribir_archivo,
            renombrar_archivo,
            duplicar_archivo,
            eliminar_archivo,
            revelar_archivo,
            pty_iniciar,
            pty_escribir,
            pty_redimensionar,
            pty_reiniciar,
            pty_cerrar,
            git_estado,
            git_accion,
            menu::actualizar_tema_menu
        ])
        .run(tauri::generate_context!())
        .expect("error al arrancar dazt-editor");
}
