# APRS BOTsimple

Bot APRS que responde a mensajes con palabras clave, registra cada contacto y exporta a ADIF.
Solo necesita Python 3.8+ (sin librerías extra).

## Uso
1. Doble clic en `iniciar.bat` (o `python bot.py`). Se abre la GUI en http://127.0.0.1:8073
2. En **Conexión y ADIF** cargá tu indicativo (ej. `LU1ABC`) y, por separado, el SSID (ej. `10`, o vacío) y guardá. El passcode APRS-IS se calcula solo.
3. Editá las **palabras clave** (una por línea) y el **texto de respuesta**. Los cambios se aplican sin reiniciar.

Cuando llega un mensaje dirigido a tu indicativo que contiene una palabra clave (palabra completa, sin importar mayúsculas):
- se envía el ack (si el mensaje tenía número),
- se responde `TEXTO + HH:MM UTC` (hasta 3 reintentos si no llega el ack),
- se agrega una fila en `contactos.md`.

Las retransmisiones del mismo mensaje no generan respuestas ni registros duplicados.

## Modos de conexión
- **APRS-IS** (por defecto): por internet, `rotate.aprs2.net:14580`.
- **KISS TCP**: por RF a través de Direwolf u otro TNC KISS (`127.0.0.1:8001`, path `WIDE1-1`).

## Archivos
- `config.json`: configuración (la edita la GUI).
- `contactos.md`: registro de contactos (tabla Markdown).
- ADIF: botón **Exportar ADIF** en la GUI (filtro opcional por fechas). Se exporta el indicativo sin SSID, banda/frecuencia/modo según la configuración (por defecto 2m / 144.390 / PKT).
