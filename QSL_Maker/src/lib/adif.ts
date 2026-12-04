export type Qso = Record<string, string>;

export function parseAdif(text: string): Qso[] {
  const out: Qso[] = [];
  const hasEoh = /<EOH>/i.test(text);
  let inHeader = hasEoh;
  let cur: Qso | null = null;
  let i = 0;

  while (i < text.length) {
    const lt = text.indexOf("<", i);
    if (lt === -1) break;
    const gt = text.indexOf(">", lt);
    if (gt === -1) break;
    const header = text.slice(lt + 1, gt);
    const m = /^([A-Za-z0-9_]+)(?::(\d+))?(?::[A-Za-z])?$/.exec(header);
    if (!m) {
      i = gt + 1;
      continue;
    }
    const tag = m[1].toUpperCase();
    const len = m[2] !== undefined ? parseInt(m[2], 10) : null;
    let data = "";
    if (len !== null && Number.isFinite(len)) {
      data = text.slice(gt + 1, gt + 1 + len);
      i = gt + 1 + len;
    } else {
      i = gt + 1;
    }

    if (tag === "EOH") {
      inHeader = false;
      cur = null;
      continue;
    }
    if (inHeader) continue;
    if (tag === "EOR") {
      if (cur && Object.keys(cur).length > 0) out.push(cur);
      cur = null;
      continue;
    }
    if (!cur) cur = {};
    cur[tag] = data;
  }
  if (cur && Object.keys(cur).length > 0) out.push(cur);
  return out;
}

function formatDate(v?: string): string {
  if (!v || v.length < 8) return "";
  return `${v.slice(6, 8)}/${v.slice(4, 6)}/${v.slice(0, 4)}`;
}

function formatTime(v?: string): string {
  if (!v || v.length < 4) return "";
  return `${v.slice(0, 2)}:${v.slice(2, 4)} UTC`;
}

// Bandas de radioaficionado (límites en MHz) -> nombre ADIF
const BANDS: [number, number, string][] = [
  [0.1357, 0.1378, "2200m"],
  [0.472, 0.479, "630m"],
  [1.8, 2.0, "160m"],
  [3.5, 4.0, "80m"],
  [5.06, 5.45, "60m"],
  [7.0, 7.3, "40m"],
  [10.1, 10.15, "30m"],
  [14.0, 14.35, "20m"],
  [18.068, 18.168, "17m"],
  [21.0, 21.45, "15m"],
  [24.89, 24.99, "12m"],
  [28.0, 29.7, "10m"],
  [50, 54, "6m"],
  [70, 71, "4m"],
  [144, 148, "2m"],
  [219, 225, "1.25m"],
  [420, 450, "70cm"],
  [902, 928, "33cm"],
  [1240, 1300, "23cm"],
  [2300, 2450, "13cm"],
  [3300, 3500, "9cm"],
  [5650, 5925, "6cm"],
  [10000, 10500, "3cm"],
];

/** Convierte una frecuencia en MHz (texto, admite "145.500 MHz") a banda. */
export function freqToBand(freq?: string): string {
  if (!freq) return "";
  const mhz = parseFloat(freq.replace(",", "."));
  if (!Number.isFinite(mhz)) return "";
  const hit = BANDS.find(([lo, hi]) => mhz >= lo && mhz <= hi);
  return hit ? hit[2] : "";
}

export function qsoToValues(qso: Qso): Record<string, string> {
  const freq = qso.FREQ ? `${qso.FREQ.replace(/\.?0+$/, "")} MHz` : "";
  const band = (qso.BAND || freqToBand(qso.FREQ)).toLowerCase();
  const mode = [qso.MODE, qso.SUBMODE].filter(Boolean).join("/").toUpperCase();
  const rst = [
    qso.RST_SENT ? `S${qso.RST_SENT}` : "",
    qso.RST_RCVD ? `R${qso.RST_RCVD}` : "",
  ]
    .filter(Boolean)
    .join(" ");
  const qth = [qso.GRIDSQUARE, qso.QTH].filter(Boolean).join(" ");
  const comments = qso.COMMENT || qso.QSLMSG || qso.NOTES || "";

  return {
    to: (qso.CALL || "").toUpperCase(),
    date: [formatDate(qso.QSO_DATE), formatTime(qso.TIME_ON || qso.TIME_OFF)]
      .filter(Boolean)
      .join(" "),
    freq,
    band,
    mode,
    rst,
    qth,
    comments,
  };
}
