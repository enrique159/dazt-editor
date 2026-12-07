# Diseño propuesto: cliente de lenguaje (DAZT-4)

Estado: **aprobado por el dueño del proyecto** (4 de diciembre de 2026). Este diseño define un primer corte y no
activa ni instala servidores de lenguaje por sí solo.

## Alcance

- Un servidor por lenguaje y carpeta abierta, con configuración explícita de
  ejecutable y argumentos; configuraciones iniciales para TypeScript/JavaScript,
  Python y Rust cuando el usuario dispone del servidor correspondiente.
- Sincronización de documentos abiertos, diagnósticos, autocompletado, ayuda,
  definición, referencias, renombrado y formato cuando el servidor anuncie la
  capacidad. El contenido sin guardar procede de los modelos Monaco.
- La instalación de herramientas será una etapa separada, opcional y con
  catálogo y sumas de verificación; no descargar ni ejecutar instaladores como
  parte de la primera integración.

## Arquitectura

Rust administra los procesos y la comunicación JSON-RPC por stdio, con
encuadre por longitud, lectura asíncrona, límites de mensaje y correlación de
solicitudes. Cada instancia está asociada a una carpeta y a su lenguaje;
al cambiar de carpeta se cierran las sesiones anteriores. Se usa la ruta URI
correcta para archivos locales en los tres sistemas. El frontend conecta las
capacidades disponibles con proveedores de Monaco y conserva la versión de
cada documento para rechazar respuestas y diagnósticos obsoletos.

Los procesos se inician solo tras una acción de habilitación del usuario. Un
proyecto no puede configurar ni arrancar ejecutables silenciosamente. La
configuración propia del usuario y cualquier configuración del proyecto se
muestran antes de ejecutarse; se puede desactivar o reiniciar cada servidor.
Los errores y terminaciones aparecen en la interfaz sin bloquear edición.
Cancelación, cierre y tiempos de espera deben liberar las solicitudes y el
proceso. Los cambios de varios archivos se previsualizan y comprueban contra
versiones antes de aplicarse; no se sobrescriben modelos modificados a ciegas.

## Pruebas y aceptación

Un servidor falso debe cubrir encuadre parcial, errores JSON-RPC, cancelación,
respuestas fuera de orden, reinicio y salida inesperada. Probar diagnósticos y
navegación con texto sin guardar, URIs con espacios/Unicode, cambios de
carpeta y seguridad de modificaciones múltiples. Probar los servidores reales
compatibles en macOS, Linux y Windows. Las nuevas dependencias se elegirán en
implementación y se documentarán con sus licencias, peso y alternativas.
