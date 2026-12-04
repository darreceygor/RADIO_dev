//! Reconocimiento de texto (OCR) offline con el motor que trae Windows 10/11
//! (Windows.Media.Ocr). Acepta imágenes y PDF (se lee la primera página).

#[cfg(windows)]
mod imp {
    use windows::core::{Interface, HSTRING};
    use windows::Data::Pdf::{PdfDocument, PdfPageRenderOptions};
    use windows::Globalization::Language;
    use windows::Graphics::Imaging::{
        BitmapAlphaMode, BitmapDecoder, BitmapInterpolationMode, BitmapPixelFormat,
        BitmapTransform, ColorManagementMode, ExifOrientationMode, SoftwareBitmap,
    };
    use windows::Media::Ocr::OcrEngine;
    use windows::Storage::Streams::{
        Buffer, DataReader, DataWriter, IRandomAccessStream, InMemoryRandomAccessStream,
    };
    use windows::Storage::{FileAccessMode, StorageFile};

    /// Lado mayor deseado: las imágenes chicas se agrandan para que el texto sea legible.
    const MIN_LONG_SIDE: u32 = 2000;
    /// Ancho al que se renderiza la página de un PDF.
    const PDF_RENDER_WIDTH: u32 = 2600;

    fn err(e: windows::core::Error) -> String {
        format!("{} (0x{:08X})", e.message(), e.code().0)
    }

    fn open_stream(path: &str) -> windows::core::Result<IRandomAccessStream> {
        let file = StorageFile::GetFileFromPathAsync(&HSTRING::from(path))?.join()?;
        if path.to_ascii_lowercase().ends_with(".pdf") {
            let doc = PdfDocument::LoadFromFileAsync(&file)?.join()?;
            let page = doc.GetPage(0)?;
            let opts = PdfPageRenderOptions::new()?;
            opts.SetDestinationWidth(PDF_RENDER_WIDTH)?;
            let mem = InMemoryRandomAccessStream::new()?;
            let stream: IRandomAccessStream = mem.cast()?;
            page.RenderWithOptionsToStreamAsync(&stream, &opts)?.join()?;
            stream.Seek(0)?;
            Ok(stream)
        } else {
            file.OpenAsync(FileAccessMode::Read)?.join()
        }
    }

    /// `min_long`: lado mayor mínimo (0 = tamaño original; solo se achica si supera `max_dim`).
    fn load_bitmap(path: &str, max_dim: u32, min_long: u32) -> windows::core::Result<SoftwareBitmap> {
        let stream = open_stream(path)?;
        let decoder = BitmapDecoder::CreateAsync(&stream)?.join()?;
        let (w, h) = (decoder.OrientedPixelWidth()?, decoder.OrientedPixelHeight()?);
        let long = w.max(h).max(1);
        let target = long.max(min_long).min(max_dim);
        let scale = target as f64 / long as f64;

        let transform = BitmapTransform::new()?;
        transform.SetInterpolationMode(BitmapInterpolationMode::Fant)?;
        if (scale - 1.0).abs() > 0.01 {
            transform.SetScaledWidth(((decoder.PixelWidth()? as f64) * scale).round() as u32)?;
            transform.SetScaledHeight(((decoder.PixelHeight()? as f64) * scale).round() as u32)?;
        }
        decoder
            .GetSoftwareBitmapTransformedAsync(
                BitmapPixelFormat::Bgra8,
                BitmapAlphaMode::Premultiplied,
                &transform,
                ExifOrientationMode::RespectExifOrientation,
                ColorManagementMode::DoNotColorManage,
            )?
            .join()
    }

    fn engine() -> Result<OcrEngine, String> {
        if let Ok(e) = OcrEngine::TryCreateFromUserProfileLanguages() {
            return Ok(e);
        }
        for tag in ["es-ES", "en-US"] {
            let lang = Language::CreateLanguage(&HSTRING::from(tag)).map_err(err)?;
            if let Ok(e) = OcrEngine::TryCreateFromLanguage(&lang) {
                return Ok(e);
            }
        }
        Err("Windows no tiene instalado ningún idioma con reconocimiento de texto (OCR).".into())
    }

    /// Copia del bitmap en escala de grises invertida: el texto claro sobre fondo
    /// oscuro (muy común en QSL) pasa a ser oscuro sobre claro, que el motor lee mejor.
    fn inverted_gray(bmp: &SoftwareBitmap) -> windows::core::Result<SoftwareBitmap> {
        let (w, h) = (bmp.PixelWidth()?, bmp.PixelHeight()?);
        let len = (w as u32) * (h as u32) * 4;
        let buf = Buffer::Create(len)?;
        bmp.CopyToBuffer(&buf)?;
        let mut px = vec![0u8; buf.Length()? as usize];
        DataReader::FromBuffer(&buf)?.ReadBytes(&mut px)?;
        for p in px.chunks_exact_mut(4) {
            // BGRA
            let l = (p[0] as u32 * 29 + p[1] as u32 * 150 + p[2] as u32 * 77) >> 8;
            let v = 255 - l.min(255) as u8;
            p[0] = v;
            p[1] = v;
            p[2] = v;
            p[3] = 255;
        }
        let dw = DataWriter::new()?;
        dw.WriteBytes(&px)?;
        let out = dw.DetachBuffer()?;
        SoftwareBitmap::CreateCopyWithAlphaFromBuffer(
            &out,
            BitmapPixelFormat::Bgra8,
            w,
            h,
            BitmapAlphaMode::Premultiplied,
        )
    }

    fn lines_of(engine: &OcrEngine, bmp: &SoftwareBitmap) -> Result<Vec<String>, String> {
        let result = engine.RecognizeAsync(bmp).map_err(err)?.join().map_err(err)?;
        let mut lines = Vec::new();
        for line in result.Lines().map_err(err)? {
            lines.push(line.Text().map_err(err)?.to_string());
        }
        Ok(lines)
    }

    pub fn recognize(path: &str) -> Result<String, String> {
        let engine = engine()?;
        let max_dim = OcrEngine::MaxImageDimension().map_err(err)?;
        // Dos pasadas (normal e invertida) y se suman los renglones nuevos: la invertida
        // recupera texto claro sobre fondo oscuro. Limitación conocida del motor: puede
        // descartar palabras cortas y aisladas (p. ej. "2m" solo en una columna de tabla).
        let mut lines: Vec<String> = Vec::new();
        let mut first_err: Option<String> = None;
        for min_long in [MIN_LONG_SIDE] {
            let bitmap = match load_bitmap(path, max_dim, min_long) {
                Ok(b) => b,
                Err(e) => {
                    first_err.get_or_insert(err(e));
                    continue;
                }
            };
            let inverted = inverted_gray(&bitmap).ok();
            for bmp in std::iter::once(&bitmap).chain(inverted.iter()) {
                match lines_of(&engine, bmp) {
                    Ok(found) => {
                        #[cfg(test)]
                        eprintln!("pasada (min {min_long}): {found:?}");
                        for l in found {
                            if !lines.iter().any(|x| x.eq_ignore_ascii_case(&l)) {
                                lines.push(l);
                            }
                        }
                    }
                    Err(e) => {
                        first_err.get_or_insert(e);
                    }
                }
            }
        }
        if lines.is_empty() {
            if let Some(e) = first_err {
                return Err(e);
            }
        }
        Ok(lines.join("\n"))
    }
}

#[cfg(not(windows))]
mod imp {
    pub fn recognize(_path: &str) -> Result<String, String> {
        Err("La lectura de tarjetas (OCR) solo está disponible en Windows.".into())
    }
}

/// Devuelve el texto reconocido en la imagen o PDF, una línea por renglón.
#[tauri::command]
pub async fn ocr_image(path: String) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || imp::recognize(&path))
        .await
        .map_err(|e| e.to_string())?
}

#[cfg(all(test, windows))]
mod tests {
    /// Prueba manual: `QSL_OCR_SAMPLE=ruta\imagen.jpg cargo test ocr_sample -- --ignored --nocapture`
    #[test]
    #[ignore]
    fn ocr_sample() {
        let path = std::env::var("QSL_OCR_SAMPLE").expect("definir QSL_OCR_SAMPLE");
        let text = super::imp::recognize(&path).expect("OCR falló");
        println!("---- OCR ----\n{text}\n-------------");
        assert!(!text.trim().is_empty());
    }
}
