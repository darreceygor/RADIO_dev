import { state, subscribe, initData, refreshAll } from '../shared/data.js';
import { normalizeLayout, defaultLayout, downloadLayout, readLayoutFile } from '../shared/layout.js';
import { applyAppearance, buildPage, paintPage, paintLive } from '../shared/render.js';

const LAYOUT_KEY = 'radio_panel_layout';
const PAGE_KEY = 'radio_panel_page';

function initialPage() {
  const m = /page=(\d+)/.exec(location.hash);
  if (m) return parseInt(m[1], 10) - 1;
  const stored = parseInt(localStorage.getItem(PAGE_KEY) || '0', 10);
  return isFinite(stored) ? stored : 0;
}

const pagesEl = document.getElementById('pages');
const dotsEl = document.getElementById('dots');
const fileInput = document.getElementById('file-import');

let layout = defaultLayout();
let builtPages = [];
let orientation = window.matchMedia('(orientation: portrait)').matches ? 'portrait' : 'landscape';
let activeIndex = 0;

async function loadLayout() {
  try {
    const raw = JSON.parse(localStorage.getItem(LAYOUT_KEY) || 'null');
    const normalized = normalizeLayout(raw);
    if (normalized) return normalized;
  } catch (e) {}

  try {
    const res = await fetch('./default-layout.json', { cache: 'no-store' });
    const normalized = normalizeLayout(await res.json());
    if (normalized) return normalized;
  } catch (e) {}

  return defaultLayout();
}

function paintAll() {
  builtPages.forEach(built => paintPage(built));
}

function buildDots() {
  dotsEl.innerHTML = '';
  layout.pages.forEach((page, idx) => {
    const dot = document.createElement('button');
    dot.type = 'button';
    dot.className = 'dot' + (idx === activeIndex ? ' active' : '');
    dot.title = page.name;
    dot.setAttribute('aria-label', page.name);
    dot.addEventListener('click', () => goToPage(idx));
    dotsEl.appendChild(dot);
  });
}

function updateDots() {
  const dots = dotsEl.querySelectorAll('.dot');
  dots.forEach((dot, idx) => dot.classList.toggle('active', idx === activeIndex));
}

function goToPage(idx) {
  if (idx < 0 || idx >= layout.pages.length) return;
  pagesEl.scrollTo({ left: idx * pagesEl.clientWidth, behavior: 'smooth' });
}

function currentIndex() {
  const width = pagesEl.clientWidth || 1;
  return Math.max(0, Math.min(layout.pages.length - 1, Math.round(pagesEl.scrollLeft / width)));
}

function render() {
  applyAppearance(document.documentElement, layout.appearance);
  pagesEl.innerHTML = '';
  builtPages = [];
  layout.pages.forEach(page => {
    const built = buildPage(page, orientation, layout.appearance);
    pagesEl.appendChild(built.el);
    builtPages.push(built);
  });
  paintAll();
  if (activeIndex < 0 || activeIndex >= layout.pages.length) activeIndex = 0;
  buildDots();
  pagesEl.scrollLeft = activeIndex * pagesEl.clientWidth;
}

function persist() {
  try {
    localStorage.setItem(LAYOUT_KEY, JSON.stringify(layout));
  } catch (e) {}
}

async function importLayout(file) {
  try {
    const next = await readLayoutFile(file);
    if (!next) throw new Error('inválido');
    layout = next;
    activeIndex = 0;
    persist();
    render();
  } catch (e) {
    alert('El archivo de layout no es válido.');
  }
}

document.getElementById('btn-refresh').addEventListener('click', () => refreshAll());

document.getElementById('btn-export').addEventListener('click', () => {
  downloadLayout(layout, 'panel-layout.json');
});

document.getElementById('btn-import').addEventListener('click', () => fileInput.click());

fileInput.addEventListener('change', () => {
  if (fileInput.files && fileInput.files[0]) importLayout(fileInput.files[0]);
  fileInput.value = '';
});

document.getElementById('btn-reset').addEventListener('click', () => {
  if (!confirm('¿Restaurar el panel por defecto?')) return;
  try { localStorage.removeItem(LAYOUT_KEY); } catch (e) {}
  layout = defaultLayout();
  activeIndex = 0;
  render();
});

pagesEl.addEventListener('scroll', () => {
  const idx = currentIndex();
  if (idx !== activeIndex) {
    activeIndex = idx;
    updateDots();
    try { localStorage.setItem(PAGE_KEY, String(idx)); } catch (e) {}
  }
}, { passive: true });

window.addEventListener('hashchange', () => {
  const m = /page=(\d+)/.exec(location.hash);
  if (m) goToPage(parseInt(m[1], 10) - 1);
});

window.addEventListener('keydown', event => {
  if (event.key === 'ArrowRight') goToPage(activeIndex + 1);
  if (event.key === 'ArrowLeft') goToPage(activeIndex - 1);
});

const mq = window.matchMedia('(orientation: portrait)');
const onOrientation = () => {
  const next = mq.matches ? 'portrait' : 'landscape';
  if (next === orientation) return;
  orientation = next;
  render();
};
if (mq.addEventListener) mq.addEventListener('change', onOrientation);
else if (mq.addListener) mq.addListener(onOrientation);

window.addEventListener('resize', () => {
  pagesEl.scrollLeft = activeIndex * pagesEl.clientWidth;
});

async function boot() {
  layout = await loadLayout();
  try { activeIndex = initialPage(); } catch (e) { activeIndex = 0; }
  render();
  initData();
  subscribe(() => paintAll());
  setInterval(() => builtPages.forEach(built => paintLive(built)), 1000);

  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  }
}

boot();
