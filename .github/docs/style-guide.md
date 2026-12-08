# Guía de estilo visual — dazt-editor

Estética de terminal en una interfaz gráfica: compacta y
monoespaciada. La jerarquía se expresa con contraste, espaciado e iconos
funcionales; no se usan gradientes, sombras ni decoración innecesaria.

## Paleta

Hay cuatro temas integrados: Bosque y Medianoche (oscuros), Papel y Nieve
(claros). El menú nativo Ver → Tema también permite seguir el tema del sistema. La elección
se guarda localmente. Las variables CSS son la fuente de color para la interfaz,
Monaco y la terminal, incluidos los colores ANSI; mantener legibles los estados,
el texto y el resaltado en todas las paletas. La tabla describe Bosque, el tema
predeterminado.

| Rol | Color | Hex |
|---|---|---|
| Fondo editor y terminal | negro verdoso | `#101512` |
| Fondo paneles | gris verdoso oscuro | `#151b18` |
| Superficie elevada | gris verdoso | `#1c2420` |
| Texto principal | gris claro | `#d9e4dc` |
| Texto secundario | gris medio | `#93a398` |
| Acento activo | verde terminal | `#7ee8a0` |
| Información e iconos | cian suave | `#83cfc9` |
| Cambio pendiente | amarillo | `#eacb78` |
| Error | rojo | `#ff9292` |
| Borde | gris verdoso | `#2c3931` |

## Tipografía e iconos

- Interfaz monoespaciada; editor a 13 px, controles y estado a 11–12 px.
- La terminal usa Hack Nerd Font Mono si está instalada, con fuentes de
  respaldo monoespaciadas.
- Los iconos de interfaz son SVG de trazo, integrados y sin dependencias.
  Los de archivo y carpeta usan temas a color seleccionables (Material,
  VS Code, Dazt) servidos desde `public/iconos/`; el tema Dazt reutiliza
  los símbolos de trazo. Los botones de solo icono tienen nombre accesible
  y descripción al pasar el cursor.

## Organización y estados

- Menú nativo para archivos, temas y terminal; barra superior con marca
  y botón de ajustes, explorador lateral y pestañas sobre el editor.
- El explorador vacío ofrece abrir una carpeta; la terminal aparece en el panel inferior.
- La pestaña activa tiene superficie propia y un acento verde. Los cambios sin
  guardar se señalan en amarillo y con `●`.
- La barra inferior muestra mensajes, errores y lenguaje. Los botones activos,
  hover y foco de teclado tienen estados visibles.
- Bordes discretos de 1 px y esquinas suavemente redondeadas en controles y
  pestañas. Mantener la densidad y evitar el cromo innecesario.
