//! Sesión PTY única para el panel inferior, reescrita desde cero.
//!
//! `Sesion::abrir` es pura y testeable (comunica por canal); `Estado`
//! la envuelve y reenvía la salida al frontend como eventos Tauri.

use portable_pty::{native_pty_system, CommandBuilder, MasterPty, PtySize};
use std::io::{Read, Write};
use std::sync::{mpsc, Mutex};
use tauri::{AppHandle, Emitter};

/// Eventos del lector hacia el dueño de la sesión.
pub enum Evento {
    Salida(Vec<u8>),
    Fin,
}

/// Sesión con el maestro PTY y su escritor.
pub struct Sesion {
    maestro: Box<dyn MasterPty + Send>,
    escritor: Box<dyn Write + Send>,
}

impl Sesion {
    /// Abre el shell por defecto en `cwd` y bombea su salida a `salida`.
    /// Un `Evento::Fin` avisa de que el proceso terminó.
    pub fn abrir(
        cwd: Option<&str>,
        columnas: u16,
        filas: u16,
        salida: mpsc::Sender<Evento>,
    ) -> Result<Self, String> {
        let par = native_pty_system()
            .openpty(tamano(columnas, filas))
            .map_err(|e| format!("no se pudo abrir el PTY: {e}"))?;
        let mut comando = CommandBuilder::new_default_prog();
        if let Some(dir) = cwd {
            comando.cwd(dir);
        }
        comando.env("TERM", "xterm-256color");
        comando.env("COLORTERM", "truecolor");
        par.slave
            .spawn_command(comando)
            .map_err(|e| format!("no se pudo arrancar el shell: {e}"))?;
        drop(par.slave);
        let lector = par
            .master
            .try_clone_reader()
            .map_err(|e| format!("no se pudo leer el PTY: {e}"))?;
        std::thread::spawn(move || bombear_lector(lector, salida));
        let escritor = par
            .master
            .take_writer()
            .map_err(|e| format!("no se pudo escribir al PTY: {e}"))?;
        Ok(Self {
            maestro: par.master,
            escritor,
        })
    }

    pub fn escribir(&mut self, datos: &[u8]) -> Result<(), String> {
        self.escritor
            .write_all(datos)
            .map_err(|e| format!("no se pudo escribir al shell: {e}"))
    }

    pub fn redimensionar(&self, columnas: u16, filas: u16) -> Result<(), String> {
        self.maestro
            .resize(tamano(columnas, filas))
            .map_err(|e| format!("no se pudo redimensionar: {e}"))
    }
}

fn tamano(columnas: u16, filas: u16) -> PtySize {
    PtySize {
        rows: filas.max(1),
        cols: columnas.max(1),
        pixel_width: 0,
        pixel_height: 0,
    }
}

/// Lee el PTY hasta EOF. Conserva los restos de secuencias UTF-8
/// partidas entre lecturas para no emitir caracteres rotos.
fn bombear_lector(mut lector: Box<dyn Read + Send>, salida: mpsc::Sender<Evento>) {
    let mut resto = Vec::new();
    let mut buf = [0u8; 8192];
    loop {
        match lector.read(&mut buf) {
            Ok(0) => break,
            Ok(n) => {
                let mut bloque = std::mem::take(&mut resto);
                bloque.extend_from_slice(&buf[..n]);
                match std::str::from_utf8(&bloque) {
                    Ok(_) => {
                        if salida.send(Evento::Salida(bloque)).is_err() {
                            break;
                        }
                    }
                    Err(e) => {
                        let validos = e.valid_up_to();
                        let resto_nuevo = bloque.split_off(validos);
                        if !bloque.is_empty() && salida.send(Evento::Salida(bloque)).is_err() {
                            break;
                        }
                        resto = resto_nuevo;
                    }
                }
            }
            Err(_) => break,
        }
    }
    if !resto.is_empty() {
        let _ = salida.send(Evento::Salida(
            String::from_utf8_lossy(&resto).into_owned().into_bytes(),
        ));
    }
    let _ = salida.send(Evento::Fin);
}

/// Estado compartido de Tauri: como mucho una sesión viva.
pub struct Estado {
    sesion: Mutex<Option<Sesion>>,
}

impl Estado {
    pub fn nuevo() -> Self {
        Self {
            sesion: Mutex::new(None),
        }
    }

    pub fn iniciar(&self, app: AppHandle, cwd: Option<String>) -> Result<(), String> {
        let (tx, rx) = mpsc::channel();
        let sesion = Sesion::abrir(cwd.as_deref(), 80, 24, tx)?;
        *self.sesion.lock().map_err(|e| e.to_string())? = Some(sesion);
        std::thread::spawn(move || {
            for evento in rx {
                match evento {
                    Evento::Salida(bytes) => {
                        let texto = String::from_utf8_lossy(&bytes).into_owned();
                        let _ = app.emit("pty-salida", texto);
                    }
                    Evento::Fin => {
                        let _ = app.emit("pty-fin", ());
                        break;
                    }
                }
            }
        });
        Ok(())
    }

    pub fn escribir(&self, datos: &[u8]) -> Result<(), String> {
        match self.sesion.lock().map_err(|e| e.to_string())?.as_mut() {
            Some(s) => s.escribir(datos),
            None => Err("shell no disponible: pulsa reiniciar".to_string()),
        }
    }

    pub fn redimensionar(&self, columnas: u16, filas: u16) -> Result<(), String> {
        match self.sesion.lock().map_err(|e| e.to_string())?.as_ref() {
            Some(s) => s.redimensionar(columnas, filas),
            None => Err("shell no disponible: pulsa reiniciar".to_string()),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::{Duration, Instant};

    fn esperar_marcador(rx: &mpsc::Receiver<Evento>, marcador: &str) -> Vec<u8> {
        let limite = Instant::now() + Duration::from_secs(10);
        let mut todo = Vec::new();
        while Instant::now() < limite {
            match rx.recv_timeout(Duration::from_millis(100)) {
                Ok(Evento::Salida(b)) => {
                    todo.extend_from_slice(&b);
                    if String::from_utf8_lossy(&todo).contains(marcador) {
                        return todo;
                    }
                }
                Ok(Evento::Fin) => break,
                Err(_) => {}
            }
        }
        panic!("sin marcador '{marcador}'");
    }

    #[test]
    fn shell_real_ejecuta_comandos() {
        let (tx, rx) = mpsc::channel();
        let mut sesion = Sesion::abrir(None, 80, 24, tx).unwrap();
        sesion.escribir(b"echo dazt-ok\r").unwrap();
        let todo = esperar_marcador(&rx, "dazt-ok");
        assert!(String::from_utf8_lossy(&todo).contains("dazt-ok"));
    }

    #[test]
    fn redimensionar_no_falla() {
        let (tx, _rx) = mpsc::channel();
        let sesion = Sesion::abrir(None, 80, 24, tx).unwrap();
        sesion.redimensionar(100, 30).unwrap();
    }
}
