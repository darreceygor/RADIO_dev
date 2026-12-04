import type { Background, QslBlock, QslCard, QslTemplate } from "./types";

export type GradientBg = Extract<Background, { kind: "gradient" }>;

export const DEFAULT_BACKGROUNDS: GradientBg[] = [
  {
    kind: "gradient",
    id: "night",
    name: "Noche azul",
    css: "linear-gradient(135deg, #0f2027 0%, #203a43 50%, #2c5364 100%)",
  },
  {
    kind: "gradient",
    id: "purple",
    name: "Crepúsculo",
    css: "linear-gradient(135deg, #1a1a2e 0%, #16213e 55%, #0f3460 100%)",
  },
  {
    kind: "gradient",
    id: "forest",
    name: "Bosque",
    css: "linear-gradient(135deg, #134e5e 0%, #71b280 100%)",
  },
  {
    kind: "gradient",
    id: "paper",
    name: "Papel",
    css: "linear-gradient(180deg, #ffffff 0%, #ececec 100%)",
  },
];

export const BLOCK_ROWS: { key: string; label: string }[] = [
  { key: "to", label: "Estación" },
  { key: "date", label: "Fecha" },
  { key: "band", label: "Banda" },
  { key: "mode", label: "Modo" },
  { key: "comments", label: "Comentarios" },
];

let seq = 0;
export function uid(prefix: string): string {
  seq += 1;
  return `${prefix}_${Date.now().toString(36)}_${seq}`;
}

export function defaultBlock(): QslBlock {
  return {
    x: 50,
    y: 52,
    width: 58,
    bgColor: "#000000",
    bgOpacity: 0.45,
    color: "#ffffff",
    fontFamily: "Segoe UI",
    fontSize: 34,
    bold: false,
    align: "center",
    visible: true,
    fullWidth: false,
    vpos: "bottom",
  };
}

export function defaultTemplate(): QslTemplate {
  return {
    background: DEFAULT_BACKGROUNDS[0],
    fields: [],
    block: defaultBlock(),
    overlays: [],
  };
}

export function newCard(): QslCard {
  return {
    id: uid("card"),
    values: {
      to: "",
      date: "",
      freq: "",
      band: "",
      mode: "",
      rst: "",
      qth: "",
      comments: "",
    },
  };
}

export function cardFileName(card: QslCard): string {
  const to = (card.values.to || "qsl").replace(/[^A-Za-z0-9]/g, "");
  const date = (card.values.date || "").replace(/[^0-9]/g, "").slice(0, 8);
  return `QSL_${to}${date ? "_" + date : ""}.png`;
}
