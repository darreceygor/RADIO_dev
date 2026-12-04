# RADIO_dev 📻

Prototipos de aplicaciones para radioaficionados, desarrollados por **LU9EFF** (Sierras Bayas, Olavarría, Argentina).

El repositorio reúne herramientas para APRS, QSL electrónicas, libro de guardia, meteorología y propagación. Cada carpeta es un proyecto independiente, con su propio stack y su propia documentación.

| Proyecto | Qué es | Stack |
|---|---|---|
| [APRS_BOTeQSL](#aprs_boteqsl--bot-aprs-con-eqsl-automática) | Bot APRS que responde con una eQSL generada al instante | Python · Flask · Pillow · Cloudflare Worker |
| [APRS_BOTsimple](#aprs_botsimple--bot-aprs-por-palabras-clave) | Bot APRS que responde a palabras clave y registra contactos | Python (sin dependencias) · HTML/JS |
| [APRS_WX](#aprs_wx--baliza-meteorológica-aprs) | Baliza meteorológica APRS con datos de Open-Meteo | Python · requests |
| [Bitacora](#bitacora--libro-de-guardias) | Libro de guardia (logbook) de escritorio para Windows | Tauri 2 · Rust · TypeScript · SQLite |
| [Dashboard Meteorologico](#dashboard-meteorologico--clima-satélites-y-propagación-hf) | Panel de clima, pases satelitales y propagación HF | HTML/JS · PWA · Vite · GridStack |
| [QSL_Maker](#qsl_maker--diseñador-y-álbum-de-tarjetas-qsl) | Diseñador de tarjetas QSL y álbum de enviadas/recibidas | Tauri 2 · Rust · React · TypeScript |
| [adjuntos_gmail](#adjuntos_gmail--descargador-de-qsl-desde-gmail) | Descarga QSL de Gmail, les hace OCR y las renombra | Python · Tkinter · EasyOCR |
| [interfaz UV82 a PC](#interfaz-uv82-a-pc) | Idea de interfaz entre un Baofeng UV-82 y la PC | (en etapa de idea) |

---

## APRS_BOTeQSL — Bot APRS con eQSL automática

Una estación le manda al bot (`LU9EFF-10`) un mensaje APRS con la palabra configurada. El bot:

1. Responde el **ACK**.
2. Genera una **tarjeta QSL en PNG** (800×500) con DE, TO, fecha UTC, banda, modo, frecuencia y comentario.
3. Registra el contacto en SQLite (`contactos.db`).
4. Responde con tres mensajes: agradecimiento, **link corto a la tarjeta** y `73!`.

**Características**

- Conexión a APRS-IS (`rotate.aprs2.net:14580`) con filtro de mensajes propios.
- Detección de retransmisiones (en memoria y en la base) y *cooldown* configurable entre QSL.
- Reintentos de envío con espera de ACK (3 intentos, 30 s).
- **Panel web local** (Flask, `127.0.0.1:5000`) para configuración, contactos y exportación **ADIF**, con protección CSRF.
- Publicación de las tarjetas con **Cloudflare Tunnel** (`cloudflared`), sin abrir puertos.
- **Acortador propio** en un Cloudflare Worker (`worker/`): link fijo que redirige al túnel activo.
- Suite de tests con `pytest` y control de complejidad (CRAP).

```bash
pip install -r requirements.txt -r requirements-dev.txt
python -m pytest -q tests
iniciar.bat            # o: python bot.py / python web_server.py
```

Documentación: [`docs/ESTADO_ACTUAL.md`](APRS_BOTeQSL/docs/ESTADO_ACTUAL.md) (arquitectura y operación), [`docs/README.md`](APRS_BOTeQSL/docs/README.md) (bitácora) y [`worker/LEEME.md`](APRS_BOTeQSL/worker/LEEME.md) (instalación del acortador).

---

## APRS_BOTsimple — Bot APRS por palabras clave

Versión mínima del bot: responde a mensajes que contienen palabras clave y lleva el registro de contactos. Solo necesita **Python 3.8+**, sin librerías externas.

- GUI web en `http://127.0.0.1:8073`: indicativo, SSID, palabras clave y texto de respuesta (los cambios se aplican sin reiniciar).
- El passcode APRS-IS se calcula solo.
- Responde `TEXTO + HH:MM UTC`, con ACK y hasta 3 reintentos; ignora retransmisiones.
- Registra cada contacto en `contactos.md` y exporta a **ADIF** con filtro por fechas.
- Dos modos de conexión: **APRS-IS** (internet) o **KISS TCP** (RF por Direwolf u otro TNC, `127.0.0.1:8001`).

```bash
python bot.py          # o doble clic en iniciar.bat
```

Más detalles en [`APRS_BOTsimple/README.md`](APRS_BOTsimple/README.md).

---

## APRS_WX — Baliza meteorológica APRS

Script que consulta el clima actual en **Open-Meteo** (temperatura, humedad, presión, viento, ráfagas y lluvia), lo convierte al formato meteorológico APRS y lo envía a APRS-IS como baliza de estación WX.

- Conversión de coordenadas decimales a formato APRS con validación.
- Handshake con verificación de `logresp`, drenaje del socket y cierre limpio.
- Modo `--verificar`: confirma que el paquete apareció en el feed de APRS-IS.
- Pensado para correr en un teléfono Android con **Termux** cada 30 minutos (`termux-job-scheduler`).

```bash
pip install requests
python aprs_wx_beacon.py --verificar
```

Notas de la sesión, pruebas y plan de despliegue: [`APRS_WX/NOTAS.md`](APRS_WX/NOTAS.md).

---

## Bitacora — Libro de guardias

Libro de guardia (logbook) de escritorio para Windows, en [`Bitacora/logbook-tauri`](Bitacora/logbook-tauri). Funciona **offline**; los servicios de red son complementarios.

- **Registro de QSOs** con reloj UTC, autocompletado de frecuencia y RST, detección de duplicados en tiempo real.
- **Lookup en HamQTH**: completa nombre, QTH, Grid, email, zona ITU y país al escribir la distintiva.
- **Mapa Leaflet** con ruta, distancia y azimut desde el locator (Maidenhead).
- **Estadísticas** por banda, modo, país/DXCC y últimos 30 días.
- **Gestión de QSL**: imágenes enviadas/recibidas, comparador lado a lado y álbum con filtros.
- **Concursos** con intercambio `STX`/`SRX`.
- **Exportación/importación**: ADIF 3.1.4, CSV y Cabrillo 3.0.
- **Backups** en `.zip` (snapshot SQLite + ADIF + QSL) locales, a **GitHub** o a **Google Drive** (OAuth2 + PKCE).
- Credenciales guardadas en el **Administrador de Credenciales de Windows**.
- **Panel derecho** con hora local/UTC y clima (Open-Meteo) y menú de **satélites** con próximos pases calculados con SGP4 (TLE de CelesTrak).

```bash
cd Bitacora/logbook-tauri
pnpm install
pnpm tauri dev         # desarrollo
pnpm tauri build       # instaladores .msi / .exe
```

Documentación en [`Bitacora/`](Bitacora): manual de usuario, arquitectura, referencia técnica, roadmap y bitácora de desarrollo.

> `Bitacora/Bitacora-26-main` es una copia de referencia de [Bitácora 26](https://github.com/ea4ixr/Bitacora-26) de EA4IXR (Java, GPL v3). No es parte de este desarrollo y conserva su licencia y autoría originales.

---

## Dashboard Meteorologico — Clima, satélites y propagación HF

Panel web para una pantalla fija en la estación (instalable como **PWA**, orientación horizontal).

- **Clima** actual y pronóstico (Open-Meteo).
- **Pases satelitales** con cuenta regresiva, calculados en el navegador con `satellite.js` y TLE de CelesTrak.
- **Propagación HF**: índices K y A, flujo solar 10.7 cm, rayos X (GOES), viento solar y campo magnético (NOAA SWPC), con estimación de condiciones por banda día/noche.
- Relojes local y UTC, y estado del equipo (CPU, RAM, batería, red).

Estructura:

| Carpeta | Contenido |
|---|---|
| `index.html` | Dashboard original, en un solo archivo. |
| `panel/` | **Radio Panel**: versión modular con widgets y *layout* configurable (`default-layout.json`), con service worker. |
| `editor/` | **Editor de layout** (Vite + GridStack) para acomodar los widgets del panel con arrastrar y soltar. |
| `shared/` | Datos, widgets y render compartidos entre el panel y el editor. |

```bash
cd "Dashboard Meteorologico/editor"
npm install
npm run dev            # editor de layout
```

El panel y el dashboard son estáticos: se sirven con cualquier servidor web (por ejemplo `python -m http.server`).

---

## QSL_Maker — Diseñador y álbum de tarjetas QSL

Aplicación de escritorio (Windows) para diseñar tarjetas QSL y llevar los álbumes de enviadas y recibidas.

- **Diseñador**: fondo (degradado o imagen), imágenes superpuestas, campos libres y bloque de datos del QSO.
- **Importación ADIF**: genera una tarjeta por QSO.
- **Exportación** en PNG 4200×2700 (individual o en lote) y envío por mail.
- **Enviadas**: se archivan solas al exportar o enviar.
- **Recibidas**: imágenes o PDF; fecha, hora, banda y modo se leen con el **OCR de Windows**.
- **Confirmadas**: coincidencia automática entre enviadas y recibidas.

```bash
cd QSL_Maker
npm install
npm run tauri dev
```

Requiere Node.js, Rust y los [requisitos de Tauri 2](https://tauri.app/start/prerequisites/). Documentación en [`QSL_Maker/docs`](QSL_Maker/docs).

---

## adjuntos_gmail — Descargador de QSL desde Gmail

Programa con ventana (Tkinter) que descarga las tarjetas QSL / eQSL adjuntas en Gmail por IMAP, les hace **OCR** con EasyOCR y las guarda como `FECHA_HORA_DISTINTIVA_BANDA_MODO.jpg`.

- Filtros por etiqueta, remitente (por ejemplo `eqsl.cc`), asunto y rango de fechas.
- Las tarjetas con datos incompletos van a una carpeta `_revisar`.
- No modifica los correos (ni los marca como leídos) y omite las imágenes ya descargadas.
- Genera `registro.csv` (separado por `;`, listo para Excel) con los datos detectados.
- Modo de prueba del OCR con una imagen local.

```bash
pip install -r requirements.txt
python adjuntos_qsl.py
python adjuntos_qsl.py --probar tarjeta.jpg --mi LU1XYZ
```

Las credenciales (contraseña de aplicación de Gmail) van en un archivo `.env` junto al script. Ver [`adjuntos_gmail/LEEME.md`](adjuntos_gmail/LEEME.md).

---

## interfaz UV82 a PC

Carpeta reservada para una interfaz de audio/PTT entre un handy **Baofeng UV-82** y la PC (para APRS por RF, modos digitales, etc.). Por ahora contiene solo una imagen de referencia.

---

## Requisitos generales

- **Python 3.8+** para los proyectos APRS y `adjuntos_gmail`.
- **Node.js** (y `pnpm` para Bitacora) para los proyectos web y Tauri.
- **Rust** y los requisitos de **Tauri 2** para Bitacora y QSL_Maker.
- Sistema principal: **Windows**.

## Aviso

Son prototipos en desarrollo. Para transmitir en APRS-IS o por RF hace falta una licencia de radioaficionado válida y un passcode APRS-IS propio.

73 de LU9EFF
