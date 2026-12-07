//! Búsqueda acotada en archivos UTF-8 del proyecto.
use regex::{Regex, RegexBuilder};
use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;

const MAX_ARCHIVO: u64 = 2 * 1024 * 1024;
const MAX_RESULTADOS: usize = 1000;
const MAX_ARCHIVOS: usize = 50_000;

#[derive(serde::Serialize)]
pub struct Coincidencia {
    ruta: String,
    linea: usize,
    columna: usize,
    texto: String,
}

#[derive(serde::Serialize)]
pub struct Resultado {
    coincidencias: Vec<Coincidencia>,
    truncado: bool,
    ignorados_git: bool,
    errores: usize,
}

/// En repositorios, Git aplica sus reglas de exclusión sin ejecutar un shell.
fn archivos_git(carpeta: &Path) -> Option<Vec<PathBuf>> {
    let salida = Command::new("git")
        .arg("-C")
        .arg(carpeta)
        .args([
            "ls-files",
            "--cached",
            "--others",
            "--exclude-standard",
            "-z",
        ])
        .output()
        .ok()?;
    if !salida.status.success() {
        return None;
    }
    let mut archivos = Vec::new();
    for bytes in salida.stdout.split(|b| *b == 0).filter(|b| !b.is_empty()) {
        let ruta = std::str::from_utf8(bytes).ok()?;
        let relativa = Path::new(ruta);
        if relativa
            .components()
            .any(|c| !matches!(c, std::path::Component::Normal(_)))
        {
            continue;
        }
        archivos.push(carpeta.join(relativa));
    }
    archivos.sort();
    archivos.dedup();
    Some(archivos)
}

fn recorrer(carpeta: &Path, archivos: &mut Vec<PathBuf>, errores: &mut usize) {
    if archivos.len() >= MAX_ARCHIVOS {
        return;
    }
    let entradas = match fs::read_dir(carpeta) {
        Ok(entradas) => entradas,
        Err(_) => {
            *errores += 1;
            return;
        }
    };
    for entrada in entradas {
        if archivos.len() >= MAX_ARCHIVOS {
            break;
        }
        let entrada = match entrada {
            Ok(e) => e,
            Err(_) => {
                *errores += 1;
                continue;
            }
        };
        let nombre = entrada.file_name();
        if matches!(
            nombre.to_str(),
            Some(".git" | "node_modules" | "target" | "dist")
        ) {
            continue;
        }
        match entrada.file_type() {
            Ok(tipo) if tipo.is_dir() => recorrer(&entrada.path(), archivos, errores),
            Ok(tipo) if tipo.is_file() => archivos.push(entrada.path()),
            Ok(_) => (),
            Err(_) => *errores += 1,
        }
    }
}

#[derive(serde::Serialize)]
pub struct ListaArchivos {
    archivos: Vec<String>,
    truncado: bool,
    ignorados_git: bool,
    errores: usize,
}

/// Lista archivos para navegación rápida, con las mismas reglas de búsqueda.
pub fn listar(carpeta: &str) -> Result<ListaArchivos, String> {
    let raiz = Path::new(carpeta);
    if !raiz.is_dir() {
        return Err("La carpeta del proyecto no existe".into());
    }
    let mut errores = 0;
    let mut archivos = archivos_git(raiz);
    let ignorados_git = archivos.is_some();
    let archivos = archivos.get_or_insert_with(|| {
        let mut a = Vec::new();
        recorrer(raiz, &mut a, &mut errores);
        a
    });
    archivos.sort();
    let truncado = archivos.len() >= MAX_ARCHIVOS;
    let archivos = archivos
        .iter()
        .take(MAX_ARCHIVOS)
        .filter_map(|ruta| match fs::symlink_metadata(ruta) {
            Ok(meta) if meta.is_file() => Some(ruta.to_string_lossy().into_owned()),
            Ok(_) => None,
            Err(_) => {
                errores += 1;
                None
            }
        })
        .collect();
    Ok(ListaArchivos {
        archivos,
        truncado,
        ignorados_git,
        errores,
    })
}

pub fn buscar(
    carpeta: &str,
    consulta: &str,
    expresion: bool,
    mayusculas: bool,
) -> Result<Resultado, String> {
    if consulta.is_empty() {
        return Err("Escribe un texto para buscar".into());
    }
    let patron = if expresion {
        consulta.to_string()
    } else {
        regex::escape(consulta)
    };
    let regex = RegexBuilder::new(&patron)
        .case_insensitive(!mayusculas)
        .size_limit(2 * 1024 * 1024)
        .build()
        .map_err(|e| format!("expresión inválida: {e}"))?;
    let raiz = Path::new(carpeta);
    if !raiz.is_dir() {
        return Err("La carpeta del proyecto no existe".into());
    }
    let mut errores = 0;
    let mut archivos = archivos_git(raiz);
    let ignorados_git = archivos.is_some();
    let archivos = archivos.get_or_insert_with(|| {
        let mut a = Vec::new();
        recorrer(raiz, &mut a, &mut errores);
        a
    });
    let mut truncado = archivos.len() >= MAX_ARCHIVOS;
    let mut coincidencias = Vec::new();
    for ruta in archivos.iter().take(MAX_ARCHIVOS) {
        let metadata = match fs::symlink_metadata(ruta) {
            Ok(m) => m,
            Err(_) => {
                errores += 1;
                continue;
            }
        };
        if !metadata.is_file() || metadata.len() > MAX_ARCHIVO {
            continue;
        }
        let contenido = match fs::read(ruta) {
            Ok(c) => c,
            Err(_) => {
                errores += 1;
                continue;
            }
        };
        if contenido.contains(&0) {
            continue;
        }
        let texto = match std::str::from_utf8(&contenido) {
            Ok(t) => t,
            Err(_) => continue,
        };
        buscar_en_texto(&regex, texto, ruta, &mut coincidencias);
        if coincidencias.len() >= MAX_RESULTADOS {
            truncado = true;
            break;
        }
    }
    Ok(Resultado {
        coincidencias,
        truncado,
        ignorados_git,
        errores,
    })
}

fn buscar_en_texto(regex: &Regex, texto: &str, ruta: &Path, coincidencias: &mut Vec<Coincidencia>) {
    for (indice, linea) in texto.lines().enumerate() {
        for encontrado in regex.find_iter(linea) {
            if coincidencias.len() >= MAX_RESULTADOS {
                return;
            }
            // Monaco usa columnas UTF-16, no bytes ni caracteres Unicode.
            let columna = linea[..encontrado.start()].encode_utf16().count() + 1;
            coincidencias.push(Coincidencia {
                ruta: ruta.to_string_lossy().into_owned(),
                linea: indice + 1,
                columna,
                texto: linea.chars().take(500).collect(),
            });
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn coincidencias_cuentan_utf16_y_regex() {
        let re = Regex::new("hola").unwrap();
        let mut resultados = Vec::new();
        buscar_en_texto(&re, "🌳 hola hola", Path::new("x"), &mut resultados);
        assert_eq!(resultados.len(), 2);
        assert_eq!(resultados[0].columna, 4);
        assert_eq!(resultados[1].columna, 9);
    }
    #[test]
    fn busca_literal_y_omite_binarios() {
        let dir = std::env::temp_dir().join(format!("dazt-busqueda-{}", std::process::id()));
        fs::create_dir_all(&dir).unwrap();
        fs::write(dir.join("a.txt"), "a.b\naXb").unwrap();
        fs::write(dir.join("b.bin"), b"a.b\0").unwrap();
        let literal = buscar(dir.to_str().unwrap(), "a.b", false, true).unwrap();
        assert_eq!(literal.coincidencias.len(), 1);
        let regex = buscar(dir.to_str().unwrap(), "a.b", true, true).unwrap();
        assert_eq!(regex.coincidencias.len(), 2);
        fs::remove_dir_all(dir).unwrap();
    }
    #[test]
    fn respeta_gitignore_en_repositorio() {
        let dir = std::env::temp_dir().join(format!("dazt-busqueda-git-{}", std::process::id()));
        fs::create_dir_all(&dir).unwrap();
        let git = Command::new("git")
            .arg("init")
            .arg("-q")
            .arg(&dir)
            .status()
            .unwrap();
        assert!(git.success());
        fs::write(dir.join(".gitignore"), "ignorado.txt\n").unwrap();
        fs::write(dir.join("ignorado.txt"), "busqueda unica").unwrap();
        fs::write(dir.join("visible.txt"), "busqueda unica").unwrap();
        let resultado = buscar(dir.to_str().unwrap(), "busqueda unica", false, true).unwrap();
        assert!(resultado.ignorados_git);
        assert_eq!(resultado.coincidencias.len(), 1);
        assert!(resultado.coincidencias[0].ruta.ends_with("visible.txt"));
        let lista = listar(dir.to_str().unwrap()).unwrap();
        assert!(lista.ignorados_git);
        assert!(lista
            .archivos
            .iter()
            .any(|ruta| ruta.ends_with("visible.txt")));
        assert!(!lista
            .archivos
            .iter()
            .any(|ruta| ruta.ends_with("ignorado.txt")));
        fs::remove_dir_all(dir).unwrap();
    }
}
