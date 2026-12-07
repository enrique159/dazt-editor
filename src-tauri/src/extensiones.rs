//! Instalación local y permisos de extensiones WebAssembly.
use crate::ext_runtime;
use std::collections::HashSet;
use std::fs;
use std::path::{Path, PathBuf};

const MAX_MANIFIESTO: u64 = 64 * 1024;
const MAX_MODULO: u64 = 2 * 1024 * 1024;

#[derive(Clone, Debug, serde::Deserialize, serde::Serialize)]
#[serde(deny_unknown_fields)]
pub struct Comando {
    id: String,
    nombre: String,
    exportacion: String,
}
#[derive(Clone, Debug, serde::Deserialize, serde::Serialize)]
#[serde(deny_unknown_fields)]
pub struct Manifiesto {
    api: u32,
    id: String,
    nombre: String,
    version: String,
    permisos: Vec<String>,
    comandos: Vec<Comando>,
}
#[derive(serde::Serialize)]
pub struct Extension {
    manifiesto: Manifiesto,
    habilitada: bool,
}
#[derive(serde::Serialize)]
pub struct Resultado {
    texto: String,
    transforma: bool,
}

fn id_valido(id: &str) -> bool {
    !id.is_empty()
        && id.len() <= 64
        && id
            .bytes()
            .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-')
}
fn validar(m: &Manifiesto) -> Result<(), String> {
    if m.api != 1
        || !id_valido(&m.id)
        || m.nombre.trim().is_empty()
        || m.nombre.len() > 100
        || m.version.trim().is_empty()
        || m.version.len() > 40
    {
        return Err("manifiesto o versión de API inválidos".into());
    }
    if m.permisos.len() > 1 || m.permisos.iter().any(|p| p != "editor.write") {
        return Err("el manifiesto solicita permisos desconocidos".into());
    }
    if m.comandos.is_empty() || m.comandos.len() > 32 {
        return Err("la extensión debe declarar entre 1 y 32 comandos".into());
    }
    let mut ids = HashSet::new();
    for comando in &m.comandos {
        if !id_valido(&comando.id)
            || !ids.insert(&comando.id)
            || comando.nombre.trim().is_empty()
            || comando.nombre.len() > 100
            || comando.exportacion.is_empty()
            || comando.exportacion.len() > 100
        {
            return Err("comando de extensión inválido o duplicado".into());
        }
    }
    Ok(())
}
fn leer_limitado(ruta: &Path, maximo: u64) -> Result<Vec<u8>, String> {
    let meta = fs::symlink_metadata(ruta).map_err(|e| e.to_string())?;
    if meta.file_type().is_symlink() || !meta.is_file() || meta.len() > maximo {
        return Err("archivo de extensión inválido o demasiado grande".into());
    }
    let archivo = fs::File::open(ruta).map_err(|e| e.to_string())?;
    let mut bytes = Vec::new();
    use std::io::Read;
    archivo
        .take(maximo + 1)
        .read_to_end(&mut bytes)
        .map_err(|e| e.to_string())?;
    if bytes.len() as u64 > maximo {
        return Err("archivo de extensión demasiado grande".into());
    }
    Ok(bytes)
}
fn manifiesto(ruta: &Path) -> Result<Manifiesto, String> {
    let bytes = leer_limitado(ruta, MAX_MANIFIESTO)?;
    let dato: Manifiesto =
        serde_json::from_slice(&bytes).map_err(|e| format!("manifiesto inválido: {e}"))?;
    validar(&dato)?;
    Ok(dato)
}
fn carpeta(base: &Path, id: &str) -> Result<PathBuf, String> {
    if !id_valido(id) {
        return Err("identificador de extensión inválido".into());
    }
    let ruta = base.join(id);
    let meta = fs::symlink_metadata(&ruta).map_err(|e| e.to_string())?;
    if !meta.is_dir() || meta.file_type().is_symlink() {
        return Err("carpeta de extensión inválida".into());
    }
    Ok(ruta)
}

pub fn instalar(base: &Path, origen_manifiesto: &Path, origen_modulo: &Path) -> Result<(), String> {
    let manifiesto = manifiesto(origen_manifiesto)?;
    let modulo = leer_limitado(origen_modulo, MAX_MODULO)?;
    ext_runtime::validar(&modulo)?;
    fs::create_dir_all(base).map_err(|e| e.to_string())?;
    let destino = base.join(&manifiesto.id);
    fs::create_dir(&destino).map_err(|e| format!("no se pudo instalar (¿ya existe?): {e}"))?;
    let resultado = (|| {
        fs::write(
            destino.join("manifest.json"),
            serde_json::to_vec(&manifiesto).map_err(|e| e.to_string())?,
        )
        .map_err(|e| e.to_string())?;
        fs::write(destino.join("module.wasm"), modulo).map_err(|e| e.to_string())?;
        Ok(())
    })();
    if resultado.is_err() {
        let _ = fs::remove_dir_all(destino);
    }
    resultado
}

fn esta_habilitada(ruta: &Path) -> bool {
    fs::symlink_metadata(ruta.join("enabled"))
        .is_ok_and(|meta| meta.is_file() && !meta.file_type().is_symlink())
}

pub fn listar(base: &Path) -> Result<Vec<Extension>, String> {
    let entradas = match fs::read_dir(base) {
        Ok(e) => e,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(Vec::new()),
        Err(e) => return Err(e.to_string()),
    };
    let mut resultado = Vec::new();
    for entrada in entradas {
        let entrada = entrada.map_err(|e| e.to_string())?;
        let nombre = entrada
            .file_name()
            .into_string()
            .map_err(|_| "nombre de extensión inválido")?;
        let ruta = carpeta(base, &nombre)?;
        let manifiesto = manifiesto(&ruta.join("manifest.json"))?;
        if manifiesto.id != nombre {
            return Err("el identificador no coincide con su carpeta".into());
        }
        resultado.push(Extension {
            manifiesto,
            habilitada: esta_habilitada(&ruta),
        });
    }
    resultado.sort_by(|a, b| a.manifiesto.nombre.cmp(&b.manifiesto.nombre));
    Ok(resultado)
}

pub fn habilitar(base: &Path, id: &str, habilitada: bool) -> Result<(), String> {
    let ruta = carpeta(base, id)?;
    let m = manifiesto(&ruta.join("manifest.json"))?;
    if m.id != id {
        return Err("identificador de extensión inconsistente".into());
    }
    let marca = ruta.join("enabled");
    if habilitada {
        ext_runtime::validar(&leer_limitado(&ruta.join("module.wasm"), MAX_MODULO)?)?;
        use std::io::Write;
        match fs::OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&marca)
        {
            Ok(mut archivo) => archivo.write_all(b"1").map_err(|e| e.to_string())?,
            Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists && esta_habilitada(&ruta) => (),
            Err(e) => return Err(e.to_string()),
        }
    } else {
        match fs::remove_file(marca) {
            Ok(()) => (),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => (),
            Err(e) => return Err(e.to_string()),
        }
    }
    Ok(())
}

pub fn ejecutar(
    base: &Path,
    id: &str,
    comando: &str,
    texto: Option<&str>,
) -> Result<Resultado, String> {
    let ruta = carpeta(base, id)?;
    let m = manifiesto(&ruta.join("manifest.json"))?;
    if m.id != id || !esta_habilitada(&ruta) {
        return Err("la extensión no está habilitada".into());
    }
    let comando = m
        .comandos
        .iter()
        .find(|c| c.id == comando)
        .ok_or("comando desconocido")?;
    let transforma = m.permisos.iter().any(|p| p == "editor.write");
    if transforma != texto.is_some() {
        return Err("el comando no tiene permiso para ese documento".into());
    }
    let modulo = leer_limitado(&ruta.join("module.wasm"), MAX_MODULO)?;
    Ok(Resultado {
        texto: ext_runtime::ejecutar(&modulo, &comando.exportacion, texto)?,
        transforma,
    })
}

pub fn eliminar(base: &Path, id: &str) -> Result<(), String> {
    let ruta = carpeta(base, id)?;
    fs::remove_dir_all(ruta).map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    const MODULO: &[u8] = &[
        0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 127, 3, 2, 1, 0, 7, 7, 1, 3, 114, 117, 110,
        0, 0, 10, 6, 1, 4, 0, 65, 42, 11,
    ];
    #[test]
    fn instala_deshabilitada_y_exige_autorizacion() {
        let base = std::env::temp_dir().join(format!("dazt-extension-test-{}", std::process::id()));
        fs::create_dir(&base).unwrap();
        let manifest = base.join("origen.json");
        let wasm = base.join("origen.wasm");
        let plugins = base.join("plugins");
        fs::write(&manifest, r#"{"api":1,"id":"demo","nombre":"Demo","version":"1","permisos":[],"comandos":[{"id":"saludo","nombre":"Saludo","exportacion":"run"}]}"#).unwrap();
        fs::write(&wasm, MODULO).unwrap();
        instalar(&plugins, &manifest, &wasm).unwrap();
        assert!(!listar(&plugins).unwrap()[0].habilitada);
        assert!(ejecutar(&plugins, "demo", "saludo", None).is_err());
        habilitar(&plugins, "demo", true).unwrap();
        assert_eq!(
            ejecutar(&plugins, "demo", "saludo", None).unwrap().texto,
            "42"
        );
        assert!(ejecutar(&plugins, "demo", "saludo", Some("texto privado")).is_err());
        habilitar(&plugins, "demo", false).unwrap();
        assert!(ejecutar(&plugins, "demo", "saludo", None).is_err());
        assert!(eliminar(&plugins, "../origen").is_err());
        eliminar(&plugins, "demo").unwrap();
        fs::remove_dir_all(base).unwrap();
    }
    #[test]
    fn rechaza_permisos_y_rutas_desconocidas() {
        let dato: Manifiesto = serde_json::from_str(r#"{"api":1,"id":"../salir","nombre":"x","version":"1","permisos":["network"],"comandos":[{"id":"run","nombre":"Run","exportacion":"run"}]}"#).unwrap();
        assert!(validar(&dato).is_err());
    }
    #[cfg(unix)]
    #[test]
    fn rechaza_marca_de_habilitacion_como_enlace() {
        use std::os::unix::fs::symlink;
        let base =
            std::env::temp_dir().join(format!("dazt-extension-enlace-{}", std::process::id()));
        fs::create_dir(&base).unwrap();
        let manifest = base.join("origen.json");
        let wasm = base.join("origen.wasm");
        let plugins = base.join("plugins");
        let ajeno = base.join("ajeno.txt");
        fs::write(&manifest, r#"{"api":1,"id":"demo","nombre":"Demo","version":"1","permisos":[],"comandos":[{"id":"saludo","nombre":"Saludo","exportacion":"run"}]}"#).unwrap();
        fs::write(&wasm, MODULO).unwrap();
        fs::write(&ajeno, "original").unwrap();
        instalar(&plugins, &manifest, &wasm).unwrap();
        symlink(&ajeno, plugins.join("demo").join("enabled")).unwrap();
        assert!(habilitar(&plugins, "demo", true).is_err());
        assert!(ejecutar(&plugins, "demo", "saludo", None).is_err());
        assert_eq!(fs::read_to_string(&ajeno).unwrap(), "original");
        fs::remove_dir_all(base).unwrap();
    }
    #[test]
    fn transformacion_requiere_permiso_y_extension_habilitada() {
        let base =
            std::env::temp_dir().join(format!("dazt-extension-texto-{}", std::process::id()));
        fs::create_dir(&base).unwrap();
        let manifest = base.join("origen.json");
        let wasm = base.join("origen.wasm");
        let plugins = base.join("plugins");
        fs::write(&manifest, r#"{"api":1,"id":"eco","nombre":"Eco","version":"1","permisos":["editor.write"],"comandos":[{"id":"eco","nombre":"Eco","exportacion":"run"}]}"#).unwrap();
        fs::write(
            &wasm,
            [
                0, 97, 115, 109, 1, 0, 0, 0, 1, 12, 2, 96, 1, 127, 1, 127, 96, 2, 127, 127, 1, 126,
                3, 3, 2, 0, 1, 5, 3, 1, 0, 1, 7, 24, 3, 6, 109, 101, 109, 111, 114, 121, 2, 0, 5,
                97, 108, 108, 111, 99, 0, 0, 3, 114, 117, 110, 0, 1, 10, 12, 2, 4, 0, 65, 0, 11, 5,
                0, 32, 1, 173, 11,
            ],
        )
        .unwrap();
        instalar(&plugins, &manifest, &wasm).unwrap();
        assert!(ejecutar(&plugins, "eco", "eco", Some("árbol 🌳")).is_err());
        habilitar(&plugins, "eco", true).unwrap();
        assert!(ejecutar(&plugins, "eco", "eco", None).is_err());
        let resultado = ejecutar(&plugins, "eco", "eco", Some("árbol 🌳")).unwrap();
        assert!(resultado.transforma);
        assert_eq!(resultado.texto, "árbol 🌳");
        fs::remove_dir_all(base).unwrap();
    }
}
