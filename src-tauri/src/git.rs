//! Operaciones Git del proyecto mediante argumentos explícitos, sin shell.
use std::io::Write;
use std::path::Path;
use std::process::{Command, Output, Stdio};

#[derive(serde::Serialize)]
pub struct EntradaGit {
    pub ruta: String,
    pub indice: char,
    pub trabajo: char,
    pub origen: Option<String>,
}

#[derive(serde::Serialize)]
pub struct EstadoGit {
    pub raiz: String,
    pub rama: String,
    pub archivos: Vec<EntradaGit>,
}

fn raiz(carpeta: &str) -> Result<String, String> {
    Ok(ejecutar(carpeta, &["rev-parse", "--show-toplevel"])?
        .trim_end_matches(['\r', '\n'])
        .to_string())
}

fn comando(carpeta: &str, argumentos: &[&str]) -> Result<Output, String> {
    if !Path::new(carpeta).is_dir() {
        return Err("la carpeta del proyecto no existe".into());
    }
    Command::new("git")
        .arg("-C")
        .arg(carpeta)
        .args(argumentos)
        .env_remove("GIT_DIR")
        .env_remove("GIT_WORK_TREE")
        .env_remove("GIT_INDEX_FILE")
        .env("GIT_TERMINAL_PROMPT", "0")
        .env("GCM_INTERACTIVE", "Never")
        .stdin(Stdio::null())
        .output()
        .map_err(|error| format!("no se pudo ejecutar Git: {error}"))
}

fn resultado(salida: Output) -> Result<String, String> {
    if !salida.status.success() {
        let error = String::from_utf8_lossy(&salida.stderr).trim().to_string();
        return Err(if error.is_empty() {
            "la operación de Git falló".into()
        } else {
            error
        });
    }
    String::from_utf8(salida.stdout).map_err(|_| "Git devolvió texto que no es UTF-8".into())
}

fn ejecutar(carpeta: &str, argumentos: &[&str]) -> Result<String, String> {
    resultado(comando(carpeta, argumentos)?)
}

pub fn estado(carpeta: &str) -> Result<EstadoGit, String> {
    let raiz = raiz(carpeta)?;
    let rama = ejecutar(&raiz, &["branch", "--show-current"])?;
    let salida = ejecutar(
        &raiz,
        &["status", "--porcelain=v1", "-z", "--untracked-files=all"],
    )?;
    let mut registros = salida.split('\0');
    let mut archivos = Vec::new();
    while let Some(registro) = registros.next() {
        if registro.is_empty() {
            continue;
        }
        let bytes = registro.as_bytes();
        if bytes.len() < 4 || bytes[2] != b' ' || !bytes[0].is_ascii() || !bytes[1].is_ascii() {
            return Err("Git devolvió un estado de archivo inválido".into());
        }
        let indice = bytes[0] as char;
        let trabajo = bytes[1] as char;
        let ruta = registro[3..].to_string();
        let origen = if matches!(indice, 'R' | 'C') || matches!(trabajo, 'R' | 'C') {
            Some(
                registros
                    .next()
                    .ok_or("Git omitió la ruta original")?
                    .to_string(),
            )
        } else {
            None
        };
        archivos.push(EntradaGit {
            ruta,
            indice,
            trabajo,
            origen,
        });
    }
    Ok(EstadoGit {
        raiz,
        rama: if rama.trim().is_empty() {
            "HEAD separado".into()
        } else {
            rama.trim().into()
        },
        archivos,
    })
}

fn ruta_literal(ruta: &str) -> Result<String, String> {
    if ruta.is_empty() || ruta.contains('\0') || Path::new(ruta).is_absolute() {
        return Err("ruta de Git inválida".into());
    }
    Ok(format!(":(literal){ruta}"))
}

pub fn preparar(carpeta: &str, ruta: &str) -> Result<(), String> {
    let carpeta = raiz(carpeta)?;
    let ruta = ruta_literal(ruta)?;
    ejecutar(&carpeta, &["add", "--", &ruta]).map(|_| ())
}

pub fn retirar(carpeta: &str, ruta: &str) -> Result<(), String> {
    let carpeta = raiz(carpeta)?;
    let ruta = ruta_literal(ruta)?;
    let tiene_head = comando(&carpeta, &["rev-parse", "--verify", "HEAD"])?
        .status
        .success();
    if tiene_head {
        ejecutar(&carpeta, &["restore", "--staged", "--", &ruta]).map(|_| ())
    } else {
        ejecutar(&carpeta, &["rm", "--cached", "-r", "-q", "--", &ruta]).map(|_| ())
    }
}

pub fn diferencia(carpeta: &str, ruta: &str, preparada: bool) -> Result<String, String> {
    let carpeta = raiz(carpeta)?;
    let ruta = ruta_literal(ruta)?;
    let mut args = vec!["diff", "--no-color", "--no-ext-diff", "--no-textconv"];
    if preparada {
        args.push("--cached");
    }
    args.extend(["--", ruta.as_str()]);
    ejecutar(&carpeta, &args)
}

/// Aplica un fragmento solo si el diff sigue siendo exactamente el mostrado.
pub fn aplicar_fragmento(
    carpeta: &str,
    ruta: &str,
    preparado: bool,
    indice: usize,
    version: &str,
) -> Result<(), String> {
    let diff = diferencia(carpeta, ruta, preparado)?;
    if diff != version {
        return Err("los cambios han variado; vuelve a abrir la diferencia".into());
    }
    let mut cabecera = String::new();
    let mut fragmentos: Vec<String> = Vec::new();
    for linea in diff.split_inclusive('\n') {
        if linea.starts_with("@@ ") {
            fragmentos.push(String::new());
        }
        if let Some(fragmento) = fragmentos.last_mut() {
            fragmento.push_str(linea);
        } else {
            cabecera.push_str(linea);
        }
    }
    let fragmento = fragmentos.get(indice).ok_or("el fragmento ya no existe")?;
    let parche = format!("{cabecera}{fragmento}");
    let raiz = raiz(carpeta)?;
    let mut comando = Command::new("git");
    comando.arg("-C").arg(raiz).args(["apply", "--cached"]);
    if preparado {
        comando.arg("--reverse");
    }
    let mut proceso = comando
        .arg("-")
        .env_remove("GIT_DIR")
        .env_remove("GIT_WORK_TREE")
        .env_remove("GIT_INDEX_FILE")
        .env("GIT_TERMINAL_PROMPT", "0")
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|error| format!("no se pudo ejecutar Git: {error}"))?;
    let mut entrada = proceso
        .stdin
        .take()
        .ok_or("no se pudo abrir la entrada de Git")?;
    let escritura = entrada.write_all(parche.as_bytes());
    drop(entrada);
    let salida = proceso
        .wait_with_output()
        .map_err(|error| format!("no se pudo esperar a Git: {error}"))?;
    resultado(salida)?;
    escritura.map_err(|error| format!("no se pudo enviar el fragmento a Git: {error}"))?;
    Ok(())
}

pub fn confirmar(carpeta: &str, mensaje: &str) -> Result<(), String> {
    if mensaje.trim().is_empty() || mensaje.len() > 10_000 || mensaje.contains('\0') {
        return Err("escribe un mensaje de commit válido".into());
    }
    ejecutar(carpeta, &["commit", "-m", mensaje]).map(|_| ())
}

pub fn ramas(carpeta: &str) -> Result<Vec<String>, String> {
    Ok(ejecutar(carpeta, &["branch", "--format=%(refname:short)"])?
        .lines()
        .map(str::to_string)
        .collect())
}

pub fn cambiar_rama(carpeta: &str, rama: &str, crear: bool) -> Result<(), String> {
    if rama.is_empty() || rama.starts_with('-') || rama.contains('\0') {
        return Err("nombre de rama inválido".into());
    }
    if crear {
        ejecutar(carpeta, &["switch", "-c", rama]).map(|_| ())
    } else {
        ejecutar(carpeta, &["switch", "--", rama]).map(|_| ())
    }
}

pub fn historial(carpeta: &str) -> Result<String, String> {
    ejecutar(
        carpeta,
        &["log", "-n", "50", "--date=short", "--format=%h  %ad  %s"],
    )
}

pub fn remoto(carpeta: &str, subir: bool) -> Result<String, String> {
    if subir {
        ejecutar(carpeta, &["push"])
    } else {
        ejecutar(carpeta, &["pull", "--ff-only"])
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    use std::sync::atomic::{AtomicU64, Ordering};
    static ID: AtomicU64 = AtomicU64::new(0);

    #[test]
    fn ciclo_basico_y_rutas_literales() {
        let dir = std::env::temp_dir().join(format!(
            "dazt-git-{}-{}",
            std::process::id(),
            ID.fetch_add(1, Ordering::Relaxed)
        ));
        fs::create_dir_all(&dir).unwrap();
        let carpeta = dir.to_str().unwrap();
        ejecutar(carpeta, &["init", "-q"]).unwrap();
        ejecutar(carpeta, &["config", "user.email", "test@example.invalid"]).unwrap();
        ejecutar(carpeta, &["config", "user.name", "Prueba"]).unwrap();
        fs::write(dir.join("a[bc].txt"), "contenido\n").unwrap();
        let entrada = estado(carpeta).unwrap().archivos.pop().unwrap();
        assert_eq!(entrada.ruta, "a[bc].txt");
        preparar(carpeta, &entrada.ruta).unwrap();
        assert_eq!(estado(carpeta).unwrap().archivos[0].indice, 'A');
        retirar(carpeta, &entrada.ruta).unwrap();
        assert_eq!(estado(carpeta).unwrap().archivos[0].indice, '?');
        preparar(carpeta, &entrada.ruta).unwrap();
        confirmar(carpeta, "primer commit").unwrap();
        assert!(estado(carpeta).unwrap().archivos.is_empty());
        assert!(historial(carpeta).unwrap().contains("primer commit"));
        fs::write(dir.join("a[bc].txt"), "contenido nuevo\n").unwrap();
        assert!(diferencia(carpeta, "a[bc].txt", false)
            .unwrap()
            .contains("+contenido nuevo"));
        preparar(carpeta, "a[bc].txt").unwrap();
        assert!(diferencia(carpeta, "a[bc].txt", true)
            .unwrap()
            .contains("+contenido nuevo"));
        cambiar_rama(carpeta, "rama-prueba", true).unwrap();
        assert_eq!(estado(carpeta).unwrap().rama, "rama-prueba");
        fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn prepara_y_retira_fragmentos_sin_aplicar_diff_obsoleto() {
        let dir = std::env::temp_dir().join(format!(
            "dazt-git-hunks-{}-{}",
            std::process::id(),
            ID.fetch_add(1, Ordering::Relaxed)
        ));
        fs::create_dir_all(&dir).unwrap();
        let carpeta = dir.to_str().unwrap();
        ejecutar(carpeta, &["init", "-q"]).unwrap();
        ejecutar(carpeta, &["config", "user.email", "test@example.invalid"]).unwrap();
        ejecutar(carpeta, &["config", "user.name", "Prueba"]).unwrap();
        let original = (0..30).map(|i| format!("línea {i}\n")).collect::<String>();
        fs::write(dir.join("archivo.txt"), &original).unwrap();
        preparar(carpeta, "archivo.txt").unwrap();
        confirmar(carpeta, "base").unwrap();
        let cambiado = original
            .replace("línea 1\n", "primer cambio\n")
            .replace("línea 28\n", "último cambio\n");
        fs::write(dir.join("archivo.txt"), cambiado).unwrap();
        let diff = diferencia(carpeta, "archivo.txt", false).unwrap();
        assert_eq!(diff.lines().filter(|l| l.starts_with("@@ ")).count(), 2);
        aplicar_fragmento(carpeta, "archivo.txt", false, 0, &diff).unwrap();
        assert!(aplicar_fragmento(carpeta, "archivo.txt", false, 0, &diff).is_err());
        let preparado = diferencia(carpeta, "archivo.txt", true).unwrap();
        assert!(preparado.contains("+primer cambio"));
        assert!(!preparado.contains("+último cambio"));
        aplicar_fragmento(carpeta, "archivo.txt", true, 0, &preparado).unwrap();
        assert!(diferencia(carpeta, "archivo.txt", true).unwrap().is_empty());
        fs::remove_dir_all(&dir).ok();
    }
}
