# Diseño propuesto: extensiones aisladas (DAZT-3)

Estado: **aprobado por el dueño del proyecto** (4 de diciembre de 2026). No garantiza compatibilidad con extensiones
existentes de VS Code, Zed o IntelliJ y no habilita ejecución nativa arbitraria.

## Alcance inicial

Paquetes locales instalados explícitamente por el usuario: manifiesto versionado,
metadatos, módulo WebAssembly y contribuciones declarativas de comandos y
temas. La instalación, habilitación, deshabilitación y eliminación deben estar
visibles en la interfaz. Antes de habilitar un paquete se muestran su origen,
versión y permisos; la revocación impide invocaciones posteriores.

La API propia se versiona y se valida al cargar. El módulo solo recibe las
funciones del host que el usuario autorizó; no se le expone directamente Tauri,
WASI, archivos, red ni procesos. Los comandos pueden leer o modificar el
documento activo únicamente mediante capacidades explícitas y operaciones del
editor que preserven deshacer y protejan versiones. Ninguna capacidad se
concede por defecto. La carga de paquetes, rutas y tamaño de archivos se valida
y no debe permitir escribir fuera del directorio de extensiones.

## Ejecución y fallos

Evaluar un intérprete WebAssembly ligero que soporte límites verificables de
memoria y combustible/instrucciones en las tres plataformas. Cada invocación
se ejecuta fuera del hilo de interfaz, con límite de recursos, aislamiento entre
módulos y resultado de error visible. Una extensión que agote su presupuesto o
falle se detiene sin cerrar el editor; se puede deshabilitar y eliminar. Los
resultados tardíos no pueden modificar una versión distinta del documento.
No hay acceso de red o sistema de archivos implícito para evitar que un módulo
eluda sus permisos.

## Aceptación

Pruebas con módulos malformados, bucles infinitos, memoria excesiva, intentos de
acceso no autorizado, permisos revocados y actualizaciones de API incompatibles.
Validar instalación y eliminación de paquetes con nombres y rutas hostiles, y
confirmar que una extensión fallida no afecte otras ni los documentos. Medir
tamaño y arranque del runtime elegido, documentar su licencia y las alternativas
antes de agregarlo. Verificar en macOS, Linux y Windows.
