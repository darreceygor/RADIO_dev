# Arquitectura — QSL Manager

Referencia técnica del estado actual. Los cambios en el tiempo están en [BITACORA.md](BITACORA.md).

## Stack

| Capa | Tecnología |
|---|---|
| Escritorio | Tauri 2 (Rust) — plugins `fs`, `dialog`, `opener` |
| Interfaz | React 19 + TypeScript + Vite |
| Estado | Zustand con `persist` (almacenamiento del WebView) |
| Render a imagen | `html-to-image` |
| OCR | `Windows.Media.Ocr` vía crate `windows` 0.62 (solo Windows) |

## Estructura

```
src/
  App.tsx                 Pestañas, exportación, archivado en Enviadas, mail
  store.ts                useQsl: plantilla, tarjetas, indicativo (clave qsl-maker-store-v2)
  albumStore.ts           useAlbums: entradas de álbumes (clave qsl-maker-albums-v1)
  lib/
    types.ts              QslTemplate, QslCard, QslBlock, AlbumEntry…
    template.ts           Valores por defecto, BLOCK_ROWS, fondos, uid()
    adif.ts               Parser ADIF, qsoToValues(), freqToBand()
    export.ts             renderCardPng(), guardado, downscaleDataUrl(), mailto
    album.ts              Carpetas de álbum, archivado, importación, OCR, concursos, confirmaciones
    qslParse.ts           Extracción de fecha/hora/banda/modo desde texto OCR
  components/
    CardView.tsx          Render de la tarjeta (interactivo y para exportar)
    QslCanvas.tsx         Escalado de la tarjeta al área de trabajo
    EditorPanel.tsx       Panel derecho del diseñador
    CardList.tsx          Lista lateral de tarjetas
    AdifImport.tsx        Botón de importación ADIF
    BackgroundPicker.tsx  Selector de fondo
    AlbumView.tsx         Grilla + filtros de un álbum (sent | received)
    AlbumDetail.tsx       Panel de detalle de una QSL del álbum
src-tauri/
  src/lib.rs              Registro de plugins y comandos
  src/ocr.rs              Comando ocr_image + prueba manual
  capabilities/default.json  Permisos
```

## Modelo de datos

- **Tarjeta** (`QslCard`): `id` + `values` (`to`, `date`, `freq`, `band`, `mode`, `rst`, `qth`, `comments`).
- **Plantilla** (`QslTemplate`): fondo, campos libres, bloque de datos (`QslBlock`), imágenes superpuestas.
  Posiciones en % del tamaño de la tarjeta (1400×900).
- **Bloque de datos**: muestra `BLOCK_ROWS` = Estación, Fecha, Banda, Modo, Comentarios.
  Modos: flotante (arrastrable, lista «Título: dato») o ancho completo arriba/abajo (tabla).
- **Entrada de álbum** (`AlbumEntry`):
  `id, kind ("sent"|"received"), file, fileType ("image"|"pdf"), values, addedAt`,
  más `cardId`/`via` (enviadas) y `ocrText` (recibidas). `values.contest` solo en recibidas.

## Almacenamiento

| Qué | Dónde |
|---|---|
| Plantilla, tarjetas, indicativo | WebView storage, clave `qsl-maker-store-v2` |
| Lista de entradas de álbumes | WebView storage, clave `qsl-maker-albums-v1` |
| Imágenes de Enviadas (PNG al 50 %) | `%APPDATA%\com.qslmaker.app\albums\sent\` |
| Copias de Recibidas | `%APPDATA%\com.qslmaker.app\albums\received\` |

> No cambiar `identifier` en `tauri.conf.json` ni las claves de persistencia sin migración: se pierden los datos.

Las migraciones de datos guardados se hacen en el `merge` de `persist` (`store.ts`), p. ej. completar
`band` desde `freq` en tarjetas viejas.

## Flujos principales

**Exportar / enviar → archivar en Enviadas**
1. La tarjeta se renderiza fuera de pantalla (`.export-stage`) y `renderCardPng()` la pasa a PNG 4200×2700.
2. Se guarda donde elige el usuario (o en la carpeta elegida al exportar todas).
3. `archiveSentPng()` la reduce con `downscaleDataUrl(…, 0.5)` y la escribe en `albums\sent`.
4. `upsertSent()` reemplaza la entrada previa de la misma tarjeta y se borra su archivo anterior.

Un error al archivar no cancela la exportación.

**Agregar recibidas → OCR**
1. Diálogo de archivos (png, jpg, jpeg, webp, gif, bmp, pdf) → `importReceived()` copia a `albums\received`
   e intenta adivinar el indicativo por el nombre del archivo.
2. Por cada entrada, `readCardIntoAlbum()` invoca `ocr_image`, pasa el texto por `parseQslText()` y
   lo combina con `mergeParsed()` (solo campos vacíos, con los valores vigentes al terminar).

**Confirmaciones** (`buildConfirmations()`): enviada y recibida coinciden si el indicativo normalizado
es igual, la banda es igual (si ambas la tienen) y la fecha difiere ≤ 1 día (si ambas la tienen).

## OCR (`src-tauri/src/ocr.rs`)

- Imagen → `BitmapDecoder`; PDF → `PdfDocument`, 1.ª página a 2600 px.
- Escalado a 2000 px de lado mayor (tope `OcrEngine::MaxImageDimension`).
- Dos pasadas (normal + gris invertido) y unión de renglones sin repetir.
- Limitación: el motor descarta palabras cortas aisladas (p. ej. «2m» solo en una columna).

Prueba manual con una imagen:

```bash
cd src-tauri
QSL_OCR_SAMPLE='C:\ruta\a\tarjeta.jpg' cargo test --lib ocr_sample -- --ignored --nocapture
```

## Permisos (`src-tauri/capabilities/default.json`)

| Permiso | Scope | Para qué |
|---|---|---|
| `fs:allow-write-file`, `fs:allow-write-text-file`, `fs:allow-read-file` | `**` | Exportar PNG, leer imágenes |
| `fs:allow-copy-file` | `**` | Copiar recibidas (el origen también se valida) |
| `fs:allow-mkdir`, `fs:allow-remove`, `fs:allow-exists` | `$APPDATA/**` | Carpetas y archivos de álbumes |
| `opener:allow-open-path` | `$APPDATA/**` | «Abrir archivo» |
| `opener:allow-reveal-item-in-dir` | — | «Mostrar en carpeta» |

El comando propio `ocr_image` no necesita permiso explícito.

## Desarrollo

```bash
npm install
npm run tauri dev        # app en modo desarrollo
npx tsc --noEmit         # chequeo de tipos
npx vite build           # build del frontend
cd src-tauri && cargo check   # compila Rust y valida permisos
npm run tauri build      # instalador
```
