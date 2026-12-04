/**
 * Extrae fecha, hora, banda y modo del texto reconocido (OCR) de una QSL recibida.
 * Todo es heurístico: lo que no se encuentra con confianza se deja vacío.
 */

export interface ParsedQsl {
  date: string; // dd/mm/yyyy
  time: string; // hh:mm UTC
  band: string; // 2m, 40m, 70cm…
  mode: string; // FT8, SSB…
}

const MONTHS: Record<string, number> = {
  JAN: 1, ENE: 1, FEB: 2, MAR: 3, APR: 4, ABR: 4, MAY: 5, JUN: 6, JUL: 7,
  AUG: 8, AGO: 8, SEP: 9, SET: 9, OCT: 10, NOV: 11, DEC: 12, DIC: 12,
};

const pad = (n: number) => String(n).padStart(2, "0");

function fullYear(y: number): number {
  return y < 100 ? 2000 + y : y;
}

function validDate(d: number, m: number, y: number): boolean {
  if (y < 1950 || y > 2100 || m < 1 || m > 12 || d < 1) return false;
  return d <= new Date(Date.UTC(y, m, 0)).getUTCDate();
}

function fmtDate(d: number, m: number, y: number): string {
  return `${pad(d)}/${pad(m)}/${y}`;
}

/**
 * Corrige confusiones típicas del OCR solo dentro de grupos que parecen números
 * (O→0, l/I→1, S→5, B→8), sin tocar palabras reales.
 */
function fixDigits(text: string): string {
  return text.replace(/[0-9OoIlSB:./\-]{4,}/g, (tok) =>
    /\d/.test(tok)
      ? tok.replace(/[Oo]/g, "0").replace(/[Il]/g, "1").replace(/S/g, "5").replace(/B/g, "8")
      : tok,
  );
}

export function parseDate(text: string): string {
  // Los meses en letras se buscan en el texto original (fixDigits rompería "OCT" → "0CT").
  const raw = text.toUpperCase();
  const mon = Object.keys(MONTHS).join("|");
  // dd MMM yyyy / dd-MMM-yy
  let m = new RegExp(`\\b(\\d{1,2})[\\s\\-./]*(${mon})[A-Z]*[\\s\\-./,]*(\\d{2,4})\\b`).exec(raw);
  if (m) {
    const [d, mo, y] = [+m[1], MONTHS[m[2]], fullYear(+m[3])];
    if (validDate(d, mo, y)) return fmtDate(d, mo, y);
  }
  // MMM dd, yyyy
  m = new RegExp(`\\b(${mon})[A-Z]*[\\s\\-./]*(\\d{1,2})(?:ST|ND|RD|TH)?[\\s,]+(\\d{4})\\b`).exec(raw);
  if (m) {
    const [d, mo, y] = [+m[2], MONTHS[m[1]], +m[3]];
    if (validDate(d, mo, y)) return fmtDate(d, mo, y);
  }

  const t = fixDigits(text).toUpperCase();

  // yyyy-mm-dd / yyyy/mm/dd / yyyy.mm.dd
  m = /\b(19\d{2}|20\d{2})[-/.](\d{1,2})[-/.](\d{1,2})\b/.exec(t);
  if (m && validDate(+m[3], +m[2], +m[1])) return fmtDate(+m[3], +m[2], +m[1]);

  // dd/mm/yyyy, dd.mm.yy, dd-mm-yyyy (si es ambiguo se asume día primero)
  const re = /\b(\d{1,2})[/.\-](\d{1,2})[/.\-](\d{4}|\d{2})\b/g;
  while ((m = re.exec(t))) {
    const a = +m[1], b = +m[2], y = fullYear(+m[3]);
    if (validDate(a, b, y)) return fmtDate(a, b, y);
    if (validDate(b, a, y)) return fmtDate(b, a, y); // formato EE.UU. (mm/dd)
  }

  // yyyymmdd (formato ADIF, típico en eQSL)
  m = /\b(19\d{2}|20\d{2})(\d{2})(\d{2})\b/.exec(t);
  if (m && validDate(+m[3], +m[2], +m[1])) return fmtDate(+m[3], +m[2], +m[1]);

  return "";
}

export function parseTime(text: string): string {
  const t = fixDigits(text).toUpperCase();
  const tz = "(?:UTC|UT|GMT|Z)";
  // Un número no puede ser la hora si es parte de una fecha (precedido por dígito, / . -).
  const nb = "(?<![\\d/.\\-])";
  const patterns = [
    // 23:56 UTC, 2356Z, 23.56 UT, 23h56 GMT
    new RegExp(`${nb}\\b([01]?\\d|2[0-3])([:.H]?)([0-5]\\d)(?:[:.][0-5]\\d)?\\s*${tz}\\b`, "g"),
    // UTC 23:56 / TIME (UTC): 2356
    new RegExp(`${tz}\\)?\\s*[:\\-]?\\s*${nb}([01]?\\d|2[0-3])([:.H]?)([0-5]\\d)\\b`, "g"),
    // HORA / TIME: 23:56
    new RegExp(`\\b(?:TIME|HORA|HR)S?\\b[^0-9\\n]{0,12}([01]?\\d|2[0-3])([:.H]?)([0-5]\\d)\\b`, "g"),
    // último recurso: cualquier hh:mm con dos puntos que no sea "10:30 AM/PM"
    new RegExp(`${nb}\\b([01]?\\d|2[0-3])(:)([0-5]\\d)\\b(?!\\s*[AP]\\.?M\\b)`, "g"),
  ];
  for (const re of patterns) {
    for (const m of t.matchAll(re)) {
      const [hh, sep, mm] = [m[1], m[2], m[3]];
      // "2026 UTC" sin separador: es el año, no la hora.
      if (!sep && /^(19|20)\d\d$/.test(hh + mm) && hh.length === 2) {
        if (new RegExp(`\\b\\d{1,2}[\\s/.\\-,A-Z]+${hh}${mm}\\b`).test(t)) continue;
      }
      return `${pad(+hh)}:${mm} UTC`;
    }
  }
  return "";
}

const BAND_WORDS = [
  "2200M", "630M", "160M", "80M", "60M", "40M", "30M", "20M", "17M", "15M", "12M", "10M",
  "6M", "4M", "2M", "1.25M", "70CM", "33CM", "23CM", "13CM", "9CM", "6CM", "3CM",
];

/** Rangos de banda en MHz. */
const BAND_RANGES: [number, number, string][] = [
  [0.1357, 0.1378, "2200m"], [0.472, 0.479, "630m"], [1.8, 2.0, "160m"], [3.5, 4.0, "80m"],
  [5.06, 5.45, "60m"], [7.0, 7.3, "40m"], [10.1, 10.15, "30m"], [14.0, 14.35, "20m"],
  [18.068, 18.168, "17m"], [21.0, 21.45, "15m"], [24.89, 24.99, "12m"], [28.0, 29.7, "10m"],
  [50, 54, "6m"], [70, 71, "4m"], [144, 148, "2m"], [219, 225, "1.25m"], [420, 450, "70cm"],
  [902, 928, "33cm"], [1240, 1300, "23cm"], [2300, 2450, "13cm"], [3300, 3500, "9cm"],
  [5650, 5925, "6cm"], [10000, 10500, "3cm"],
];

function mhzToBand(mhz: number): string {
  return BAND_RANGES.find(([lo, hi]) => mhz >= lo && mhz <= hi)?.[2] ?? "";
}

export function parseBand(text: string): string {
  const t = text.toUpperCase();
  // 1) banda escrita: "20M", "2 m", "70cm", "BAND: 40M"
  for (const raw of t.matchAll(/(?<![\w.])(\d{1,4}(?:[.,]25)?)\s?(CM|M|MTS|MTRS|METROS|METERS)\b/g)) {
    const word = `${raw[1].replace(",", ".")}${raw[2] === "CM" ? "CM" : "M"}`;
    if (BAND_WORDS.includes(word)) return word.toLowerCase();
  }
  // 2) frecuencia con unidad: "14.074 MHz", "7074 kHz", "145,500MHZ", "QRG 432.100"
  for (const f of t.matchAll(/(\d{1,5}(?:[.,]\d{1,4})?)\s?(MHZ|KHZ|GHZ)\b/g)) {
    let v = parseFloat(f[1].replace(",", "."));
    if (f[2] === "KHZ") v /= 1000;
    if (f[2] === "GHZ") v *= 1000;
    const b = mhzToBand(v);
    if (b) return b;
  }
  const q = /\b(?:QRG|FREQ\w*|FRECUENCIA|FRQ)\b[^0-9\n]{0,10}(\d{1,5}[.,]\d{1,4})/.exec(t);
  if (q) {
    const b = mhzToBand(parseFloat(q[1].replace(",", ".")));
    if (b) return b;
  }
  return "";
}

/** Modos conocidos; se normaliza el alias al nombre que se muestra. */
const MODES: [RegExp, string][] = [
  [/\bDIGITAL\s?VOICE\b/, "DIGITALVOICE"],
  [/\bD-?STAR\b/, "DSTAR"],
  [/\bC4FM\b|\bYSF\b|\bFUSION\b/, "C4FM"],
  [/\bDMR\b/, "DMR"],
  [/\bM17\b/, "M17"],
  [/\bFT\s?8\b/, "FT8"],
  [/\bFT\s?4\b/, "FT4"],
  [/\bJT\s?65\b/, "JT65"],
  [/\bJT\s?9\b/, "JT9"],
  [/\bJS\s?8\w*\b/, "JS8"],
  [/\bQ65\b/, "Q65"],
  [/\bMSK144\b/, "MSK144"],
  [/\bWSPR\b/, "WSPR"],
  [/\bPSK\s?31\b|\bBPSK\s?31\b/, "PSK31"],
  [/\bPSK\s?63\b/, "PSK63"],
  [/\bRTTY\b/, "RTTY"],
  [/\bOLIVIA\b/, "OLIVIA"],
  [/\bMFSK\w*\b/, "MFSK"],
  [/\bSSTV\b/, "SSTV"],
  [/\bVARA\b/, "VARA"],
  [/\bPACKET\b|\bAPRS\b/, "PACKET"],
  [/\bHELL\w*\b/, "HELL"],
  [/\bUSB\b/, "USB"],
  [/\bLSB\b/, "LSB"],
  [/\bSSB\b/, "SSB"],
  [/\bCW\b/, "CW"],
  [/\bFM\b/, "FM"],
  [/\bDV\b/, "DV"],
];

export function parseMode(text: string): string {
  const t = text.toUpperCase();
  // Si hay un rótulo "MODE"/"MODO", se prioriza lo que sigue.
  const lab = /\bMOD[EO]S?\b\s*[:\-]?\s*([A-Z0-9\- ]{2,16})/.exec(t);
  if (lab) {
    for (const [re, name] of MODES) if (re.test(lab[1])) return name;
    if (/\bAM\b/.test(lab[1])) return "AM";
  }
  let best: { idx: number; name: string } | null = null;
  for (const [re, name] of MODES) {
    const m = re.exec(t);
    if (m && (!best || m.index < best.idx)) best = { idx: m.index, name };
  }
  if (best) return best.name;
  // AM solo como último recurso y si no es "10:30 AM"
  if (/(?<![\d:]\s?)\bAM\b(?!\s*\/\s*PM)/.test(t) && !/\d\s?AM\b/.test(t)) return "AM";
  return "";
}

export function parseQslText(text: string): ParsedQsl {
  return {
    date: parseDate(text),
    time: parseTime(text),
    band: parseBand(text),
    mode: parseMode(text),
  };
}

/**
 * Combina lo leído con los datos existentes sin pisar lo que ya está completado.
 * La fecha y la hora van juntas en el campo "date" ("dd/mm/yyyy hh:mm UTC"),
 * igual que en las tarjetas enviadas.
 */
export function mergeParsed(
  values: Record<string, string>,
  p: ParsedQsl,
): { values: Record<string, string>; filled: string[] } {
  const out = { ...values };
  const filled: string[] = [];
  const cur = (out.date ?? "").trim();
  if (!cur) {
    const d = [p.date, p.time].filter(Boolean).join(" ");
    if (d) {
      out.date = d;
      if (p.date) filled.push("fecha");
      if (p.time) filled.push("hora");
    }
  } else if (p.time && !/\d{1,2}:\d{2}/.test(cur)) {
    out.date = `${cur} ${p.time}`;
    filled.push("hora");
  }
  if (!(out.band ?? "").trim() && p.band) {
    out.band = p.band;
    filled.push("banda");
  }
  if (!(out.mode ?? "").trim() && p.mode) {
    out.mode = p.mode;
    filled.push("modo");
  }
  return { values: out, filled };
}
