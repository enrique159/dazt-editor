//! Menú nativo compartido por la barra de macOS y las ventanas de escritorio.

use tauri::menu::{CheckMenuItem, Menu, MenuBuilder, MenuItem, SubmenuBuilder};
use tauri::{AppHandle, Manager, State};

const TEMAS: [(&str, &str); 5] = [
    ("sistema", "Sistema"),
    ("bosque", "Bosque"),
    ("medianoche", "Medianoche"),
    ("papel", "Papel"),
    ("nieve", "Nieve"),
];

pub struct EstadoMenu {
    temas: Vec<(String, CheckMenuItem<tauri::Wry>)>,
}

pub fn crear(app: &AppHandle) -> tauri::Result<Menu<tauri::Wry>> {
    let accion =
        |id: &str, texto: &str, atajo: Option<&str>| MenuItem::with_id(app, id, texto, true, atajo);
    let archivo = SubmenuBuilder::new(app, "Archivo")
        .item(&accion(
            "abrir-rapido",
            "Abrir archivo rápidamente…",
            Some("CmdOrCtrl+P"),
        )?)
        .item(&accion(
            "archivo-nuevo",
            "Nuevo archivo",
            Some("CmdOrCtrl+N"),
        )?)
        .item(&accion(
            "archivo-abrir",
            "Abrir archivo…",
            Some("CmdOrCtrl+O"),
        )?)
        .item(&accion(
            "archivo-carpeta",
            "Abrir carpeta…",
            Some("CmdOrCtrl+Shift+O"),
        )?)
        .separator()
        .item(&accion("archivo-guardar", "Guardar", Some("CmdOrCtrl+S"))?)
        .item(&accion(
            "archivo-guardar-como",
            "Guardar como…",
            Some("CmdOrCtrl+Shift+S"),
        )?)
        .separator()
        .item(&accion(
            "archivo-cerrar",
            "Cerrar pestaña",
            Some("CmdOrCtrl+W"),
        )?)
        .build()?;

    let edicion = SubmenuBuilder::new(app, "Edición")
        .item(&accion(
            "lenguaje-definicion",
            "Ir a definición",
            Some("F12"),
        )?)
        .undo()
        .redo()
        .separator()
        .cut()
        .copy()
        .paste()
        .select_all()
        .separator()
        .item(&accion(
            "editar-buscar",
            "Buscar en archivo…",
            Some("CmdOrCtrl+F"),
        )?)
        .item(&accion(
            "buscar-proyecto",
            "Buscar en proyecto…",
            Some("CmdOrCtrl+Shift+F"),
        )?)
        .item(&accion(
            "editar-reemplazar",
            "Reemplazar en archivo…",
            Some("CmdOrCtrl+Alt+F"),
        )?)
        .build()?;

    let mut temas = Vec::new();
    let mut temas_builder = SubmenuBuilder::new(app, "Tema");
    for (id, nombre) in TEMAS {
        let item = CheckMenuItem::with_id(
            app,
            format!("tema-{id}"),
            nombre,
            true,
            id == "bosque",
            None::<&str>,
        )?;
        temas_builder = temas_builder.item(&item);
        temas.push((id.to_string(), item));
    }
    let temas_menu = temas_builder.build()?;
    let ver = SubmenuBuilder::new(app, "Ver")
        .item(&accion("extensiones-abrir", "Extensiones locales…", None)?)
        .item(&accion(
            "lenguaje-configurar",
            "Servidores de lenguaje…",
            None,
        )?)
        .item(&accion(
            "paleta-comandos",
            "Paleta de comandos…",
            Some("CmdOrCtrl+Shift+P"),
        )?)
        .item(&temas_menu)
        .separator()
        .item(&accion(
            "ver-git",
            "Control de versiones",
            Some("CmdOrCtrl+Shift+G"),
        )?)
        .separator()
        .item(&accion(
            "ver-dividir-lado",
            "Dividir editor a un lado",
            None,
        )?)
        .item(&accion("ver-dividir-abajo", "Dividir editor abajo", None)?)
        .item(&accion("ver-cerrar-division", "Cerrar división", None)?)
        .item(&accion(
            "terminal-alternar",
            "Mostrar u ocultar terminal",
            Some("CmdOrCtrl+Shift+T"),
        )?)
        .build()?;
    let terminal = SubmenuBuilder::new(app, "Terminal")
        .item(&accion("terminal-limpiar", "Limpiar terminal", None)?)
        .item(&accion("terminal-reiniciar", "Reiniciar terminal", None)?)
        .build()?;

    let builder = MenuBuilder::new(app);
    #[cfg(target_os = "macos")]
    let builder = {
        let aplicacion = SubmenuBuilder::new(app, "dazt-editor")
            .about(None)
            .separator()
            .services()
            .separator()
            .hide()
            .hide_others()
            .show_all()
            .separator()
            .item(&accion(
                "aplicacion-salir",
                "Salir de dazt-editor",
                Some("CmdOrCtrl+Q"),
            )?)
            .build()?;
        builder.item(&aplicacion)
    };
    let menu = builder
        .items(&[&archivo, &edicion, &ver, &terminal])
        .build()?;
    app.manage(EstadoMenu { temas });
    Ok(menu)
}

#[tauri::command]
pub fn actualizar_tema_menu(tema: &str, estado: State<'_, EstadoMenu>) -> Result<(), String> {
    if !estado.temas.iter().any(|(id, _)| id == tema) {
        return Err("tema desconocido".to_string());
    }
    for (id, item) in &estado.temas {
        item.set_checked(id == tema)
            .map_err(|e| format!("no se pudo actualizar el menú de temas: {e}"))?;
    }
    Ok(())
}

pub fn accion_permitida(id: &str) -> bool {
    matches!(
        id,
        "lenguaje-definicion"
            | "extensiones-abrir"
            | "lenguaje-configurar"
            | "paleta-comandos"
            | "abrir-rapido"
            | "aplicacion-salir"
            | "archivo-nuevo"
            | "archivo-abrir"
            | "archivo-carpeta"
            | "archivo-guardar"
            | "archivo-guardar-como"
            | "archivo-cerrar"
            | "editar-buscar"
            | "editar-reemplazar"
            | "buscar-proyecto"
            | "ver-git"
            | "ver-dividir-lado"
            | "ver-dividir-abajo"
            | "ver-cerrar-division"
            | "terminal-alternar"
            | "terminal-limpiar"
            | "terminal-reiniciar"
    ) || TEMAS
        .iter()
        .any(|(tema, _)| id.strip_prefix("tema-") == Some(*tema))
}
