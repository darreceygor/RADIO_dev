# Bitácora de desarrollo — QSL Manager

Registro cronológico de cambios, decisiones y pendientes. La entrada más reciente va arriba.
Para la estructura técnica actual ver [ARQUITECTURA.md](ARQUITECTURA.md).

Formato de cada entrada: **qué se pidió → qué se hizo → decisiones → cómo se verificó → pendientes**.

---

## 2026-11-24 — Campo «Concurso» en QSL recibidas

**Pedido:** agregar el dato CONCURSO a las QSL recibidas y poder filtrar por él.

**Hecho**
- Campo *Concurso* en el panel de detalle de las recibidas (`values.contest`), con autocompletado
  (`<datalist>`) a partir de los concursos ya cargados, para mantener nombres consistentes.
- Filtro en el álbum de Recibidas: *Todos los concursos / Sin concurso / [lista]*. La lista se arma
  sola con `contestList()`; la comparación ignora mayúsculas y espacios repetidos (`normContest()`).
- El concurso se muestra en la línea de datos de cada miniatura.

**Decisiones**
- Solo en Recibidas (es lo pedido). No se agregó a `BLOCK_ROWS` para que no aparezca en la tarjeta diseñada.
- El OCR no intenta leer el concurso: los nombres son libres y no hay un patrón confiable.

**Verificación:** `tsc --noEmit` y `vite build` OK. Sin prueba manual en la app.

**Pendiente:** ¿agregar Concurso también a Enviadas?

---

## 2026-11-24 — Cambio de nombre: QSL Maker → QSL Manager

**Hecho:** nombre visible cambiado en `index.html` (`<title>`), `tauri.conf.json` (`productName` y título
de ventana) y la marca de la barra superior (`App.tsx`).

**Decisión importante — no se cambió a propósito:**
- `identifier: "com.qslmaker.app"`: define la carpeta `%APPDATA%\com.qslmaker.app` (imágenes de álbumes)
  y el almacenamiento del WebView. Cambiarlo deja la app vacía.
- Claves de persistencia `qsl-maker-store-v2` y `qsl-maker-albums-v1`: cambiarlas pierde tarjetas y álbumes.

Si en el futuro se quiere renombrar el identificador, hay que implementar una migración que copie los
datos de la carpeta vieja a la nueva en el primer arranque.

---

## 2026-11-24 — Lectura automática (OCR) de QSL recibidas

**Pedido:** que fecha, hora, banda y modo de una QSL recibida se tomen de la propia tarjeta.

**Opciones evaluadas:** IA con la API de Claude (más precisa, requiere internet + API key + costo)
vs. OCR integrado de Windows (offline, gratis, menos robusto). **Se eligió OCR de Windows.**
Momento: al agregar la tarjeta + botón «Leer de la tarjeta».

**Hecho**
- Comando Tauri `ocr_image(path)` en `src-tauri/src/ocr.rs` con `Windows.Media.Ocr`:
  - Imágenes vía `BitmapDecoder`; PDF vía `Windows.Data.Pdf` (se renderiza la 1.ª página a 2600 px).
  - Se agranda la imagen hasta 2000 px de lado mayor (respetando `OcrEngine::MaxImageDimension`).
  - Dos pasadas: normal + escala de grises invertida; se suman los renglones nuevos.
  - Idioma: el del perfil de usuario; si no hay, `es-ES` y luego `en-US`.
  - Corre en `spawn_blocking` para no bloquear el runtime.
- Dependencia `windows` 0.62 (misma versión que ya trae Tauri; solo se activan features).
- Parser `src/lib/qslParse.ts`: extrae fecha (varios formatos, incl. meses en letras y `aaaammdd`),
  hora UTC, banda (escrita o derivada de frecuencia en MHz/kHz) y modo (lista de modos conocidos,
  priorizando el rótulo «MODE/MODO»).
- `mergeParsed()` solo completa campos vacíos. Fecha y hora van juntas en `date` como en las enviadas.
- `readCardIntoAlbum()` combina el resultado con los valores vigentes **al terminar** la lectura,
  para no pisar ediciones hechas mientras el OCR corría.
- Se guarda el texto reconocido (`ocrText`) y se muestra en el panel («Texto leído de la tarjeta»).

**Problemas encontrados y resueltos (parser)**
- Un año seguido de «UTC» se tomaba como hora (`2026 UTC` → 20:26). Se descartan números de 4 cifras
  que coinciden con el año de la fecha y no tienen separador.
- La corrección de dígitos del OCR (O→0, I→1…) rompía meses en letras (`OCT` → `0CT`). Ahora los meses
  se buscan sobre el texto original.
- `10:30 AM` se tomaba como hora UTC. Se excluyen horas seguidas de AM/PM.

**Limitación conocida (OCR de Windows)**
El motor descarta palabras **cortas y aisladas**, p. ej. «2m» o «FM» solos en una columna de una tabla.
Se probó agrandar, recortar e invertir colores: no se resuelve en ese formato. Con texto en renglón
(«Banda: 2m Modo: FM») funciona bien. Fecha y hora se leen bien en ambos casos.

**Verificación**
- 8 casos de texto pasados por el parser: todos correctos.
- OCR real de Windows (prueba `cargo test --lib ocr_sample -- --ignored`, ver ARQUITECTURA) sobre
  imágenes generadas: tarjeta tipo tabla → fecha y hora OK, banda/modo vacíos; tarjeta en renglón → banda y modo OK.
- **No probado:** PDF reales y tarjetas reales del usuario.

**Pendientes**
- Opcional: botón «Leer con IA» (Claude) como respaldo para tarjetas que el OCR no lee bien.
- Probar con un lote de QSL reales y ajustar el parser.

---

## 2026-11-24 — Álbumes de QSL enviadas y recibidas

**Pedido:** manejar dentro de la app un álbum de QSL enviadas y otro de recibidas.

**Decisiones tomadas con el usuario**
- Enviadas: se archivan **automáticamente** al *Descargar PNG*, *Exportar todas* o *Enviar por mail*.
- La copia guardada en Enviadas es al **50 % de ancho y alto** (2100×1350) para ocupar menos espacio;
  el PNG que descarga el usuario sigue a resolución completa (4200×2700).
- Recibidas: se **copian** a la carpeta de datos de la app (no se rompen si se mueve el original).
- Datos por QSL: los del bloque (Estación, Fecha, Banda, Modo, Comentarios) + fecha de alta.
- **Confirmados:** insignia cuando hay enviada y recibida con mismo indicativo (sin sufijos `/P`, `/M`,
  `/QRP`…), misma banda y fecha a ±1 día (si algún dato falta, no se compara).

**Hecho**
- Pestañas *Diseñador / Enviadas (n) / Recibidas (n)*.
- Store separado `useAlbums` (persistido en `qsl-maker-albums-v1`) para no tocar plantilla/tarjetas.
- Archivos en `%APPDATA%\com.qslmaker.app\albums\{sent,received}\`.
- Re-exportar una tarjeta reemplaza su entrada en Enviadas y borra el archivo anterior (sin duplicados).
- Grilla con búsqueda por indicativo, filtro por banda, *Todas/Confirmadas/Pendientes* y orden por fecha.
- Panel de detalle: imagen grande, datos editables, abrir archivo, mostrar en carpeta, eliminar
  (borra también el archivo) e «Ir a la tarjeta» para las enviadas.
- `downscaleDataUrl()` reduce el PNG con canvas sin volver a renderizar la tarjeta.
- Permisos Tauri agregados (ver ARQUITECTURA).

**Desvío respecto del plan:** al enviar por mail no se agregó el botón «mostrar en carpeta» porque
esa carpeta solo tiene la copia al 50 %, y no conviene adjuntar esa. Se mantiene el aviso de adjuntar
el PNG exportado.

**Problema resuelto:** `copyFile` valida también la ruta de **origen** contra el scope del permiso;
como las recibidas vienen de cualquier carpeta, `fs:allow-copy-file` quedó con scope `**`
(la app ya tenía escritura en `**`).

**Verificación:** `tsc`, `vite build` y `cargo check` OK (este último valida los permisos). Sin prueba manual.

**Notas**
- Las tarjetas exportadas antes de este cambio no figuran en Enviadas.
- Para respaldo hay que copiar `%APPDATA%\com.qslmaker.app\` completo (la lista de entradas vive en
  el almacenamiento del WebView, las imágenes en `albums\`).

---

## 2026-11-24 — Bloque de datos: comentarios, banda y formato tabla

**Pedido:** en el bloque, «Comentarios» mostraba el nombre del destinatario; cambiar Frecuencia por
Banda; y mostrar los datos tipo tabla (título arriba, dato abajo).

**Hecho**
- Importación ADIF: `comments` ahora toma `COMMENT`, luego `QSLMSG`, luego `NOTES` (antes concatenaba `NAME`).
- Nuevo valor `band`: `BAND` del ADIF o derivado de `FREQ` con `freqToBand()` (`src/lib/adif.ts`).
- `BLOCK_ROWS` = Estación, Fecha, Banda, Modo, Comentarios. Se quitó *Señal (RST)* del bloque porque
  no estaba en el ejemplo del usuario (el dato `rst` se sigue importando).
- Migración al cargar: tarjetas guardadas sin `band` la obtienen de `freq`.
- Modo ancho completo: grilla con una columna por dato, títulos en mayúsculas más chicos, separadores
  verticales; Comentarios ocupa el espacio restante y puede ocupar varios renglones.
- Texto del mail y lista lateral usan Banda en lugar de Frecuencia.

**Notas:** las tarjetas ya importadas conservan el comentario viejo (con el nombre) hasta reimportar el ADIF.

---

## 2026-11-24 — Bloque de datos a ancho completo (arriba/abajo)

**Pedido:** que el bloque de datos únicos pueda ocupar todo el ancho de la tarjeta, ubicado arriba o
abajo, con la información una al lado de la otra.

**Hecho:** el modelo (`fullWidth`, `vpos`) y el render ya existían; se agregó en el editor el checkbox
*Ancho completo* y el selector *Ubicación (Arriba/Abajo)* (y se deshabilita *Ancho %* en ese modo),
más los estilos `.card-block.full`. En ese modo el bloque no se arrastra. Plantillas previas cargan con
la opción desactivada.

---

## 2026-11-23 — Base del proyecto (reconstruido a partir del código)

> Esta entrada se armó leyendo el código existente; no hay registro detallado de esa sesión.

- Proyecto Tauri 2 + React 19 + TypeScript + Vite, estado con Zustand persistido.
- Diseñador de tarjeta (1400×900): fondos degradados predefinidos o imagen propia, imágenes
  superpuestas arrastrables, campos de texto libre (fuente, tamaño, color, alineación, prefijo),
  bloque de datos del QSO e indicativo propio.
- Lista de tarjetas con alta/baja; importación de QSOs desde ADIF (una tarjeta por QSO).
- Exportación PNG a 3× (4200×2700) con `html-to-image`, individual o todas a una carpeta.
- «Enviar por mail»: abre el cliente de correo con un texto armado (`mailto:`); el PNG se adjunta a mano.
