//! Sesiones PTY múltiples para el panel inferior con pestañas.
//!
//! `Sesion::abrir` es pura y testeable (comunica por canal); `Estado`
//! guarda una sesión por pestaña y reenvía la salida al frontend
//! como eventos Tauri con el identificador de la pestaña.

use portable_pty::{native_pty_system, CommandBuilder, MasterPty, PtySize};
use std::collections::HashMap;
use std::io::{Read, Write};
use std::sync::{mpsc, Mutex};
use tauri::Emitter;

/// Eventos del lector hacia el dueño de la sesión.
pub enum Evento {
    Salida(Vec<u8>),
    Fin,
}

/// Carga del evento `pty-salida`: a qué pestaña pertenece y su texto.
#[derive(Clone, Debug, serde::Serialize)]
pub struct SalidaPty {
    pub id: u32,
    pub texto: String,
}

/// Carga del evento `pty-fin`: qué pestaña terminó.
#[derive(Clone, Debug, serde::Serialize)]
pub struct FinPty {
    pub id: u32,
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

/// Estado compartido de Tauri: una sesión viva por pestaña.
pub struct Estado {
    sesiones: Mutex<HashMap<u32, Sesion>>,
    siguiente: Mutex<u32>,
}

impl Estado {
    pub fn nuevo() -> Self {
        Self {
            sesiones: Mutex::new(HashMap::new()),
            siguiente: Mutex::new(1),
        }
    }

    fn reservar_id(&self) -> Result<u32, String> {
        let mut guardia = self.siguiente.lock().map_err(|e| e.to_string())?;
        let id = *guardia;
        *guardia = guardia.checked_add(1).unwrap_or(1);
        Ok(id)
    }

    /// Arranca un shell en `cwd` y devuelve su identificador de pestaña.
    pub fn iniciar(&self, app: tauri::AppHandle, cwd: Option<String>) -> Result<u32, String> {
        let id = self.reservar_id()?;
        let (tx, rx) = mpsc::channel();
        let sesion = Sesion::abrir(cwd.as_deref(), 80, 24, tx)?;
        self.sesiones
            .lock()
            .map_err(|e| e.to_string())?
            .insert(id, sesion);
        std::thread::spawn(move || {
            for evento in rx {
                match evento {
                    Evento::Salida(bytes) => {
                        let texto = String::from_utf8_lossy(&bytes).into_owned();
                        let _ = app.emit("pty-salida", SalidaPty { id, texto });
                    }
                    Evento::Fin => {
                        let _ = app.emit("pty-fin", FinPty { id });
                        break;
                    }
                }
            }
        });
        Ok(id)
    }

    pub fn escribir(&self, id: u32, datos: &[u8]) -> Result<(), String> {
        match self
            .sesiones
            .lock()
            .map_err(|e| e.to_string())?
            .get_mut(&id)
        {
            Some(s) => s.escribir(datos),
            None => Err("shell no disponible: pulsa reiniciar".to_string()),
        }
    }

    pub fn redimensionar(&self, id: u32, columnas: u16, filas: u16) -> Result<(), String> {
        match self.sesiones.lock().map_err(|e| e.to_string())?.get(&id) {
            Some(s) => s.redimensionar(columnas, filas),
            None => Err("shell no disponible: pulsa reiniciar".to_string()),
        }
    }

    /// Reinicia la pestaña `id` con un shell nuevo en `cwd`.
    pub fn reiniciar(
        &self,
        app: tauri::AppHandle,
        id: u32,
        cwd: Option<String>,
    ) -> Result<(), String> {
        let (tx, rx) = mpsc::channel();
        let sesion = Sesion::abrir(cwd.as_deref(), 80, 24, tx)?;
        self.sesiones
            .lock()
            .map_err(|e| e.to_string())?
            .insert(id, sesion);
        std::thread::spawn(move || {
            for evento in rx {
                match evento {
                    Evento::Salida(bytes) => {
                        let texto = String::from_utf8_lossy(&bytes).into_owned();
                        let _ = app.emit("pty-salida", SalidaPty { id, texto });
                    }
                    Evento::Fin => {
                        let _ = app.emit("pty-fin", FinPty { id });
                        break;
                    }
                }
            }
        });
        Ok(())
    }

    /// Cierra la pestaña `id`; soltar la sesión mata al shell hijo.
    pub fn cerrar(&self, id: u32) -> Result<(), String> {
        self.sesiones.lock().map_err(|e| e.to_string())?.remove(&id);
        Ok(())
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

    #[test]
    fn dos_sesiones_son_independientes() {
        let (tx1, rx1) = mpsc::channel();
        let (tx2, rx2) = mpsc::channel();
        let mut una = Sesion::abrir(None, 80, 24, tx1).unwrap();
        let mut otra = Sesion::abrir(None, 80, 24, tx2).unwrap();
        una.escribir(b"echo sesion-uno\r").unwrap();
        otra.escribir(b"echo sesion-dos\r").unwrap();
        let todo1 = esperar_marcador(&rx1, "sesion-uno");
        let todo2 = esperar_marcador(&rx2, "sesion-dos");
        assert!(String::from_utf8_lossy(&todo1).contains("sesion-uno"));
        assert!(String::from_utf8_lossy(&todo2).contains("sesion-dos"));
    }

    #[test]
    fn carga_de_salida_lleva_id() {
        let carga = SalidaPty {
            id: 3,
            texto: "hola".to_string(),
        };
        let json = serde_json::to_value(&carga).unwrap();
        assert_eq!(json["id"], 3);
        assert_eq!(json["texto"], "hola");
    }
}
