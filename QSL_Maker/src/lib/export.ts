import { toPng } from "html-to-image";
import { save, open } from "@tauri-apps/plugin-dialog";
import { writeFile } from "@tauri-apps/plugin-fs";
import { CARD_W, CARD_H } from "./types";

const EXPORT_SCALE = 3;

function b64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const arr = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
  return arr;
}

export async function renderCardPng(node: HTMLElement): Promise<string> {
  return toPng(node, {
    width: CARD_W,
    height: CARD_H,
    pixelRatio: EXPORT_SCALE,
    backgroundColor: "#ffffff",
    cacheBust: true,
  });
}

/** Reduce un PNG (data URL) por `factor` en ancho y alto, sin volver a renderizar la tarjeta. */
export function downscaleDataUrl(dataUrl: string, factor = 0.5): Promise<string> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const w = Math.max(1, Math.round(img.naturalWidth * factor));
      const h = Math.max(1, Math.round(img.naturalHeight * factor));
      const canvas = document.createElement("canvas");
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext("2d");
      if (!ctx) return reject(new Error("Canvas 2D no disponible"));
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(img, 0, 0, w, h);
      resolve(canvas.toDataURL("image/png"));
    };
    img.onerror = () => reject(new Error("No se pudo leer la imagen"));
    img.src = dataUrl;
  });
}

export async function saveDataUrl(
  dataUrl: string,
  suggestedName: string,
): Promise<boolean> {
  const path = await save({
    defaultPath: suggestedName,
    filters: [{ name: "PNG", extensions: ["png"] }],
  });
  if (!path) return false;
  const b64 = dataUrl.slice(dataUrl.indexOf(",") + 1);
  await writeFile(path, b64ToBytes(b64));
  return true;
}

export async function saveDataUrlToDir(
  dataUrl: string,
  dir: string,
  fileName: string,
): Promise<void> {
  const b64 = dataUrl.slice(dataUrl.indexOf(",") + 1);
  const sep = dir.endsWith("\\") || dir.endsWith("/") ? "" : "\\";
  await writeFile(`${dir}${sep}${fileName}`, b64ToBytes(b64));
}

export async function pickDirectory(): Promise<string | null> {
  const res = await open({
    directory: true,
    multiple: false,
  });
  if (res == null) return null;
  if (Array.isArray(res)) return res.length > 0 ? res[0] : null;
  return res;
}

export function buildMailto(values: Record<string, string>, myCall: string): string {
  const lines = [
    "QSL confirmación de contacto",
    "",
    `De: ${myCall}`,
    `Estación: ${values.to || ""}`,
    `Fecha: ${values.date || ""}`,
    `Banda: ${values.band || ""}`,
    `Modo: ${values.mode || ""}`,
    `Señal: ${values.rst || ""}`,
    values.comments ? `Comentarios: ${values.comments}` : "",
    "",
    "(Adjunta la imagen QSL en tu cliente de correo)",
  ].filter((l, idx, arr) => !(l === "" && arr[idx - 1] === "" && idx > 0));
  return `mailto:?subject=${encodeURIComponent(
    `QSL ${values.to || ""}`.trim(),
  )}&body=${encodeURIComponent(lines.join("\r\n"))}`;
}
