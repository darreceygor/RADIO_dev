# Descargador de QSL desde Gmail

Descarga las imágenes adjuntas (tarjetas QSL / eQSL) de tu Gmail, les hace OCR
y las guarda como `FECHA_HORA_DISTINTIVA_BANDA_MODO.jpg`
(ej. `20251112_1534_LU1ABC_20M_FT8.jpg`).

## Instalación (una sola vez)

```
pip install -r requirements.txt
```

EasyOCR instala PyTorch (unos cientos de MB) y la primera vez que procesa
descarga sus modelos (~100 MB). Después funciona sin internet para el OCR.

## Preparar Gmail

1. Activá la **verificación en 2 pasos** en tu cuenta de Google.
2. Entrá a <https://myaccount.google.com/apppasswords>, creá una contraseña de
   aplicación (nombre: "QSL") y copiá los 16 caracteres.
3. En Gmail → Configuración → *Reenvío y correo POP/IMAP* → verificá que
   **IMAP esté habilitado**.

Las credenciales van en el archivo `.env` (junto al script), no en la ventana:

```
GMAIL_USER=tu_cuenta@gmail.com
GMAIL_APP_PASSWORD=abcd efgh ijkl mnop
```

El botón **Abrir .env** de la ventana lo abre para editarlo. No compartas ese
archivo.

## Uso

```
python adjuntos_qsl.py
```

1. **Conectar** (usa las credenciales del `.env` y carga tus etiquetas de Gmail).
2. Elegí la etiqueta y, si querés, filtrá por remitente (ej. `eqsl.cc`),
   asunto y rango de fechas.
3. Elegí la carpeta destino. Las tarjetas a las que el OCR no les pudo sacar
   algún dato van a la carpeta "a revisar" (por defecto `destino/_revisar`)
   con `SINFECHA`, `0000`, `SINDIST`, `SINBANDA` o `SINMODO` en el nombre.
4. Cargá **tu indicativo** para que no lo confunda con el del corresponsal.
5. **Buscar correos** muestra cuántos hay; **Descargar y procesar** hace todo.

Los correos no se modifican (ni siquiera se marcan como leídos). Si volvés a
correrlo, las imágenes ya guardadas se detectan y se omiten. Cada ejecución
agrega filas a `registro.csv` (separado por `;`, abre directo en Excel) con los
datos detectados y el texto OCR.

Notas: USB/LSB se guardan como `SSB`. El indicativo con `/` (ej. `LU1ABC/P`)
se guarda como `LU1ABC-P`.

## Probar el OCR con una imagen local

```
python adjuntos_qsl.py --probar tarjeta.jpg --mi LU1XYZ
```
Muestra el texto leído y los datos detectados, útil para ajustar.
