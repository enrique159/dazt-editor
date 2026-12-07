//! Ejecución WebAssembly aislada; no registra WASI ni funciones del host.
use wasmi::{
    Config, EnforcedLimits, Engine, Linker, Module, Store, StoreLimits, StoreLimitsBuilder,
};

const MAX_MODULO: usize = 2 * 1024 * 1024;
const MAX_TEXTO: usize = 2 * 1024 * 1024;
const MAX_MEMORIA: usize = 16 * 1024 * 1024;
const COMBUSTIBLE: u64 = 2_000_000;

fn preparar(bytes: &[u8]) -> Result<(Engine, Module), String> {
    if bytes.len() > MAX_MODULO {
        return Err("el módulo supera 2 MiB".into());
    }
    let mut config = Config::default();
    config
        .consume_fuel(true)
        .enforced_limits(EnforcedLimits::strict());
    let engine = Engine::new(&config);
    let modulo =
        Module::new(&engine, bytes).map_err(|e| format!("módulo WebAssembly inválido: {e}"))?;
    if modulo.imports().next().is_some() {
        return Err("la extensión solicita importaciones no autorizadas".into());
    }
    Ok((engine, modulo))
}

/// Verifica el módulo sin ejecutar su función de inicio ni sus comandos.
pub fn validar(bytes: &[u8]) -> Result<(), String> {
    preparar(bytes).map(|_| ())
}

/// Ejecuta un comando numérico o una transformación de texto según el permiso.
pub fn ejecutar(bytes: &[u8], exportacion: &str, texto: Option<&str>) -> Result<String, String> {
    if texto.is_some_and(|t| t.len() > MAX_TEXTO) {
        return Err("el documento supera 2 MiB".into());
    }
    let (engine, modulo) = preparar(bytes)?;
    let limites = StoreLimitsBuilder::new()
        .memory_size(MAX_MEMORIA)
        .memories(1)
        .tables(1)
        .table_elements(1000)
        .instances(1)
        .trap_on_grow_failure(true)
        .build();
    let mut store: Store<StoreLimits> = Store::new(&engine, limites);
    store.limiter(|limites| limites);
    store.set_fuel(COMBUSTIBLE).map_err(|e| e.to_string())?;
    let linker = Linker::<StoreLimits>::new(&engine);
    let instancia = linker
        .instantiate(&mut store, &modulo)
        .and_then(|pre| pre.start(&mut store))
        .map_err(|e| format!("no se pudo iniciar la extensión: {e}"))?;
    if let Some(texto) = texto {
        let memoria = instancia
            .get_memory(&store, "memory")
            .ok_or("falta la memoria exportada")?;
        let reservar = instancia
            .get_typed_func::<i32, i32>(&store, "alloc")
            .map_err(|e| format!("falta alloc(i32): {e}"))?;
        let transformar = instancia
            .get_typed_func::<(i32, i32), i64>(&store, exportacion)
            .map_err(|e| format!("comando incompatible: {e}"))?;
        let longitud = i32::try_from(texto.len()).map_err(|_| "documento demasiado grande")?;
        let inicio = reservar
            .call(&mut store, longitud)
            .map_err(|e| format!("falló alloc: {e}"))?;
        let inicio_usize = usize::try_from(inicio).map_err(|_| "puntero de entrada inválido")?;
        memoria
            .write(&mut store, inicio_usize, texto.as_bytes())
            .map_err(|e| format!("memoria de entrada inválida: {e}"))?;
        let salida = transformar
            .call(&mut store, (inicio, longitud))
            .map_err(|e| format!("falló el comando: {e}"))? as u64;
        let posicion = (salida >> 32) as usize;
        let longitud = (salida & 0xffff_ffff) as usize;
        if longitud > MAX_TEXTO {
            return Err("el resultado supera 2 MiB".into());
        }
        let mut resultado = vec![0; longitud];
        memoria
            .read(&store, posicion, &mut resultado)
            .map_err(|e| format!("memoria de salida inválida: {e}"))?;
        String::from_utf8(resultado).map_err(|e| format!("resultado no es UTF-8: {e}"))
    } else {
        let comando = instancia
            .get_typed_func::<(), i32>(&store, exportacion)
            .map_err(|e| format!("comando incompatible: {e}"))?;
        comando
            .call(&mut store, ())
            .map(|v| v.to_string())
            .map_err(|e| format!("falló el comando: {e}"))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    const MODULO: &[u8] = &[
        0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 127, 3, 2, 1, 0, 7, 7, 1, 3, 114, 117, 110,
        0, 0, 10, 6, 1, 4, 0, 65, 42, 11,
    ];
    const BUCLE: &[u8] = &[
        0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 127, 3, 2, 1, 0, 7, 7, 1, 3, 114, 117, 110,
        0, 0, 10, 11, 1, 9, 0, 3, 64, 12, 0, 11, 65, 0, 11,
    ];
    #[test]
    fn ejecuta_exportacion_sin_acceso_al_host() {
        assert_eq!(ejecutar(MODULO, "run", None).unwrap(), "42");
        assert!(ejecutar(MODULO, "ausente", None).is_err());
        assert!(validar(b"no es wasm").is_err());
    }
    #[test]
    fn detiene_bucle_por_combustible() {
        assert!(ejecutar(BUCLE, "run", None).is_err());
    }
    #[test]
    fn transforma_unicode_y_rechaza_importaciones() {
        let eco = &[
            0, 97, 115, 109, 1, 0, 0, 0, 1, 12, 2, 96, 1, 127, 1, 127, 96, 2, 127, 127, 1, 126, 3,
            3, 2, 0, 1, 5, 3, 1, 0, 1, 7, 24, 3, 6, 109, 101, 109, 111, 114, 121, 2, 0, 5, 97, 108,
            108, 111, 99, 0, 0, 3, 114, 117, 110, 0, 1, 10, 12, 2, 4, 0, 65, 0, 11, 5, 0, 32, 1,
            173, 11,
        ];
        assert_eq!(ejecutar(eco, "run", Some("árbol 🌳")).unwrap(), "árbol 🌳");
        let mut memoria_excesiva = eco.to_vec();
        let inicio = memoria_excesiva
            .windows(5)
            .position(|v| v == [5, 3, 1, 0, 1])
            .unwrap();
        memoria_excesiva.splice(inicio..inicio + 5, [5, 4, 1, 0, 0xac, 0x02]);
        assert!(ejecutar(&memoria_excesiva, "run", Some("hola")).is_err());
        let importacion = &[
            0, 97, 115, 109, 1, 0, 0, 0, 1, 4, 1, 96, 0, 0, 2, 12, 1, 3, 101, 110, 118, 4, 101,
            118, 105, 108, 0, 0,
        ];
        assert!(validar(importacion).unwrap_err().contains("importaciones"));
        assert!(ejecutar(eco, "run", Some(&"x".repeat(MAX_TEXTO + 1))).is_err());
    }
}
