import { invoke } from "@tauri-apps/api/core";
import { appDataDir, join } from "@tauri-apps/api/path";
import { copyFile, mkdir, remove } from "@tauri-apps/plugin-fs";
import { downscaleDataUrl, saveDataUrlToDir } from "./export";
import { mergeParsed, parseQslText } from "./qslParse";
import { useAlbums } from "../albumStore";
import { BLOCK_ROWS, uid } from "./template";
import type { AlbumEntry, AlbumKind, QslCard } from "./types";

/** Resolución de la copia guardada en Enviadas respecto del PNG enviado (ancho y alto). */
export const ALBUM_SCALE = 0.5;

export const RECEIVED_EXTENSIONS = ["png", "jpg", "jpeg", "webp", "gif", "bmp", "pdf"];

export async function albumDir(kind: AlbumKind): Promise<string> {
  const dir = await join(await appDataDir(), "albums", kind);
  await mkdir(dir, { recursive: true });
  return dir;
}

function pickBlockValues(values: Record<string, string>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const r of BLOCK_ROWS) out[r.key] = values[r.key] ?? "";
  return out;
}

/** Guarda en Enviadas una copia reducida del PNG enviado y devuelve la entrada. */
export async function archiveSentPng(
  fullDataUrl: string,
  card: QslCard,
  via: "png" | "mail",
): Promise<AlbumEntry> {
  const small = await downscaleDataUrl(fullDataUrl, ALBUM_SCALE);
  const dir = await albumDir("sent");
  const id = uid("sent");
  const name = `${id}.png`;
  await saveDataUrlToDir(small, dir, name);
  return {
    id,
    kind: "sent",
    file: await join(dir, name),
    fileType: "image",
    values: pickBlockValues(card.values),
    addedAt: new Date().toISOString(),
    cardId: card.id,
    via,
  };
}

function baseName(path: string): string {
  return path.split(/[\\/]/).pop() ?? path;
}

function extOf(path: string): string {
  const b = baseName(path);
  const i = b.lastIndexOf(".");
  return i >= 0 ? b.slice(i + 1).toLowerCase() : "";
}

/** Indicativo: prefijo (1-3), al menos un dígito, sufijo terminado en letra. */
const CALL_RE = /^[A-Z0-9]{1,3}[0-9][A-Z0-9]{0,3}[A-Z]$/;

/** Intenta adivinar un indicativo a partir del nombre de archivo (ej. "LU4QTR_2026.jpg"). */
export function guessCall(fileName: string): string {
  const stem = fileName
    .replace(/\.[^.]+$/, "")
    .toUpperCase()
    .replace(/[_\-.\s]+/g, " ");
  for (const tok of stem.split(" ")) {
    if (CALL_RE.test(tok) && /[A-Z]/.test(tok.slice(0, 2))) return tok;
  }
  return "";
}

/** Copia los archivos elegidos a la carpeta de Recibidas y devuelve sus entradas. */
export async function importReceived(paths: string[]): Promise<AlbumEntry[]> {
  const dir = await albumDir("received");
  const out: AlbumEntry[] = [];
  for (const src of paths) {
    const ext = extOf(src) || "bin";
    const id = uid("recv");
    const dest = await join(dir, `${id}.${ext}`);
    await copyFile(src, dest);
    const values = pickBlockValues({});
    values.to = guessCall(baseName(src));
    out.push({
      id,
      kind: "received",
      file: dest,
      fileType: ext === "pdf" ? "pdf" : "image",
      values,
      addedAt: new Date().toISOString(),
    });
  }
  return out;
}

/**
 * Lee la tarjeta con el OCR de Windows y completa fecha, hora, banda y modo
 * sin pisar los campos que ya tienen datos. Se combina con los valores vigentes
 * al terminar la lectura, por si el usuario editó algo mientras tanto.
 */
export async function readCardIntoAlbum(entryId: string): Promise<string[] | null> {
  const before = useAlbums.getState().entries.find((e) => e.id === entryId);
  if (!before) return null;
  const ocrText = await invoke<string>("ocr_image", { path: before.file });
  const cur = useAlbums.getState().entries.find((e) => e.id === entryId);
  if (!cur) return null; // se eliminó mientras se leía
  const { values, filled } = mergeParsed(cur.values, parseQslText(ocrText));
  useAlbums.getState().updateEntry(entryId, { values, ocrText });
  return filled;
}

export async function deleteEntryFile(entry: AlbumEntry): Promise<void> {
  try {
    await remove(entry.file);
  } catch {
    /* el archivo ya no existe: ignorar */
  }
}

// ---------- concursos ----------

/** Valor especial del filtro para las QSL sin concurso. */
export const NO_CONTEST = "__sin_concurso__";

export function normContest(c?: string): string {
  return (c ?? "").trim().replace(/\s+/g, " ").toUpperCase();
}

/** Concursos distintos cargados (sin repetir por mayúsculas/espacios), ordenados. */
export function contestList(entries: AlbumEntry[]): string[] {
  const byKey = new Map<string, string>();
  for (const e of entries) {
    const raw = (e.values.contest ?? "").trim().replace(/\s+/g, " ");
    if (raw && !byKey.has(normContest(raw))) byKey.set(normContest(raw), raw);
  }
  return [...byKey.values()].sort((a, b) => a.localeCompare(b));
}

// ---------- confirmaciones ----------

function normCall(call?: string): string {
  return (call ?? "")
    .toUpperCase()
    .trim()
    .replace(/\/(P|M|MM|AM|QRP|A)$/, "");
}

/** Parsea "dd/mm/yyyy" (como lo genera la importación ADIF) a días desde epoch. */
function parseDay(date?: string): number | null {
  const m = /(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(date ?? "");
  if (!m) return null;
  const t = Date.UTC(Number(m[3]), Number(m[2]) - 1, Number(m[1]));
  return Number.isFinite(t) ? Math.round(t / 86400000) : null;
}

function matches(a: AlbumEntry, b: AlbumEntry): boolean {
  const ca = normCall(a.values.to);
  if (!ca || ca !== normCall(b.values.to)) return false;
  const ba = (a.values.band ?? "").toLowerCase().trim();
  const bb = (b.values.band ?? "").toLowerCase().trim();
  if (ba && bb && ba !== bb) return false;
  const da = parseDay(a.values.date);
  const db = parseDay(b.values.date);
  if (da !== null && db !== null && Math.abs(da - db) > 1) return false;
  return true;
}

/** Ids de las entradas (de ambos álbumes) que tienen su par en el otro álbum. */
export function buildConfirmations(sent: AlbumEntry[], received: AlbumEntry[]): Set<string> {
  const ok = new Set<string>();
  for (const s of sent) {
    for (const r of received) {
      if (matches(s, r)) {
        ok.add(s.id);
        ok.add(r.id);
      }
    }
  }
  return ok;
}

/** Fecha del contacto como número ordenable (o la de alta si no hay). */
export function entrySortKey(e: AlbumEntry): number {
  const d = parseDay(e.values.date);
  return d !== null ? d * 86400000 : Date.parse(e.addedAt) || 0;
}
