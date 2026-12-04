# QSL Manager

Aplicación de escritorio (Windows) para radioaficionados: diseña tarjetas QSL, las genera a partir de
un log ADIF, las exporta en PNG y lleva los álbumes de QSL **enviadas** y **recibidas**, marcando los
contactos confirmados.

## Funciones

- **Diseñador**: fondo (degradado o imagen), imágenes superpuestas, campos libres y bloque de datos
  del QSO (flotante o a ancho completo, arriba o abajo, en formato tabla).
- **Importación ADIF**: una tarjeta por QSO (estación, fecha/hora, banda, modo, comentarios).
- **Exportación**: PNG 4200×2700, de a una o todas a una carpeta; envío por mail.
- **Enviadas**: se archivan solas al exportar o enviar (copia al 50 %).
- **Recibidas**: se agregan imágenes o PDF; fecha, hora, banda y modo se leen con el OCR de Windows.
  Campo de concurso con filtro.
- **Confirmadas**: coincidencia automática entre enviadas y recibidas.

## Desarrollo

```bash
npm install
npm run tauri dev
```

Requiere Node.js, Rust y los [requisitos de Tauri 2](https://tauri.app/start/prerequisites/).

## Documentación

- [docs/BITACORA.md](docs/BITACORA.md): bitácora de desarrollo (cambios, decisiones, pendientes).
- [docs/ARQUITECTURA.md](docs/ARQUITECTURA.md): estructura, modelo de datos, almacenamiento, OCR y permisos.
