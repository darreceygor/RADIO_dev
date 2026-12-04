export const CARD_W = 1400;
export const CARD_H = 900;

export type TextAlign = "left" | "center" | "right";

export interface QslField {
  id: string;
  label: string;
  prefix: string;
  x: number;
  y: number;
  fontSize: number;
  color: string;
  bold: boolean;
  italic: boolean;
  fontFamily: string;
  align: TextAlign;
  visible: boolean;
}

export interface QslBlock {
  x: number;
  y: number;
  width: number;
  bgColor: string;
  bgOpacity: number;
  color: string;
  fontFamily: string;
  fontSize: number;
  bold: boolean;
  align: TextAlign;
  visible: boolean;
  fullWidth: boolean;
  vpos: "top" | "bottom";
}

export interface OverlayImage {
  id: string;
  path: string;
  name: string;
  x: number;
  y: number;
  width: number;
}

export type Background =
  | { kind: "gradient"; id: string; css: string; name: string }
  | { kind: "image"; path: string; name: string };

export interface QslCard {
  id: string;
  values: Record<string, string>;
}

export interface QslTemplate {
  fields: QslField[];
  block: QslBlock;
  overlays: OverlayImage[];
  background: Background;
}

export type AlbumKind = "sent" | "received";

export interface AlbumEntry {
  id: string;
  kind: AlbumKind;
  /** Ruta absoluta del archivo dentro de la carpeta de datos de la app. */
  file: string;
  fileType: "image" | "pdf";
  /** Datos del contacto: to, date, band, mode, comments. */
  values: Record<string, string>;
  /** ISO: fecha de envío (enviadas) o de alta (recibidas). */
  addedAt: string;
  /** Solo enviadas: tarjeta de origen. */
  cardId?: string;
  /** Solo enviadas: cómo se envió. */
  via?: "png" | "mail";
  /** Solo recibidas: texto reconocido por OCR en la tarjeta. */
  ocrText?: string;
}
