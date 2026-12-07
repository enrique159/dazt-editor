//! Acceso a archivos del editor: listar, leer y escribir.
//!
//! Funciones puras y testeables; los comandos Tauri son envoltorios finos
//! que convierten `io::Error` en `String` para el IPC.

use std::fs;
use std::io;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};

static SIGUIENTE_TEMPORAL: AtomicU64 = AtomicU64::new(0);

/// Una entrada del explorador: archivo o directorio.
#[derive(Clone, Debug, PartialEq, Eq, serde::Serialize)]
pub struct Entrada {
    pub nombre: String,
    pub ruta: String,
    pub es_dir: bool,
}

/// Lista un directorio: directorios primero, luego alfabético.
pub fn listar(ruta: &str) -> io::Result<Vec<Entrada>> {
    let mut entradas = Vec::new();
    for item in fs::read_dir(ruta)? {
        let item = item?;
        let es_dir = item.file_type()?.is_dir();
        entradas.push(Entrada {
            nombre: item.file_name().to_string_lossy().to_string(),
            ruta: item.path().to_string_lossy().to_string(),
            es_dir,
        });
    }
    entradas.sort_by(|a, b| match (a.es_dir, b.es_dir) {
        (true, false) => std::cmp::Ordering::Less,
        (false, true) => std::cmp::Ordering::Greater,
        _ => a.nombre.to_lowercase().cmp(&b.nombre.to_lowercase()),
    });
    Ok(entradas)
}

/// Lee un archivo como UTF-8 (falla con binarios, como antes).
pub fn leer(ruta: &str) -> io::Result<String> {
    fs::read_to_string(ruta)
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
