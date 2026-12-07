//! Transporte LSP por stdio. Solo inicia ejecutables elegidos explícitamente.
use std::collections::HashMap;
use std::io::{self, BufRead, BufReader, Read, Write};
use std::process::{Child, ChildStdin, Command, Stdio};
use std::sync::{Arc, Mutex};
use tauri::{AppHandle, Emitter};

const MAX_MENSAJE: usize = 8 * 1024 * 1024;
const MAX_CABECERA: usize = 16 * 1024;

#[derive(Clone, serde::Serialize)]
struct Mensaje {
    sesion: String,
    contenido: serde_json::Value,
}

struct Proceso {
    hijo: Mutex<Child>,
    entrada: Mutex<ChildStdin>,
}

impl Proceso {
    fn terminar(&self) {
        if let Ok(mut hijo) = self.hijo.lock() {
            let _ = hijo.kill();
            let _ = hijo.wait();
        }
    }
}

pub struct Estado {
    procesos: Mutex<HashMap<String, Arc<Proceso>>>,
}

impl Estado {
    pub fn nuevo() -> Self {
        Self {
            procesos: Mutex::new(HashMap::new()),
        }
    }

    pub fn iniciar(
        &self,
        app: AppHandle,
        sesion: String,
        carpeta: String,
        ejecutable: String,
        argumentos: Vec<String>,
    ) -> Result<(), String> {
        if sesion.is_empty()
            || sesion.len() > 100
            || ejecutable.trim().is_empty()
            || argumentos.len() > 64
        {
            return Err("configuración del servidor inválida".into());
        }
        if !std::path::Path::new(&carpeta).is_dir() {
            return Err("la carpeta no existe".into());
        }
        let mut procesos = self.procesos.lock().map_err(|e| e.to_string())?;
        if procesos.contains_key(&sesion) {
            return Err("la sesión de lenguaje ya existe".into());
        }
        let mut hijo = Command::new(&ejecutable)
            .args(&argumentos)
            .current_dir(carpeta)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .spawn()
            .map_err(|e| format!("no se pudo iniciar {ejecutable}: {e}"))?;
        let entrada = match hijo.stdin.take() {
            Some(v) => v,
            None => {
                let _ = hijo.kill();
                let _ = hijo.wait();
                return Err("el servidor no abrió su entrada".into());
            }
        };
        let salida = match hijo.stdout.take() {
            Some(v) => v,
            None => {
                let _ = hijo.kill();
                let _ = hijo.wait();
                return Err("el servidor no abrió su salida".into());
            }
        };
        procesos.insert(
            sesion.clone(),
            Arc::new(Proceso {
                hijo: Mutex::new(hijo),
                entrada: Mutex::new(entrada),
            }),
        );
        std::thread::spawn(move || {
            let mut lector = BufReader::new(salida);
            loop {
                match leer_mensaje(&mut lector) {
                    Ok(Some(contenido)) => {
                        if app
                            .emit(
                                "lsp-mensaje",
                                Mensaje {
                                    sesion: sesion.clone(),
                                    contenido,
                                },
                            )
                            .is_err()
                        {
                            break;
                        }
                    }
                    Ok(None) => break,
                    Err(error) => {
                        let _ = app.emit(
                            "lsp-error",
                            Mensaje {
                                sesion: sesion.clone(),
                                contenido: serde_json::Value::String(error.to_string()),
                            },
                        );
                        break;
                    }
                }
            }
            let _ = app.emit("lsp-fin", sesion);
        });
        Ok(())
    }

    pub fn enviar(&self, sesion: &str, contenido: serde_json::Value) -> Result<(), String> {
        let bytes = serde_json::to_vec(&contenido).map_err(|e| e.to_string())?;
        if bytes.len() > MAX_MENSAJE {
            return Err("mensaje de lenguaje demasiado grande".into());
        }
        let proceso = self
            .procesos
            .lock()
            .map_err(|e| e.to_string())?
            .get(sesion)
            .cloned()
            .ok_or("sesión de lenguaje no disponible")?;
        let mut entrada = proceso.entrada.lock().map_err(|e| e.to_string())?;
        write!(entrada, "Content-Length: {}\r\n\r\n", bytes.len()).map_err(|e| e.to_string())?;
        entrada
            .write_all(&bytes)
            .and_then(|_| entrada.flush())
            .map_err(|e| format!("no se pudo enviar al servidor: {e}"))
    }

    pub fn detener(&self, sesion: &str) -> Result<(), String> {
        let proceso = self
            .procesos
            .lock()
            .map_err(|e| e.to_string())?
            .remove(sesion);
        if let Some(proceso) = proceso {
            proceso.terminar();
        }
        Ok(())
    }
}

impl Drop for Estado {
    fn drop(&mut self) {
        if let Ok(procesos) = self.procesos.get_mut() {
            for proceso in procesos.values() {
                proceso.terminar();
            }
        }
    }
}

/// Lee un mensaje completo, incluyendo cabeceras que llegan en varios bloques.
fn leer_mensaje<R: BufRead>(lector: &mut R) -> io::Result<Option<serde_json::Value>> {
    let mut longitud = None;
    let mut total = 0;
    loop {
        let mut linea = Vec::new();
        let leidos = lector
            .take((MAX_CABECERA + 1) as u64)
            .read_until(b'\n', &mut linea)?;
        if leidos == 0 && total == 0 {
            return Ok(None);
        }
        total += leidos;
        if leidos == 0 || total > MAX_CABECERA || !linea.ends_with(b"\n") {
            return Err(io::Error::new(
                io::ErrorKind::InvalidData,
                "cabecera LSP incompleta o demasiado grande",
            ));
        }
        if linea == b"\r\n" || linea == b"\n" {
            break;
        }
        let texto = std::str::from_utf8(&linea)
            .map_err(|_| io::Error::new(io::ErrorKind::InvalidData, "cabecera LSP no es UTF-8"))?;
        if let Some((clave, valor)) = texto.trim_end().split_once(':') {
            if clave.eq_ignore_ascii_case("content-length") {
                if longitud.is_some() {
                    return Err(io::Error::new(
                        io::ErrorKind::InvalidData,
                        "longitud duplicada",
                    ));
                }
                longitud = Some(valor.trim().parse::<usize>().map_err(|_| {
                    io::Error::new(io::ErrorKind::InvalidData, "longitud LSP inválida")
                })?);
            }
        }
    }
    let longitud = longitud
        .ok_or_else(|| io::Error::new(io::ErrorKind::InvalidData, "falta Content-Length"))?;
    if longitud > MAX_MENSAJE {
        return Err(io::Error::new(
            io::ErrorKind::InvalidData,
            "mensaje LSP demasiado grande",
        ));
    }
    let mut cuerpo = vec![0; longitud];
    lector.read_exact(&mut cuerpo)?;
    serde_json::from_slice(&cuerpo)
        .map(Some)
        .map_err(|e| io::Error::new(io::ErrorKind::InvalidData, e))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn lee_mensajes_con_encabezados_y_utf8() {
        let contenido = "{\"texto\":\"árbol\"}";
        let bytes = format!("Content-Type: application/vscode-jsonrpc; charset=utf-8\r\nContent-Length: {}\r\n\r\n{}", contenido.len(), contenido);
        let mut lector = BufReader::with_capacity(3, bytes.as_bytes());
        assert_eq!(
            leer_mensaje(&mut lector).unwrap().unwrap()["texto"],
            "árbol"
        );
        assert!(leer_mensaje(&mut lector).unwrap().is_none());
    }
    #[test]
    fn rechaza_longitud_invalida_y_cuerpos_excesivos() {
        for entrada in [
            "Content-Length: 99999999\r\n\r\n",
            "Content-Length: 3\r\nContent-Length: 3\r\n\r\nabc",
            "otro: valor\r\n\r\n",
        ] {
            assert!(leer_mensaje(&mut BufReader::new(entrada.as_bytes())).is_err());
        }
    }
}
