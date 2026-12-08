//! Acceso a archivos del editor: listar, leer y escribir.
//!
//! Funciones puras y testeables; los comandos Tauri son envoltorios finos
//! que convierten `io::Error` en `String` para el IPC.

use std::collections::HashSet;
use std::fs;
use std::io;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::atomic::{AtomicU64, Ordering};

static SIGUIENTE_TEMPORAL: AtomicU64 = AtomicU64::new(0);

/// Cambio de una entrada respecto a Git: `Nuevo` (sin seguimiento o recién
/// añadido al índice) o `Modificado` (cambios en el índice o en el trabajo).
#[derive(Clone, Copy, Debug, PartialEq, Eq, serde::Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Cambio {
    Nuevo,
    Modificado,
}

/// Una entrada del explorador: archivo o directorio.
#[derive(Clone, Debug, PartialEq, Eq, serde::Serialize)]
pub struct Entrada {
    pub nombre: String,
    pub ruta: String,
    pub es_dir: bool,
    /// Contemplado por las reglas de exclusión de Git (`.gitignore`, etc.).
    pub ignorado: bool,
    /// Cambio respecto a Git; `None` fuera de un repositorio o sin cambios.
    pub estado: Option<Cambio>,
}

/// Lista un directorio: directorios primero, luego alfabético. La carpeta
/// `.git` nunca se muestra y cada entrada se anota con su estado Git.
pub fn listar(ruta: &str) -> io::Result<Vec<Entrada>> {
    let mut entradas = Vec::new();
    for item in fs::read_dir(ruta)? {
        let item = item?;
        let nombre = item.file_name().to_string_lossy().to_string();
        // Ni la carpeta `.git` ni el fichero `.git` de un worktree enlazado.
        if nombre == ".git" {
            continue;
        }
        let es_dir = item.file_type()?.is_dir();
        entradas.push(Entrada {
            nombre,
            ruta: item.path().to_string_lossy().to_string(),
            es_dir,
            ignorado: false,
            estado: None,
        });
    }
    entradas.sort_by(|a, b| match (a.es_dir, b.es_dir) {
        (true, false) => std::cmp::Ordering::Less,
        (false, true) => std::cmp::Ordering::Greater,
        _ => a.nombre.to_lowercase().cmp(&b.nombre.to_lowercase()),
    });
    anotar_git(ruta, &mut entradas);
    Ok(entradas)
}

/// Completa `ignorado` y `estado` con el propio Git, sin dependencias nuevas.
/// Nunca falla: fuera de un repositorio (o sin el binario de Git) las
/// entradas quedan sin anotar y el explorador sigue funcionando.
fn anotar_git(dir: &str, entradas: &mut [Entrada]) {
    if entradas.is_empty() {
        return;
    }
    let Some(raiz) = raiz_git(dir) else {
        return;
    };
    let Some(relativa) = camino_relativo(&raiz, dir) else {
        return;
    };
    let hijos: Vec<String> = entradas
        .iter()
        .map(|entrada| unir_posix(&relativa, &entrada.nombre))
        .collect();
    let cambios = cambios_git(&raiz, &relativa);
    let ignorados = ignorados_git(&raiz, &hijos);
    for ((entrada, hijo), ignorado) in entradas.iter_mut().zip(&hijos).zip(&ignorados) {
        entrada.ignorado = *ignorado;
        // Un directorio agrega el estado de sus descendientes; si hay al
        // menos uno modificado, el conjunto se muestra como modificado.
        let mut estado = None;
        for (ruta, cambio) in &cambios {
            let base = ruta.strip_suffix('/').unwrap_or(ruta);
            if base == hijo || ruta.starts_with(&format!("{hijo}/")) {
                estado = Some(match (estado, *cambio) {
                    (Some(Cambio::Modificado), _) | (_, Cambio::Modificado) => Cambio::Modificado,
                    _ => Cambio::Nuevo,
                });
            }
        }
        entrada.estado = estado;
    }
}

/// Raíz del repositorio que contiene `dir`, o `None` si no hay ninguno.
fn raiz_git(dir: &str) -> Option<String> {
    let salida = Command::new("git")
        .arg("-C")
        .arg(dir)
        .args(["rev-parse", "--show-toplevel"])
        .output()
        .ok()?;
    if !salida.status.success() {
        return None;
    }
    Some(
        String::from_utf8_lossy(&salida.stdout)
            .trim_end_matches(['\r', '\n'])
            .to_string(),
    )
}

/// Ruta de `dir` relativa a `raiz` en formato POSIX (`""` si son el mismo).
/// `rev-parse` devuelve la ruta canónica, así que se compara canonizada.
fn camino_relativo(raiz: &str, dir: &str) -> Option<String> {
    let canon = fs::canonicalize(dir).ok()?;
    let relativo = canon.strip_prefix(raiz).ok()?;
    if relativo.as_os_str().is_empty() {
        return Some(String::new());
    }
    Some(
        relativo
            .components()
            .map(|parte| parte.as_os_str().to_string_lossy())
            .collect::<Vec<_>>()
            .join("/"),
    )
}

fn unir_posix(relativa: &str, nombre: &str) -> String {
    if relativa.is_empty() {
        nombre.to_string()
    } else {
        format!("{relativa}/{nombre}")
    }
}

/// Cambios bajo `relativa` como `(ruta relativa a la raíz, cambio)`.
fn cambios_git(raiz: &str, relativa: &str) -> Vec<(String, Cambio)> {
    let ambito = if relativa.is_empty() {
        ".".to_string()
    } else {
        // `:(literal)` evita que corchetes o comodines del nombre actúen.
        format!(":(literal){relativa}")
    };
    let salida = Command::new("git")
        .arg("-C")
        .arg(raiz)
        .args([
            "status",
            "--porcelain=v1",
            "-z",
            "--untracked-files=all",
            "--",
            &ambito,
        ])
        .output()
        .ok();
    let Some(salida) = salida else {
        return Vec::new();
    };
    if !salida.status.success() {
        return Vec::new();
    }
    let texto = String::from_utf8_lossy(&salida.stdout);
    let mut registros = texto.split('\0');
    let mut cambios = Vec::new();
    while let Some(registro) = registros.next() {
        if registro.is_empty() {
            continue;
        }
        let bytes = registro.as_bytes();
        if bytes.len() < 4 || bytes[2] != b' ' {
            continue;
        }
        let indice = bytes[0] as char;
        let trabajo = bytes[1] as char;
        let mut ruta = &registro[3..];
        if matches!(indice, 'R' | 'C') || matches!(trabajo, 'R' | 'C') {
            // En renombrados el primer campo es el destino y el siguiente el origen.
            match registros.next() {
                Some(destino) => ruta = destino,
                None => continue,
            }
        }
        let cambio = if (indice == '?' && trabajo == '?') || indice == 'A' {
            Cambio::Nuevo
        } else if "MTDRCU".contains(indice) || "MTDRCU".contains(trabajo) {
            Cambio::Modificado
        } else {
            continue;
        };
        cambios.push((ruta.to_string(), cambio));
    }
    cambios
}

/// Marca qué hijos están contemplados por las reglas de exclusión de Git.
/// `check-ignore` devuelve 1 cuando ninguno lo está: no es un error.
fn ignorados_git(raiz: &str, hijos: &[String]) -> Vec<bool> {
    let mut entrada = Vec::new();
    for hijo in hijos {
        entrada.extend_from_slice(hijo.as_bytes());
        entrada.push(0);
    }
    let mut proceso = match Command::new("git")
        .arg("-C")
        .arg(raiz)
        .args(["check-ignore", "-z", "--stdin"])
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
    {
        Ok(proceso) => proceso,
        Err(_) => return vec![false; hijos.len()],
    };
    let tomada = proceso
        .stdin
        .take()
        .map(|mut tubo| tubo.write_all(&entrada));
    if tomada.is_none_or(|resultado| resultado.is_err()) {
        return vec![false; hijos.len()];
    }
    let salida = match proceso.wait_with_output() {
        Ok(salida) => salida,
        Err(_) => return vec![false; hijos.len()],
    };
    if !salida.status.success() && salida.status.code() != Some(1) {
        return vec![false; hijos.len()];
    }
    let texto = String::from_utf8_lossy(&salida.stdout);
    let marcados: HashSet<&str> = texto.split('\0').filter(|ruta| !ruta.is_empty()).collect();
    hijos
        .iter()
        .map(|hijo| marcados.contains(hijo.as_str()))
        .collect()
}

/// Lee un archivo como UTF-8 (falla con binarios, como antes).
pub fn leer(ruta: &str) -> io::Result<String> {
    fs::read_to_string(ruta)
}

/// Renombra dentro del mismo directorio y devuelve la ruta nueva.
/// Falla si el nombre es inválido o el destino ya existe (no sobrescribe).
pub fn renombrar(ruta: &str, nuevo: &str) -> io::Result<String> {
    if nuevo.is_empty() || nuevo == "." || nuevo == ".." || nuevo.contains(['/', '\\', '\0']) {
        return Err(io::Error::new(
            io::ErrorKind::InvalidInput,
            "nombre de archivo inválido",
        ));
    }
    let origen = Path::new(ruta);
    let padre = origen.parent().ok_or_else(|| {
        io::Error::new(io::ErrorKind::InvalidInput, "la ruta no tiene directorio")
    })?;
    let destino = padre.join(nuevo);
    if destino == origen {
        return Ok(ruta.to_string());
    }
    if fs::symlink_metadata(&destino).is_ok() {
        return Err(io::Error::new(
            io::ErrorKind::AlreadyExists,
            "ya existe un archivo con ese nombre",
        ));
    }
    fs::rename(origen, &destino)?;
    Ok(destino.to_string_lossy().to_string())
}

/// Duplica un archivo o directorio como `nombre copia[ N].ext` y devuelve la ruta.
/// Nunca sobrescribe: busca el primer nombre libre.
pub fn duplicar(ruta: &str) -> io::Result<String> {
    let origen = Path::new(ruta);
    if fs::symlink_metadata(origen).is_err() {
        return Err(io::Error::new(
            io::ErrorKind::NotFound,
            "el archivo ya no existe",
        ));
    }
    let padre = origen.parent().ok_or_else(|| {
        io::Error::new(io::ErrorKind::InvalidInput, "la ruta no tiene directorio")
    })?;
    let nombre = origen
        .file_name()
        .ok_or_else(|| io::Error::new(io::ErrorKind::InvalidInput, "la ruta no tiene nombre"))?
        .to_string_lossy();
    let (tronco, extension) = match nombre.rfind('.') {
        // El punto inicial marca un oculto, no una extensión (`.gitignore`).
        Some(0) | None => (nombre.as_ref(), ""),
        Some(pos) => (&nombre[..pos], &nombre[pos..]),
    };
    for intento in 1.. {
        let candidato = if intento == 1 {
            format!("{tronco} copia{extension}")
        } else {
            format!("{tronco} copia {intento}{extension}")
        };
        let destino = padre.join(&candidato);
        if fs::symlink_metadata(&destino).is_ok() {
            continue;
        }
        let meta = fs::symlink_metadata(origen)?;
        if meta.file_type().is_symlink() || meta.is_file() {
            // `copy` sigue el enlace y trae el contenido del destino.
            fs::copy(origen, &destino)?;
        } else if meta.is_dir() {
            copiar_dir(origen, &destino)?;
        }
        return Ok(destino.to_string_lossy().to_string());
    }
    unreachable!()
}

fn copiar_dir(origen: &Path, destino: &Path) -> io::Result<()> {
    fs::create_dir_all(destino)?;
    for item in fs::read_dir(origen)? {
        let item = item?;
        let destino_item = destino.join(item.file_name());
        let tipo = item.file_type()?;
        if tipo.is_dir() {
            copiar_dir(&item.path(), &destino_item)?;
        } else {
            // Archivos y enlaces (se sigue el enlace y se copia el contenido).
            fs::copy(item.path(), &destino_item)?;
        }
    }
    Ok(())
}

/// Elimina un archivo o directorio (con su contenido) de forma permanente.
/// Los enlaces se borran sin seguirlos.
pub fn eliminar(ruta: &str) -> io::Result<()> {
    let meta = fs::symlink_metadata(ruta)?;
    if meta.is_dir() {
        fs::remove_dir_all(ruta)
    } else {
        fs::remove_file(ruta)
    }
}

/// Muestra la ruta en el explorador del sistema: Finder, Explorador o gestor
/// XDG. En Linux se abre la carpeta contenedora (no hay selección portable).
pub fn revelar(ruta: &str) -> io::Result<()> {
    #[cfg(target_os = "macos")]
    {
        Command::new("open")
            .args(["-R", ruta])
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .spawn()
            .map(|_| ())
            .map_err(|e| io::Error::new(e.kind(), format!("no se pudo abrir Finder: {e}")))
    }
    #[cfg(target_os = "windows")]
    {
        // `explorer` devuelve códigos poco fiables: basta con lanzarlo.
        Command::new("explorer")
            .args(["/select,", ruta])
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .spawn()
            .map(|_| ())
            .map_err(|e| io::Error::new(e.kind(), format!("no se pudo abrir el Explorador: {e}")))
    }
    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    {
        let objetivo = match fs::symlink_metadata(ruta) {
            Ok(meta) if !meta.is_dir() => Path::new(ruta)
                .parent()
                .map(|p| p.to_string_lossy().to_string())
                .unwrap_or_else(|| ruta.to_string()),
            _ => ruta.to_string(),
        };
        Command::new("xdg-open")
            .arg(&objetivo)
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .spawn()
            .map(|_| ())
            .map_err(|e| {
                io::Error::new(
                    e.kind(),
                    format!("no se pudo abrir el gestor de archivos: {e}"),
                )
            })
    }
}

/// Devuelve `None` solo cuando el archivo no existe.
pub fn leer_opcional(ruta: &str) -> io::Result<Option<String>> {
    match leer(ruta) {
        Ok(contenido) => Ok(Some(contenido)),
        Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(None),
        Err(error) => Err(error),
    }
}

/// Escritura atómica mediante un temporal único en el mismo directorio.
pub fn escribir(ruta: &str, contenido: &str, esperado: Option<&str>) -> io::Result<()> {
    let original = Path::new(ruta);
    let destino = match fs::symlink_metadata(original) {
        Ok(meta) if meta.file_type().is_symlink() => fs::canonicalize(original)?,
        Ok(_) => original.to_path_buf(),
        Err(error) if error.kind() == io::ErrorKind::NotFound => original.to_path_buf(),
        Err(error) => return Err(error),
    };
    let permisos = match fs::metadata(&destino) {
        Ok(meta) if meta.is_file() => Some(meta.permissions()),
        Ok(_) => {
            return Err(io::Error::new(
                io::ErrorKind::InvalidInput,
                "la ruta no es un archivo",
            ))
        }
        Err(error) if error.kind() == io::ErrorKind::NotFound => None,
        Err(error) => return Err(error),
    };
    let (temporal, mut archivo) = crear_temporal(&destino)?;
    let resultado = (|| {
        archivo.write_all(contenido.as_bytes())?;
        if let Some(permisos) = permisos {
            archivo.set_permissions(permisos)?;
        }
        archivo.sync_all()?;
        drop(archivo);
        if leer_opcional(ruta)?.as_deref() != esperado {
            return Err(io::Error::new(
                io::ErrorKind::AlreadyExists,
                "el archivo cambió durante el guardado",
            ));
        }
        fs::rename(&temporal, &destino)
    })();
    if resultado.is_err() {
        let _ = fs::remove_file(&temporal);
    }
    resultado
}

fn crear_temporal(destino: &Path) -> io::Result<(PathBuf, fs::File)> {
    let nombre = destino.file_name().ok_or_else(|| {
        io::Error::new(
            io::ErrorKind::InvalidInput,
            "la ruta no tiene nombre de archivo",
        )
    })?;
    for _ in 0..32 {
        let mut temporal = nombre.to_os_string();
        temporal.push(format!(
            ".dazt-{}-{}.tmp",
            std::process::id(),
            SIGUIENTE_TEMPORAL.fetch_add(1, Ordering::Relaxed)
        ));
        let ruta = destino.with_file_name(temporal);
        match fs::OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&ruta)
        {
            Ok(archivo) => return Ok((ruta, archivo)),
            Err(error) if error.kind() == io::ErrorKind::AlreadyExists => continue,
            Err(error) => return Err(error),
        }
    }
    Err(io::Error::new(
        io::ErrorKind::AlreadyExists,
        "no se pudo crear un archivo temporal",
    ))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::PathBuf;

    fn arbol(nombre: &str) -> PathBuf {
        let base = std::env::temp_dir().join(nombre);
        let _ = fs::remove_dir_all(&base);
        fs::create_dir_all(base.join("sub")).unwrap();
        fs::write(base.join("b.rs"), "fn b() {}").unwrap();
        fs::write(base.join("a.txt"), "hola").unwrap();
        base
    }

    #[test]
    fn listar_ordena_dirs_primero() {
        let base = arbol("dazt_tauri_test_listar");
        let ruta = base.to_string_lossy().to_string();
        let entradas = listar(&ruta).unwrap();
        assert_eq!(entradas.len(), 3);
        assert!(entradas[0].es_dir);
        assert_eq!(entradas[0].nombre, "sub");
        assert_eq!(entradas[1].nombre, "a.txt");
        assert_eq!(entradas[2].nombre, "b.rs");
        fs::remove_dir_all(&base).ok();
    }

    #[test]
    fn listar_ruta_inexistente_falla() {
        assert!(listar("/no/existe/dazt-editor-test").is_err());
    }

    #[test]
    fn renombrar_valida_y_no_sobrescribe() {
        let base = std::env::temp_dir().join("dazt_tauri_test_renombrar");
        let _ = fs::remove_dir_all(&base);
        fs::create_dir_all(&base).unwrap();
        let ruta = base.join("a.txt");
        fs::write(&ruta, "contenido").unwrap();
        fs::write(base.join("b.txt"), "otro").unwrap();
        let ruta = ruta.to_string_lossy().to_string();
        // Nombre inválido y destino ocupado fallan sin tocar nada.
        assert!(renombrar(&ruta, "").is_err());
        assert!(renombrar(&ruta, "../fuera").is_err());
        assert!(renombrar(&ruta, "b.txt").is_err());
        assert!(fs::read_to_string(&ruta).unwrap() == "contenido");
        let destino = renombrar(&ruta, "c.md").unwrap();
        assert!(destino.ends_with("c.md"));
        assert_eq!(fs::read_to_string(&destino).unwrap(), "contenido");
        assert!(fs::symlink_metadata(&ruta).is_err());
        fs::remove_dir_all(&base).ok();
    }

    #[test]
    fn duplicar_archivo_y_directorio() {
        let base = std::env::temp_dir().join("dazt_tauri_test_duplicar");
        let _ = fs::remove_dir_all(&base);
        fs::create_dir_all(base.join("sub")).unwrap();
        fs::write(base.join("nota.txt"), "hola").unwrap();
        fs::write(base.join("sub/dentro.txt"), "dentro").unwrap();
        let ruta = base.join("nota.txt").to_string_lossy().to_string();
        let primera = duplicar(&ruta).unwrap();
        assert!(primera.ends_with("nota copia.txt"));
        assert_eq!(fs::read_to_string(&primera).unwrap(), "hola");
        // La segunda copia no pisa la primera.
        let segunda = duplicar(&ruta).unwrap();
        assert!(segunda.ends_with("nota copia 2.txt"));
        let dir = duplicar(base.join("sub").to_str().unwrap()).unwrap();
        assert!(dir.ends_with("sub copia"));
        assert_eq!(
            fs::read_to_string(Path::new(&dir).join("dentro.txt")).unwrap(),
            "dentro"
        );
        fs::remove_dir_all(&base).ok();
    }

    #[test]
    fn eliminar_archivo_y_directorio() {
        let base = std::env::temp_dir().join("dazt_tauri_test_eliminar");
        let _ = fs::remove_dir_all(&base);
        fs::create_dir_all(base.join("sub")).unwrap();
        fs::write(base.join("sub/f.txt"), "x").unwrap();
        let ruta = base.join("a.txt");
        fs::write(&ruta, "x").unwrap();
        eliminar(ruta.to_str().unwrap()).unwrap();
        assert!(fs::symlink_metadata(&ruta).is_err());
        eliminar(base.join("sub").to_str().unwrap()).unwrap();
        assert!(fs::symlink_metadata(base.join("sub")).is_err());
        assert!(eliminar(base.join("no-existe.txt").to_str().unwrap()).is_err());
        fs::remove_dir_all(&base).ok();
    }

    #[test]
    fn listar_oculta_git_y_no_anota_fuera_de_repo() {
        let base = std::env::temp_dir().join("dazt_tauri_test_oculta_git");
        let _ = fs::remove_dir_all(&base);
        fs::create_dir_all(base.join(".git")).unwrap();
        fs::write(base.join("a.txt"), "hola").unwrap();
        let entradas = listar(base.to_str().unwrap()).unwrap();
        assert_eq!(entradas.len(), 1);
        assert_eq!(entradas[0].nombre, "a.txt");
        // Fuera de un repositorio no hay anotaciones Git.
        assert!(!entradas[0].ignorado);
        assert_eq!(entradas[0].estado, None);
        fs::remove_dir_all(&base).ok();
    }

    #[test]
    fn listar_anota_nuevo_modificado_e_ignorado() {
        use std::process::Command;

        let base = std::env::temp_dir().join("dazt_tauri_test_git_estado");
        let _ = fs::remove_dir_all(&base);
        fs::create_dir_all(base.join("sub")).unwrap();
        let git = |args: &[&str]| {
            let salida = Command::new("git")
                .arg("-C")
                .arg(&base)
                .args(args)
                .output()
                .unwrap();
            assert!(salida.status.success(), "git {args:?} falló");
        };
        git(&["init", "-q"]);
        git(&["config", "user.email", "test@example.invalid"]);
        git(&["config", "user.name", "Prueba"]);
        fs::write(base.join(".gitignore"), "*.log\n").unwrap();
        fs::write(base.join("base.txt"), "original\n").unwrap();
        fs::write(base.join("sub/nueva.txt"), "nueva\n").unwrap();
        git(&["add", "-A"]);
        git(&["commit", "-qm", "base"]);
        fs::write(base.join("base.txt"), "cambiada\n").unwrap();
        fs::write(base.join("extra.txt"), "extra\n").unwrap();
        fs::write(base.join("ignorado.log"), "ignorado\n").unwrap();
        fs::write(base.join("sub/otra.txt"), "otra\n").unwrap();

        let entradas = listar(base.to_str().unwrap()).unwrap();
        // `.git` no se muestra aunque exista en disco.
        assert!(entradas.iter().all(|e| e.nombre != ".git"));
        let buscar = |nombre: &str| {
            entradas
                .iter()
                .find(|e| e.nombre == nombre)
                .unwrap_or_else(|| panic!("falta {nombre}"))
        };
        let base_txt = buscar("base.txt");
        assert!(!base_txt.ignorado);
        assert_eq!(base_txt.estado, Some(Cambio::Modificado));
        let extra = buscar("extra.txt");
        assert!(!extra.ignorado);
        assert_eq!(extra.estado, Some(Cambio::Nuevo));
        let ignorado = buscar("ignorado.log");
        assert!(ignorado.ignorado);
        assert_eq!(ignorado.estado, None);
        // El subdirectorio agrega las novedades de su interior.
        let sub = buscar("sub");
        assert!(sub.es_dir);
        assert!(!sub.ignorado);
        assert_eq!(sub.estado, Some(Cambio::Nuevo));
        // Sin cambios ni exclusión: sin anotar.
        let gitignore = buscar(".gitignore");
        assert!(!gitignore.ignorado);
        assert_eq!(gitignore.estado, None);
        // El subdirectorio visto por dentro también anota cada archivo:
        // la confirmada sigue limpia y la recién creada figura como nueva.
        let dentro = listar(base.join("sub").to_str().unwrap()).unwrap();
        assert_eq!(dentro.len(), 2);
        let dentro_por = |nombre: &str| {
            dentro
                .iter()
                .find(|e| e.nombre == nombre)
                .unwrap_or_else(|| panic!("falta {nombre}"))
        };
        assert_eq!(dentro_por("nueva.txt").estado, None);
        assert_eq!(dentro_por("otra.txt").estado, Some(Cambio::Nuevo));
        fs::remove_dir_all(&base).ok();
    }

    #[test]
    fn leer_y_escribir_roundtrip() {
        let base = std::env::temp_dir().join("dazt_tauri_test_leer");
        let _ = fs::remove_dir_all(&base);
        fs::create_dir_all(&base).unwrap();
        let ruta = base.join("hola.txt").to_string_lossy().to_string();
        escribir(&ruta, "hola 🌳", None).unwrap();
        assert_eq!(leer(&ruta).unwrap(), "hola 🌳");
        fs::remove_dir_all(&base).ok();
    }

    #[test]
    fn guardar_no_sobrescribe_temporal_ajeno() {
        let base = std::env::temp_dir().join("dazt_tauri_test_temporal_ajeno");
        let _ = fs::remove_dir_all(&base);
        fs::create_dir_all(&base).unwrap();
        let ruta = base.join("archivo.txt");
        let ajeno = base.join("archivo.txt.dazt-tmp");
        fs::write(&ruta, "original").unwrap();
        fs::write(&ajeno, "datos ajenos").unwrap();
        escribir(ruta.to_str().unwrap(), "nuevo", Some("original")).unwrap();
        assert_eq!(fs::read_to_string(&ruta).unwrap(), "nuevo");
        assert_eq!(fs::read_to_string(&ajeno).unwrap(), "datos ajenos");
        fs::remove_dir_all(&base).ok();
    }

    #[test]
    fn guardar_rechaza_cambios_externos() {
        let base = std::env::temp_dir().join("dazt_tauri_test_conflicto");
        let _ = fs::remove_dir_all(&base);
        fs::create_dir_all(&base).unwrap();
        let ruta = base.join("archivo.txt");
        fs::write(&ruta, "externo").unwrap();
        let error = escribir(ruta.to_str().unwrap(), "editor", Some("anterior")).unwrap_err();
        assert_eq!(error.kind(), io::ErrorKind::AlreadyExists);
        assert_eq!(fs::read_to_string(&ruta).unwrap(), "externo");
        assert_eq!(fs::read_dir(&base).unwrap().count(), 1);
        fs::remove_dir_all(&base).ok();
    }

    #[cfg(unix)]
    #[test]
    fn guardar_conserva_enlace_y_permisos() {
        use std::os::unix::fs::{symlink, PermissionsExt};

        let base = std::env::temp_dir().join("dazt_tauri_test_enlace");
        let _ = fs::remove_dir_all(&base);
        fs::create_dir_all(&base).unwrap();
        let destino = base.join("ejecutable");
        let enlace = base.join("enlace");
        fs::write(&destino, "anterior").unwrap();
        fs::set_permissions(&destino, fs::Permissions::from_mode(0o755)).unwrap();
        symlink(&destino, &enlace).unwrap();
        escribir(enlace.to_str().unwrap(), "nuevo", Some("anterior")).unwrap();
        assert!(fs::symlink_metadata(&enlace)
            .unwrap()
            .file_type()
            .is_symlink());
        assert_eq!(fs::read_to_string(&destino).unwrap(), "nuevo");
        assert_eq!(
            fs::metadata(&destino).unwrap().permissions().mode() & 0o777,
            0o755
        );
        fs::remove_dir_all(&base).ok();
    }
}
