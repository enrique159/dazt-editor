# Extensiones locales WebAssembly · API 1

La primera versión permite instalar un manifiesto JSON y un módulo `.wasm`
locales desde **Ver → Extensiones locales**. La extensión queda deshabilitada;
el panel muestra su nombre, versión y permisos antes de habilitarla. No hay
catálogo, actualización automática ni compatibilidad con extensiones de otros
editores. Las extensiones y su estado se guardan en los datos de la aplicación.

Ejemplo de manifiesto:

```json
{
  "api": 1,
  "id": "mi-extension",
  "nombre": "Mi extensión",
  "version": "1.0.0",
  "permisos": ["editor.write"],
  "comandos": [
    { "id": "transformar", "nombre": "Transformar texto", "exportacion": "transformar" }
  ]
}
```

Los identificadores usan letras minúsculas ASCII, números y guiones. Si no se
necesita acceso al documento, `permisos` es `[]` y cada función exportada de
comando tiene la firma `() -> i32`; el resultado numérico aparece en el panel.

Con el permiso `editor.write`, cada comando puede leer y reemplazar el texto
completo del documento activo cuando el usuario lo ejecuta. El módulo exporta
`memory`, `alloc(i32) -> i32` y cada comando `(i32, i32) -> i64`. El editor
pasa a `alloc` la longitud en bytes UTF-8 y escribe el texto en el puntero que
retorna. Luego llama al comando con puntero y longitud. El resultado empaqueta
el puntero de salida en los 32 bits altos y la longitud en los 32 bits bajos;
la salida debe ser UTF-8. El editor comprueba que el documento y su versión no
hayan cambiado antes de aplicar el resultado como una edición deshacible.

No se proporciona WASI ni funciones importadas: un módulo con importaciones se
rechaza. El módulo y el texto se limitan a 2 MiB cada uno, la memoria lineal a
16 MiB, las tablas a 1000 entradas y la ejecución a 2 millones de unidades de
combustible. También se aplican los límites estrictos de compilación de Wasmi.
Estos límites no contabilizan todas las asignaciones internas del intérprete.
Los errores se muestran en el panel; una extensión fallida no debe cerrar el
editor. Solo se admiten permisos conocidos; no hay red ni procesos disponibles.
