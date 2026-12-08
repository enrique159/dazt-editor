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

/// Diferencia del archivo contra HEAD con contexto cero, para el margen del
/// editor. Incluye lo ya preparado; los archivos sin seguimiento se comparan
/// contra vacío para marcarlos enteros, y los ignorados devuelven vacío.
/// Sin HEAD (repositorio recién creado) recurre a la diferencia contra el índice.
pub fn diferencia_gutter(carpeta: &str, ruta: &str) -> Result<String, String> {
    let carpeta = raiz(carpeta)?;
    let literal = ruta_literal(ruta)?;
    let estado = ejecutar(
        &carpeta,
        &[
            "status",
            "--porcelain=v1",
            "-z",
            "--ignored",
            "--untracked-files=all",
            "--",
            &literal,
        ],
    )?;
    let marca: String = estado.chars().take(2).collect();
    if marca == "!!" {
        return Ok(String::new());
    }
    if marca == "??" {
        return diferencia_contra_vacio(&carpeta, ruta);
    }
    let mut args = vec![
        "diff",
        "--no-color",
        "--no-ext-diff",
        "--no-textconv",
        "-U0",
        "HEAD",
        "--",
    ];
    args.push(literal.as_str());
    match ejecutar(&carpeta, &args) {
        Ok(diff) => Ok(diff),
        Err(_) => {
            let mut args = vec![
                "diff",
                "--no-color",
                "--no-ext-diff",
                "--no-textconv",
                "-U0",
                "--",
            ];
            args.push(literal.as_str());
            ejecutar(&carpeta, &args)
        }
    }
}

/// Compara un archivo sin seguimiento contra vacío para marcarlo entero.
/// `git diff` (y `--no-index`) devuelve 1 cuando hay diferencias: no es un error.
fn diferencia_contra_vacio(carpeta: &str, ruta: &str) -> Result<String, String> {
    // La ruta llega en formato POSIX (como la emite Git); se vuelve nativa.
    let absoluta = Path::new(carpeta).join(ruta.replace('/', std::path::MAIN_SEPARATOR_STR));
    // `NUL` es el `/dev/null` de Windows.
    let vacio = if cfg!(windows) { "NUL" } else { "/dev/null" };
    let salida = Command::new("git")
        .arg("-C")
        .arg(carpeta)
        .args([
            "diff",
            "--no-color",
            "--no-ext-diff",
            "--no-textconv",
            "-U0",
            "--no-index",
            "--",
            vacio,
            absoluta.to_string_lossy().as_ref(),
        ])
        .env_remove("GIT_DIR")
        .env_remove("GIT_WORK_TREE")
        .env_remove("GIT_INDEX_FILE")
        .env("GIT_TERMINAL_PROMPT", "0")
        .stdin(Stdio::null())
        .output()
        .map_err(|error| format!("no se pudo ejecutar Git: {error}"))?;
    if salida.status.code() == Some(1) {
        String::from_utf8(salida.stdout).map_err(|_| "Git devolvió texto que no es UTF-8".into())
    } else {
        resultado(salida)
    }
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

/// Rama local con su último commit, ordenada por actividad reciente.
#[derive(serde::Serialize)]
pub struct RamaDetallada {
    pub nombre: String,
    pub autor: String,
    pub fecha: i64,
    pub asunto: String,
}

pub fn ramas_detalle(carpeta: &str) -> Result<Vec<RamaDetallada>, String> {
    // `for-each-ref` no interpreta escapes en `--format`, así que se pide
    // cada campo por separado con el mismo orden y se combinan por línea.
    let carpeta = raiz(carpeta)?;
    let campo = |atomo: &str| -> Result<Vec<String>, String> {
        let formato = format!("--format=%({atomo})");
        Ok(ejecutar(
            &carpeta,
            &[
                "for-each-ref",
                "--sort=-committerdate",
                formato.as_str(),
                "refs/heads",
            ],
        )?
        .lines()
        .map(str::to_string)
        .collect())
    };
    let nombres = campo("refname:short")?;
    let autores = campo("authorname")?;
    let fechas = campo("committerdate:unix")?;
    let asuntos = campo("subject")?;
    if nombres.len() != autores.len()
        || nombres.len() != fechas.len()
        || nombres.len() != asuntos.len()
    {
        return Err("Git devolvió listas de ramas desalineadas".into());
    }
    Ok(nombres
        .into_iter()
        .zip(autores)
        .zip(fechas)
        .zip(asuntos)
        .filter(|(((nombre, _), _), _)| !nombre.trim().is_empty())
        .map(|(((nombre, autor), fecha), asunto)| RamaDetallada {
            nombre,
            autor,
            fecha: fecha.parse().unwrap_or(0),
            asunto,
        })
        .collect())
}

/// Entrada de `git stash list` para la pestaña de guardados.
#[derive(serde::Serialize)]
pub struct Guardado {
    pub indice: usize,
    pub autor: String,
    pub fecha: i64,
    pub mensaje: String,
}

pub fn stash_lista(carpeta: &str) -> Result<Vec<Guardado>, String> {
    let carpeta = raiz(carpeta)?;
    let salida = ejecutar(&carpeta, &["stash", "list", "--format=%an%x00%ct%x00%s"])?;
    let mut guardados = Vec::new();
    for (indice, linea) in salida.lines().enumerate() {
        if linea.trim().is_empty() {
            continue;
        }
        let mut partes = linea.split('\0');
        guardados.push(Guardado {
            indice,
            autor: partes.next().unwrap_or("").to_string(),
            fecha: partes.next().unwrap_or("0").parse().unwrap_or(0),
            mensaje: partes.next().unwrap_or("").to_string(),
        });
    }
    Ok(guardados)
}

pub fn stash_aplicar(carpeta: &str, indice: usize) -> Result<(), String> {
    if indice > 999 {
        return Err("índice de guardado inválido".into());
    }
    let carpeta = raiz(carpeta)?;
    ejecutar(
        &carpeta,
        &["stash", "apply", &format!("stash@{{{indice}}}")],
    )
    .map(|_| ())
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
    fn ramas_detalle_ordena_y_describe() {
        let dir = std::env::temp_dir().join(format!(
            "dazt-git-ramas-{}-{}",
            std::process::id(),
            ID.fetch_add(1, Ordering::Relaxed)
        ));
        fs::create_dir_all(&dir).unwrap();
        let carpeta = dir.to_str().unwrap();
        ejecutar(carpeta, &["init", "-q"]).unwrap();
        ejecutar(carpeta, &["config", "user.email", "test@example.invalid"]).unwrap();
        ejecutar(carpeta, &["config", "user.name", "Prueba"]).unwrap();
        fs::write(dir.join("base.txt"), "base\n").unwrap();
        preparar(carpeta, "base.txt").unwrap();
        confirmar(carpeta, "commit base").unwrap();
        let primera = estado(carpeta).unwrap().rama;
        // Los instantes Unix tienen resolución de un segundo: separar los
        // commits para que el orden por fecha sea determinista.
        std::thread::sleep(std::time::Duration::from_millis(1100));
        cambiar_rama(carpeta, "segunda", true).unwrap();
        fs::write(dir.join("otra.txt"), "otra\n").unwrap();
        preparar(carpeta, "otra.txt").unwrap();
        confirmar(carpeta, "commit segunda").unwrap();
        let detalle = ramas_detalle(carpeta).unwrap();
        assert_eq!(detalle.len(), 2);
        assert_eq!(detalle[0].nombre, "segunda");
        assert_eq!(detalle[0].autor, "Prueba");
        assert_eq!(detalle[0].asunto, "commit segunda");
        assert!(detalle[0].fecha > 0);
        assert_eq!(detalle[1].nombre, primera);
        assert!(detalle[1].fecha <= detalle[0].fecha);
        fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn stash_lista_y_aplicar() {
        let dir = std::env::temp_dir().join(format!(
            "dazt-git-stash-{}-{}",
            std::process::id(),
            ID.fetch_add(1, Ordering::Relaxed)
        ));
        fs::create_dir_all(&dir).unwrap();
        let carpeta = dir.to_str().unwrap();
        ejecutar(carpeta, &["init", "-q"]).unwrap();
        ejecutar(carpeta, &["config", "user.email", "test@example.invalid"]).unwrap();
        ejecutar(carpeta, &["config", "user.name", "Prueba"]).unwrap();
        fs::write(dir.join("nota.txt"), "original\n").unwrap();
        preparar(carpeta, "nota.txt").unwrap();
        confirmar(carpeta, "base").unwrap();
        assert!(stash_lista(carpeta).unwrap().is_empty());
        fs::write(dir.join("nota.txt"), "cambiada\n").unwrap();
        ejecutar(carpeta, &["stash", "push", "-m", "cambio temporal"]).unwrap();
        let guardados = stash_lista(carpeta).unwrap();
        assert_eq!(guardados.len(), 1);
        assert_eq!(guardados[0].indice, 0);
        assert_eq!(guardados[0].autor, "Prueba");
        assert!(guardados[0].mensaje.contains("cambio temporal"));
        stash_aplicar(carpeta, 0).unwrap();
        assert_eq!(
            fs::read_to_string(dir.join("nota.txt")).unwrap(),
            "cambiada\n"
        );
        assert!(stash_aplicar(carpeta, 1000).is_err());
        fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn gutter_compara_contra_head_y_archivos_nuevos() {
        let dir = std::env::temp_dir().join(format!(
            "dazt-git-gutter-{}-{}",
            std::process::id(),
            ID.fetch_add(1, Ordering::Relaxed)
        ));
        fs::create_dir_all(&dir).unwrap();
        let carpeta = dir.to_str().unwrap();
        ejecutar(carpeta, &["init", "-q"]).unwrap();
        ejecutar(carpeta, &["config", "user.email", "test@example.invalid"]).unwrap();
        ejecutar(carpeta, &["config", "user.name", "Prueba"]).unwrap();
        fs::write(dir.join(".gitignore"), "*.log\n").unwrap();
        fs::write(dir.join("base.txt"), "uno\ndos\ntres\n").unwrap();
        ejecutar(carpeta, &["add", "-A"]).unwrap();
        ejecutar(carpeta, &["commit", "-qm", "base"]).unwrap();
        // Sin cambios no hay marcas.
        assert_eq!(diferencia_gutter(carpeta, "base.txt").unwrap(), "");
        fs::write(dir.join("base.txt"), "uno\nDOS\ntres\ncuatro\n").unwrap();
        let diff = diferencia_gutter(carpeta, "base.txt").unwrap();
        assert!(diff.contains("@@"), "sin fragmentos: {diff}");
        assert!(diff.lines().any(|l| l == "+DOS"));
        assert!(diff.lines().any(|l| l == "+cuatro"));
        // Sin seguimiento se compara contra vacío: todo el archivo es nuevo.
        fs::write(dir.join("nuevo.txt"), "a\nb\n").unwrap();
        let diff = diferencia_gutter(carpeta, "nuevo.txt").unwrap();
        let anadidas: Vec<_> = diff
            .lines()
            .filter(|l| l.starts_with('+') && !l.starts_with("+++"))
            .collect();
        assert_eq!(anadidas, vec!["+a", "+b"]);
        // Lo ignorado no marca nada.
        fs::write(dir.join("ignorado.log"), "nada\n").unwrap();
        assert_eq!(diferencia_gutter(carpeta, "ignorado.log").unwrap(), "");
        fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn gutter_sin_head_recurre_al_indice() {
        let dir = std::env::temp_dir().join(format!(
            "dazt-git-gutter-sin-head-{}-{}",
            std::process::id(),
            ID.fetch_add(1, Ordering::Relaxed)
        ));
        fs::create_dir_all(&dir).unwrap();
        let carpeta = dir.to_str().unwrap();
        ejecutar(carpeta, &["init", "-q"]).unwrap();
        ejecutar(carpeta, &["config", "user.email", "test@example.invalid"]).unwrap();
        ejecutar(carpeta, &["config", "user.name", "Prueba"]).unwrap();
        fs::write(dir.join("f.txt"), "uno\n").unwrap();
        ejecutar(carpeta, &["add", "f.txt"]).unwrap();
        fs::write(dir.join("f.txt"), "uno\ndos\n").unwrap();
        let diff = diferencia_gutter(carpeta, "f.txt").unwrap();
        assert!(diff.lines().any(|l| l == "+dos"), "sin diff: {diff}");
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
