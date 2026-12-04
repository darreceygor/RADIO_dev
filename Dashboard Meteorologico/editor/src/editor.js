import 'gridstack/dist/gridstack.min.css';
import '../../shared/widgets.css';
import './editor.css';

import { GridStack } from 'gridstack';
import { state, subscribe, initData } from '../../shared/data.js';
import { WIDGETS, renderWidget } from '../../shared/widgets.js';
import {
  defaultLayout, normalizeLayout, autoPackPortrait, downloadLayout, readLayoutFile,
  nextWidgetId, GRID_COLS, GRID_ROWS, FONTS, normalizeStyle
} from '../../shared/layout.js';
import { buildPage, paintPage, applyAppearance, applyWidgetStyle, widgetStyleAttr } from '../../shared/render.js';

GridStack.renderCB = (el, w) => {
  if (el && w && w.content) el.innerHTML = w.content;
};

const LAYOUT_KEY = 'radio_panel_editor_layout';

const gridHost = document.getElementById('grid');
const frame = document.getElementById('phone-frame');
const pagesList = document.getElementById('pages-list');
const paletteEl = document.getElementById('palette');
const inspectorEl = document.getElementById('inspector');
const hintEl = document.getElementById('ed-hint');
const summaryEl = document.getElementById('layout-summary');
const fileInput = document.getElementById('file-import');
const previewModal = document.getElementById('preview-modal');

let layout = loadStoredLayout();
let pageIndex = 0;
let orientation = 'landscape';
let selectedId = null;
let grid = null;

function loadStoredLayout() {
  try {
    const normalized = normalizeLayout(JSON.parse(localStorage.getItem(LAYOUT_KEY) || 'null'));
    if (normalized) return normalized;
  } catch (e) {}
  return defaultLayout();
}

function persist() {
  try { localStorage.setItem(LAYOUT_KEY, JSON.stringify(layout)); } catch (e) {}
}

function currentPage() {
  return layout.pages[pageIndex];
}

function cols() {
  return orientation === 'landscape' ? GRID_COLS : GRID_ROWS;
}

function rows() {
  return orientation === 'landscape' ? GRID_ROWS : GRID_COLS;
}

function getItems() {
  const page = currentPage();
  if (orientation === 'landscape') return page.landscape;
  if (!page.portrait.length) {
    page.portrait = autoPackPortrait(page.landscape, GRID_ROWS, GRID_COLS);
  }
  return page.portrait;
}

function contentFor(item) {
  const meta = WIDGETS[item.type];
  const label = meta ? meta.label : item.type;
  const st = widgetStyleAttr(styleOf(item));
  return '<div class="ed-content' + (item.hidden ? ' is-hidden' : '') + '" data-id="' + item.id + '">' +
    '<div class="ed-drag"><span class="ed-type">' + label + '</span><span class="ed-size">' + item.w + '×' + item.h + '</span></div>' +
    '<div class="ed-preview' + st.cls + '" data-type="' + item.type + '" style="' + st.style + '">' + renderWidget(item.type) + '</div>' +
    '</div>';
}

function twinItems(id) {
  const page = currentPage();
  return page.landscape.concat(page.portrait).filter(it => it.id === id);
}

function styleOf(item) {
  const src = currentPage().landscape.find(it => it.id === item.id);
  return (src || item).style || null;
}

function setStyle(item, patch) {
  const next = normalizeStyle(Object.assign({}, styleOf(item) || {}, patch));
  twinItems(item.id).concat([item]).forEach(it => {
    if (next) it.style = Object.assign({}, next);
    else delete it.style;
  });
  const el = nodeEl(item.id);
  const preview = el && el.querySelector('.ed-preview');
  if (preview) applyWidgetStyle(preview, next);
  persist();
}

function nodeEl(id) {
  if (!grid) return null;
  const node = grid.engine.nodes.find(n => n.id === id);
  return node ? node.el : null;
}

function findFree(items, wid, hei) {
  const c = cols();
  const r = rows();
  const occupied = [];
  for (let y = 0; y < r; y++) occupied.push(new Array(c).fill(false));
  items.forEach(it => {
    for (let y = it.y; y < it.y + it.h && y < r; y++) {
      for (let x = it.x; x < it.x + it.w && x < c; x++) occupied[y][x] = true;
    }
  });
  for (let y = 0; y <= r - hei; y++) {
    for (let x = 0; x <= c - wid; x++) {
      let ok = true;
      for (let yy = y; yy < y + hei && ok; yy++) {
        for (let xx = x; xx < x + wid; xx++) {
          if (occupied[yy][xx]) { ok = false; break; }
        }
      }
      if (ok) return { x, y };
    }
  }
  return null;
}

function layoutFrame() {
  const stage = document.querySelector('.ed-stage');
  const availW = Math.max(220, stage.clientWidth - 36);
  const availH = Math.max(180, stage.clientHeight - 36);
  const ratio = orientation === 'landscape' ? 2 : 0.5;
  let width = availW;
  let height = width / ratio;
  if (height > availH) {
    height = availH;
    width = height * ratio;
  }
  frame.style.width = Math.round(width) + 'px';
  frame.style.height = Math.round(height) + 'px';
}

function mountGrid() {
  if (grid) {
    try { grid.destroy(false); } catch (e) {}
    grid = null;
  }
  gridHost.innerHTML = '';
  layoutFrame();
  frame.classList.toggle('portrait', orientation === 'portrait');

  const cellHeight = Math.max(18, Math.floor((frame.clientHeight - 12) / rows()));
  grid = GridStack.init({
    column: cols(),
    minRow: rows(),
    maxRow: rows(),
    cellHeight,
    margin: 4,
    float: false,
    disableOneColumnMode: true,
    draggable: { handle: '.ed-drag' },
    resizable: { handles: 'all' }
  }, gridHost);

  getItems().forEach(item => {
    grid.addWidget({
      id: item.id,
      x: item.x,
      y: item.y,
      w: item.w,
      h: item.h,
      content: contentFor(item)
    });
  });

  grid.on('change', syncFromGrid);
  syncFromGrid();
  refreshSelection();
  updateHint();
}

function syncFromGrid() {
  if (!grid) return;
  const items = getItems();
  const byId = new Map(items.map(item => [item.id, item]));
  (grid.engine.nodes || []).forEach(node => {
    const item = byId.get(node.id);
    if (!item) return;
    item.x = node.x;
    item.y = node.y;
    item.w = node.w;
    item.h = node.h;
  });
  persist();
  updateSizeLabels();
  updateHint();
  updateSummary();
}

function updateSizeLabels() {
  if (!grid) return;
  getItems().forEach(item => {
    const el = nodeEl(item.id);
    if (!el) return;
    const label = el.querySelector('.ed-size');
    if (label) label.textContent = item.w + '×' + item.h;
  });
}

function refreshPreviews() {
  if (!grid) return;
  gridHost.querySelectorAll('.ed-preview').forEach(preview => {
    preview.innerHTML = renderWidget(preview.dataset.type);
  });
}

function refreshSelection() {
  if (!grid) return;
  gridHost.querySelectorAll('.ed-content').forEach(el => {
    el.classList.toggle('ed-selected', el.dataset.id === selectedId);
  });
  renderInspector();
}

function updateHint() {
  const count = getItems().length;
  hintEl.textContent = currentPage().name + ' · ' + (orientation === 'landscape' ? '12×6' : '6×12') + ' · ' + count + ' widget' + (count === 1 ? '' : 's');
}

function updateSummary() {
  const total = layout.pages.reduce((acc, page) => acc + page.landscape.length, 0);
  summaryEl.innerHTML = '<strong>' + layout.pages.length + '</strong> páginas · <strong>' + total + '</strong> widgets<br>' +
    'Grid ' + (orientation === 'landscape' ? '12×6 horizontal' : '6×12 vertical') + '<br>' +
    'Guardado automático en este navegador.';
}

function select(id) {
  selectedId = id;
  refreshSelection();
}

function renderPages() {
  pagesList.innerHTML = '';
  layout.pages.forEach((page, idx) => {
    const row = document.createElement('div');
    row.className = 'page-row' + (idx === pageIndex ? ' active' : '');

    const selectBtn = document.createElement('button');
    selectBtn.type = 'button';
    selectBtn.className = 'page-select';
    selectBtn.textContent = page.name;
    selectBtn.addEventListener('click', () => {
      pageIndex = idx;
      selectedId = null;
      renderPages();
      mountGrid();
      updateSummary();
    });

    const actions = document.createElement('div');
    actions.className = 'page-actions';

    const mk = (label, title, fn) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = label;
      b.title = title;
      b.addEventListener('click', event => { event.stopPropagation(); fn(); });
      actions.appendChild(b);
    };

    mk('↑', 'Subir', () => movePage(idx, -1));
    mk('↓', 'Bajar', () => movePage(idx, 1));
    mk('✎', 'Renombrar', () => renamePage(idx));
    mk('✕', 'Eliminar', () => deletePage(idx));

    row.appendChild(selectBtn);
    row.appendChild(actions);
    pagesList.appendChild(row);
  });
}

function movePage(idx, delta) {
  const target = idx + delta;
  if (target < 0 || target >= layout.pages.length) return;
  const [page] = layout.pages.splice(idx, 1);
  layout.pages.splice(target, 0, page);
  pageIndex = target;
  persist();
  renderPages();
  updateSummary();
}

function renamePage(idx) {
  const page = layout.pages[idx];
  const name = prompt('Nombre de la página', page.name);
  if (!name) return;
  page.name = name.trim().slice(0, 30) || page.name;
  persist();
  renderPages();
  updateHint();
}

function deletePage(idx) {
  if (layout.pages.length <= 1) {
    alert('Debe quedar al menos una página.');
    return;
  }
  if (!confirm('¿Eliminar la página "' + layout.pages[idx].name + '"?')) return;
  layout.pages.splice(idx, 1);
  if (pageIndex >= layout.pages.length) pageIndex = layout.pages.length - 1;
  selectedId = null;
  persist();
  renderPages();
  mountGrid();
  updateSummary();
}

function addPage() {
  const name = prompt('Nombre de la nueva página', 'Página ' + (layout.pages.length + 1));
  if (!name) return;
  const id = 'pagina-' + Date.now().toString(36);
  layout.pages.push({ id, name: name.trim().slice(0, 30) || 'Página', landscape: [], portrait: [] });
  pageIndex = layout.pages.length - 1;
  selectedId = null;
  persist();
  renderPages();
  mountGrid();
  updateSummary();
}

function renderPalette() {
  paletteEl.innerHTML = '';
  const groups = {};
  Object.keys(WIDGETS).forEach(type => {
    const meta = WIDGETS[type];
    if (!groups[meta.category]) groups[meta.category] = [];
    groups[meta.category].push(type);
  });

  Object.keys(groups).forEach(category => {
    const title = document.createElement('div');
    title.className = 'palette-group-title';
    title.textContent = category;
    paletteEl.appendChild(title);

    groups[category].forEach(type => {
      const meta = WIDGETS[type];
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'palette-item';
      btn.innerHTML = '<span>' + meta.label + '</span><small>' + meta.w + '×' + meta.h + '</small>';
      btn.addEventListener('click', () => addWidgetOfType(type));
      paletteEl.appendChild(btn);
    });
  });
}

function addWidgetOfType(type) {
  const meta = WIDGETS[type];
  const items = getItems();
  const wid = Math.min(meta.w, cols());
  const hei = Math.min(meta.h, rows());
  const pos = findFree(items, wid, hei);
  if (!pos) {
    alert('No hay espacio libre en esta página. Eliminá o achicá otro widget.');
    return;
  }
  const item = { id: nextWidgetId(type), type, x: pos.x, y: pos.y, w: wid, h: hei, hidden: false };
  items.push(item);
  grid.addWidget({
    id: item.id,
    x: item.x,
    y: item.y,
    w: item.w,
    h: item.h,
    content: contentFor(item)
  });
  persist();
  select(item.id);
  updateHint();
  updateSummary();
}

function renderInspector() {
  const item = getItems().find(it => it.id === selectedId);
  if (!item) {
    inspectorEl.innerHTML = '<div class="ed-empty">Ningún widget seleccionado</div>';
    return;
  }
  const meta = WIDGETS[item.type];
  const st = styleOf(item) || {};
  const fontOpts = Object.keys(FONTS).map(k =>
    '<option value="' + k + '"' + ((st.font || '') === k ? ' selected' : '') + ' style="font-family:' + (FONTS[k].css || 'inherit').replace(/"/g, "'") + '">' + FONTS[k].label + '</option>'
  ).join('');
  const sizePct = Math.round((st.size || 1) * 100);
  const alphaPct = Math.round((st.bgAlpha != null ? st.bgAlpha : 1) * 100);
  inspectorEl.innerHTML =
    '<div class="insp-title">' + meta.label + '</div>' +
    '<div class="insp-sub">' + item.type + ' · ' + (orientation === 'landscape' ? 'horizontal' : 'vertical') + '</div>' +
    '<div class="insp-row"><label>Ancho <input type="number" data-k="w" min="1" max="' + cols() + '" value="' + item.w + '" /></label></div>' +
    '<div class="insp-row"><label>Alto <input type="number" data-k="h" min="1" max="' + rows() + '" value="' + item.h + '" /></label></div>' +
    '<div class="insp-row"><label>Oculto en panel <input type="checkbox" data-k="hidden"' + (item.hidden ? ' checked' : '') + ' /></label></div>' +
    '<div class="insp-group">Estilo</div>' +
    '<div class="insp-row"><label>Tipografía <select data-s="font">' + fontOpts + '</select></label></div>' +
    '<div class="insp-row insp-col"><label>Tamaño de letra <span class="insp-val" data-v="size">' + sizePct + '%</span></label>' +
      '<input type="range" data-s="size" min="50" max="250" step="5" value="' + sizePct + '" /></div>' +
    '<div class="insp-row"><label>Color de letra <span class="insp-pair"><input type="color" data-s="color" value="' + (st.color || '#f8fafc') + '" />' +
      '<button type="button" class="insp-clear" data-clear="color" title="Usar color predeterminado"' + (st.color ? '' : ' disabled') + '>✕</button></span></label></div>' +
    '<div class="insp-row"><label>Color de fondo <span class="insp-pair"><input type="color" data-s="bg" value="' + (st.bg || '#151e30') + '" />' +
      '<button type="button" class="insp-clear" data-clear="bg" title="Usar fondo predeterminado"' + (st.bg ? '' : ' disabled') + '>✕</button></span></label></div>' +
    '<div class="insp-row insp-col"><label>Opacidad del fondo <span class="insp-val" data-v="bgAlpha">' + alphaPct + '%</span></label>' +
      '<input type="range" data-s="bgAlpha" min="0" max="100" step="5" value="' + alphaPct + '"' + (st.bg ? '' : ' disabled') + ' /></div>' +
    '<div class="insp-row insp-btns"><button type="button" class="insp-btn" data-act="style-all">Aplicar estilo a toda la página</button>' +
      '<button type="button" class="insp-btn" data-act="style-reset">Quitar estilo</button></div>' +
    '<div class="insp-row"><button type="button" class="insp-delete">Eliminar widget</button></div>';

  inspectorEl.querySelectorAll('[data-s]').forEach(input => {
    const key = input.dataset.s;
    const handler = () => {
      if (key === 'font') setStyle(item, { font: input.value });
      if (key === 'size') {
        setStyle(item, { size: parseInt(input.value, 10) / 100 });
        inspectorEl.querySelector('[data-v="size"]').textContent = input.value + '%';
      }
      if (key === 'color') {
        setStyle(item, { color: input.value });
        inspectorEl.querySelector('[data-clear="color"]').disabled = false;
      }
      if (key === 'bg') {
        const alpha = inspectorEl.querySelector('[data-s="bgAlpha"]');
        setStyle(item, { bg: input.value, bgAlpha: parseInt(alpha.value, 10) / 100 });
        alpha.disabled = false;
        inspectorEl.querySelector('[data-clear="bg"]').disabled = false;
      }
      if (key === 'bgAlpha') {
        setStyle(item, { bgAlpha: parseInt(input.value, 10) / 100 });
        inspectorEl.querySelector('[data-v="bgAlpha"]').textContent = input.value + '%';
      }
    };
    input.addEventListener('input', handler);
    if (input.tagName === 'SELECT') input.addEventListener('change', handler);
  });

  inspectorEl.querySelectorAll('[data-clear]').forEach(btn => {
    btn.addEventListener('click', () => {
      const key = btn.dataset.clear;
      setStyle(item, key === 'bg' ? { bg: '', bgAlpha: 1 } : { [key]: '' });
      renderInspector();
    });
  });

  inspectorEl.querySelector('[data-act="style-reset"]').addEventListener('click', () => {
    twinItems(item.id).concat([item]).forEach(it => { delete it.style; });
    setStyle(item, {});
    renderInspector();
  });

  inspectorEl.querySelector('[data-act="style-all"]').addEventListener('click', () => {
    const style = styleOf(item);
    const page = currentPage();
    page.landscape.concat(page.portrait).forEach(it => {
      if (style) it.style = Object.assign({}, style);
      else delete it.style;
    });
    gridHost.querySelectorAll('.ed-preview').forEach(preview => applyWidgetStyle(preview, style));
    persist();
  });

  inspectorEl.querySelectorAll('input[data-k]').forEach(input => {
    input.addEventListener('change', () => {
      const key = input.dataset.k;
      const el = nodeEl(item.id);
      if (key === 'hidden') {
        item.hidden = input.checked;
        const content = el && el.querySelector('.ed-content');
        if (content) content.classList.toggle('is-hidden', item.hidden);
      } else {
        let value = parseInt(input.value, 10);
        const max = key === 'w' ? cols() : rows();
        if (!isFinite(value)) value = item[key];
        value = Math.max(1, Math.min(max, value));
        input.value = value;
        item[key] = value;
        if (el) grid.update(el, { w: item.w, h: item.h });
        syncFromGrid();
      }
      persist();
      refreshSelection();
    });
  });

  inspectorEl.querySelector('.insp-delete').addEventListener('click', () => removeSelected());
}

function removeSelected() {
  const items = getItems();
  const idx = items.findIndex(it => it.id === selectedId);
  if (idx < 0) return;
  const el = nodeEl(selectedId);
  items.splice(idx, 1);
  if (el) grid.removeWidget(el, true);
  selectedId = null;
  persist();
  refreshSelection();
  updateHint();
  updateSummary();
}

function updateAppearanceInputs() {
  const a = layout.appearance;
  document.getElementById('ap-gap').value = a.gap;
  document.getElementById('ap-radius').value = a.radius;
  document.getElementById('ap-font').value = a.fontScale;
  document.getElementById('ap-accent').value = a.accent;
  applyAppearance(document.documentElement, a);
}

function bindAppearance() {
  const map = [
    ['ap-gap', 'gap', parseFloat],
    ['ap-radius', 'radius', parseFloat],
    ['ap-font', 'fontScale', parseFloat]
  ];
  map.forEach(([id, key, parse]) => {
    document.getElementById(id).addEventListener('input', event => {
      layout.appearance[key] = parse(event.target.value);
      applyAppearance(document.documentElement, layout.appearance);
      persist();
    });
  });
  document.getElementById('ap-accent').addEventListener('input', event => {
    layout.appearance.accent = event.target.value;
    applyAppearance(document.documentElement, layout.appearance);
    persist();
  });
}

function bindOrientation() {
  document.querySelectorAll('#orientation-seg button').forEach(btn => {
    btn.addEventListener('click', () => {
      if (btn.dataset.orient === orientation) return;
      orientation = btn.dataset.orient;
      document.querySelectorAll('#orientation-seg button').forEach(b => b.classList.toggle('active', b === btn));
      selectedId = null;
      mountGrid();
      updateSummary();
    });
  });
}

function openPreview() {
  const stage = document.querySelector('.preview-stage');
  const previewFrame = document.getElementById('preview-frame');
  const availW = Math.max(220, stage.clientWidth - 32);
  const availH = Math.max(180, stage.clientHeight - 32);
  const ratio = orientation === 'landscape' ? 2 : 0.5;
  let width = availW;
  let height = width / ratio;
  if (height > availH) {
    height = availH;
    width = height * ratio;
  }
  previewFrame.style.width = Math.round(width) + 'px';
  previewFrame.style.height = Math.round(height) + 'px';

  applyAppearance(document.documentElement, layout.appearance);
  const built = buildPage(currentPage(), orientation, layout.appearance);
  previewFrame.innerHTML = '';
  previewFrame.appendChild(built.el);
  paintPage(built);
  document.getElementById('preview-title').textContent = currentPage().name + ' · ' + (orientation === 'landscape' ? 'Horizontal' : 'Vertical');
  previewModal.classList.add('open');
}

function closePreview() {
  previewModal.classList.remove('open');
}

document.getElementById('btn-preview').addEventListener('click', openPreview);
document.getElementById('btn-preview-close').addEventListener('click', closePreview);
previewModal.addEventListener('click', event => {
  if (event.target === previewModal) closePreview();
});

document.getElementById('btn-export').addEventListener('click', () => {
  downloadLayout(layout, 'panel-layout.json');
});

document.getElementById('btn-import').addEventListener('click', () => fileInput.click());

fileInput.addEventListener('change', async () => {
  if (!fileInput.files || !fileInput.files[0]) return;
  try {
    const next = await readLayoutFile(fileInput.files[0]);
    if (!next) throw new Error('inválido');
    layout = next;
    pageIndex = 0;
    selectedId = null;
    persist();
    updateAppearanceInputs();
    renderPages();
    mountGrid();
    updateSummary();
  } catch (e) {
    alert('El archivo de layout no es válido.');
  }
  fileInput.value = '';
});

document.getElementById('btn-reset').addEventListener('click', () => {
  if (!confirm('¿Restaurar el diseño por defecto?')) return;
  layout = defaultLayout();
  pageIndex = 0;
  selectedId = null;
  persist();
  updateAppearanceInputs();
  renderPages();
  mountGrid();
  updateSummary();
});

document.getElementById('btn-add-page').addEventListener('click', addPage);

gridHost.addEventListener('click', event => {
  const content = event.target.closest('.ed-content');
  if (!content) {
    selectedId = null;
    refreshSelection();
    return;
  }
  select(content.dataset.id);
});

let resizeRaf = null;
window.addEventListener('resize', () => {
  if (resizeRaf) cancelAnimationFrame(resizeRaf);
  resizeRaf = requestAnimationFrame(() => {
    if (!grid) return;
    layoutFrame();
    const next = Math.max(18, Math.floor((frame.clientHeight - 12) / rows()));
    grid.cellHeight(next);
    grid.onResize();
  });
});

renderPalette();
renderPages();
updateAppearanceInputs();
bindAppearance();
bindOrientation();
mountGrid();
updateSummary();

initData();
subscribe(() => {
  refreshPreviews();
  if (previewModal.classList.contains('open')) {
    const previewFrame = document.getElementById('preview-frame');
    const pageEl = previewFrame.querySelector('.panel-page');
    if (pageEl) {
      const built = buildPage(currentPage(), orientation, layout.appearance);
      previewFrame.innerHTML = '';
      previewFrame.appendChild(built.el);
      paintPage(built);
    }
  }
});
