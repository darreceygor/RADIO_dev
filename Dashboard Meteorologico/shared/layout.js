export const LAYOUT_VERSION = 1;
export const GRID_COLS = 12;
export const GRID_ROWS = 6;

function w(id, type, x, y, width, height) {
  return { id, type, x, y, w: width, h: height, hidden: false };
}

export const DEFAULT_LAYOUT = {
  version: LAYOUT_VERSION,
  appearance: { gap: 8, radius: 12, fontScale: 1, accent: '#38bdf8' },
  pages: [
    {
      id: 'clima',
      name: 'Clima',
      landscape: [
        w('clima-reloj', 'clockLocal', 0, 0, 3, 2),
        w('clima-utc', 'clockUtc', 0, 2, 3, 2),
        w('clima-sys', 'equipment', 0, 4, 3, 2),
        w('clima-temp', 'temp', 3, 0, 5, 2),
        w('clima-hum', 'humidity', 8, 0, 2, 1),
        w('clima-viento', 'wind', 10, 0, 2, 1),
        w('clima-lluvia', 'rain', 8, 1, 2, 1),
        w('clima-sol', 'sun', 10, 1, 2, 1),
        w('clima-pronostico', 'forecast', 3, 2, 9, 4)
      ],
      portrait: []
    },
    {
      id: 'satelites',
      name: 'Satélites',
      landscape: [
        w('sat-proximo', 'nextPass', 0, 0, 4, 3),
        w('sat-tabla', 'passTable', 4, 0, 8, 6),
        w('sat-sys', 'equipment', 0, 3, 4, 3)
      ],
      portrait: []
    },
    {
      id: 'hf',
      name: 'HF',
      landscape: [
        w('hf-indices', 'hfIndices', 0, 0, 4, 3),
        w('hf-bandas', 'hfBands', 4, 0, 8, 6),
        w('hf-sys', 'equipment', 0, 3, 4, 3)
      ],
      portrait: []
    }
  ]
};

export function clone(obj) {
  return JSON.parse(JSON.stringify(obj));
}

export function defaultLayout() {
  return clone(DEFAULT_LAYOUT);
}

let idCounter = 0;
export function nextWidgetId(type) {
  idCounter++;
  return type + '-' + Date.now().toString(36) + '-' + idCounter;
}

const VALID_TYPES = new Set([
  'clockLocal', 'clockUtc', 'temp', 'humidity', 'wind', 'rain', 'sun',
  'forecast', 'nextPass', 'passTable', 'hfIndices', 'hfBands', 'equipment'
]);

function num(v, def) {
  const n = Number(v);
  return isFinite(n) ? n : def;
}

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

export const FONTS = {
  '': { label: 'Predeterminada', css: '' },
  sans: { label: 'Sans (Segoe / Roboto)', css: '"Segoe UI", Roboto, system-ui, sans-serif' },
  condensed: { label: 'Condensada', css: '"Roboto Condensed", "Arial Narrow", "sans-serif-condensed", sans-serif' },
  rounded: { label: 'Redondeada', css: '"Trebuchet MS", "Verdana", "Nunito", sans-serif' },
  serif: { label: 'Serif', css: 'Georgia, "Times New Roman", "Noto Serif", serif' },
  mono: { label: 'Monoespaciada', css: 'Consolas, "Roboto Mono", "Courier New", monospace' },
  impact: { label: 'Impacto', css: 'Impact, "Arial Black", "Roboto Black", sans-serif' }
};

const HEX = /^#[0-9a-fA-F]{6}$/;

export function normalizeStyle(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const out = {};
  if (raw.font && FONTS[raw.font]) out.font = String(raw.font);
  const size = num(raw.size, 1);
  if (size !== 1) out.size = Math.round(clamp(size, 0.5, 2.5) * 100) / 100;
  if (HEX.test(String(raw.color))) out.color = String(raw.color);
  if (HEX.test(String(raw.bg))) {
    out.bg = String(raw.bg);
    out.bgAlpha = Math.round(clamp(num(raw.bgAlpha, 1), 0, 1) * 100) / 100;
  }
  return Object.keys(out).length ? out : null;
}

function normalizeWidget(raw, cols, rows, fallbackId) {
  if (!raw || typeof raw !== 'object') return null;
  const type = String(raw.type || '');
  if (!VALID_TYPES.has(type)) return null;
  const ww = clamp(Math.round(num(raw.w, 3)), 1, cols);
  const hh = clamp(Math.round(num(raw.h, 2)), 1, rows);
  const x = clamp(Math.round(num(raw.x, 0)), 0, cols - ww);
  const y = clamp(Math.round(num(raw.y, 0)), 0, rows - hh);
  const out = {
    id: String(raw.id || fallbackId),
    type,
    x,
    y,
    w: ww,
    h: hh,
    hidden: !!raw.hidden
  };
  const style = normalizeStyle(raw.style);
  if (style) out.style = style;
  return out;
}

function normalizePage(raw, index) {
  if (!raw || typeof raw !== 'object') return null;
  const id = String(raw.id || 'pagina-' + (index + 1));
  const name = String(raw.name || 'Página ' + (index + 1));
  const landscape = Array.isArray(raw.landscape) ? raw.landscape : [];
  const portrait = Array.isArray(raw.portrait) ? raw.portrait : [];
  return {
    id,
    name,
    landscape: landscape.map((item, i) => normalizeWidget(item, GRID_COLS, GRID_ROWS, id + '-l' + i)).filter(Boolean),
    portrait: portrait.map((item, i) => normalizeWidget(item, GRID_ROWS, GRID_COLS, id + '-p' + i)).filter(Boolean)
  };
}

export function normalizeLayout(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const pages = Array.isArray(raw.pages) ? raw.pages.map(normalizePage).filter(Boolean) : [];
  if (!pages.length) return null;
  const a = raw.appearance || {};
  return {
    version: LAYOUT_VERSION,
    appearance: {
      gap: clamp(Math.round(num(a.gap, 8)), 0, 40),
      radius: clamp(Math.round(num(a.radius, 12)), 0, 40),
      fontScale: clamp(num(a.fontScale, 1), 0.6, 2),
      accent: /^#[0-9a-fA-F]{6}$/.test(String(a.accent)) ? String(a.accent) : '#38bdf8'
    },
    pages
  };
}

export function autoPackPortrait(landscape, cols, rows) {
  cols = cols || GRID_ROWS;
  rows = rows || GRID_COLS;
  const occupied = [];
  for (let y = 0; y < rows; y++) occupied.push(new Array(cols).fill(false));

  function fits(x, y, wid, hei) {
    if (x + wid > cols || y + hei > rows) return false;
    for (let yy = y; yy < y + hei; yy++) {
      for (let xx = x; xx < x + wid; xx++) {
        if (occupied[yy][xx]) return false;
      }
    }
    return true;
  }

  function occupy(x, y, wid, hei) {
    for (let yy = y; yy < y + hei; yy++) {
      for (let xx = x; xx < x + wid; xx++) occupied[yy][xx] = true;
    }
  }

  const sorted = landscape.slice().sort((a, b) => (a.y - b.y) || (a.x - b.x));
  const result = [];
  sorted.forEach(item => {
    const wid = clamp(item.w, 1, cols);
    const hei = clamp(item.h, 1, rows);
    let placed = null;
    for (let y = 0; y < rows && !placed; y++) {
      for (let x = 0; x <= cols - wid; x++) {
        if (fits(x, y, wid, hei)) {
          placed = { x, y };
          break;
        }
      }
    }
    let finalW = wid;
    let finalH = hei;
    if (!placed) {
      for (let y = 0; y < rows && !placed; y++) {
        for (let x = 0; x <= cols - 1; x++) {
          if (fits(x, y, 1, 1)) {
            placed = { x, y };
            break;
          }
        }
      }
      if (placed) {
        finalW = 1;
        finalH = 1;
        while (finalW < wid && fits(placed.x, placed.y, finalW + 1, finalH)) finalW++;
        while (finalH < hei && fits(placed.x, placed.y, finalW, finalH + 1)) finalH++;
      }
    }
    if (!placed) {
      result.push(Object.assign({}, item, { x: 0, y: 0, w: wid, h: hei, hidden: true }));
      return;
    }
    occupy(placed.x, placed.y, finalW, finalH);
    result.push(Object.assign({}, item, { x: placed.x, y: placed.y, w: finalW, h: finalH }));
  });
  return result;
}

export function resolveGrid(page, orientation) {
  const landscape = page.landscape || [];
  const portrait = page.portrait || [];
  if (orientation === 'portrait') {
    if (!portrait.length) return { items: autoPackPortrait(landscape, GRID_ROWS, GRID_COLS), cols: GRID_ROWS, rows: GRID_COLS };
    const styles = new Map(landscape.map(it => [it.id, it.style]));
    const items = portrait.map(it => {
      if (!styles.has(it.id)) return it;
      const copy = Object.assign({}, it);
      if (styles.get(it.id)) copy.style = styles.get(it.id);
      else delete copy.style;
      return copy;
    });
    return { items, cols: GRID_ROWS, rows: GRID_COLS };
  }
  return { items: landscape, cols: GRID_COLS, rows: GRID_ROWS };
}

export function downloadLayout(layout, filename) {
  const blob = new Blob([JSON.stringify(layout, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename || 'panel-layout.json';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function readLayoutFile(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      try {
        resolve(normalizeLayout(JSON.parse(String(reader.result).replace(/^﻿/, ''))));
      } catch (e) {
        reject(e);
      }
    };
    reader.onerror = () => reject(reader.error);
    reader.readAsText(file);
  });
}
