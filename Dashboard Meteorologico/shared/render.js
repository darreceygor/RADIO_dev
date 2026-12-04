import { resolveGrid, FONTS } from './layout.js';
import { renderWidget } from './widgets.js';

export const LIVE_TYPES = new Set(['clockLocal', 'clockUtc', 'nextPass']);

function hexToRgba(hex, alpha) {
  const n = parseInt(hex.slice(1), 16);
  return 'rgba(' + ((n >> 16) & 255) + ', ' + ((n >> 8) & 255) + ', ' + (n & 255) + ', ' + alpha + ')';
}

export function widgetStyleVars(style) {
  const vars = {};
  let colored = false;
  if (style) {
    if (style.font && FONTS[style.font] && FONTS[style.font].css) vars['--w-font'] = FONTS[style.font].css;
    if (style.size && style.size !== 1) vars['--w-scale'] = String(style.size);
    if (style.color) { vars['--w-color'] = style.color; colored = true; }
    if (style.bg) vars['--w-bg'] = hexToRgba(style.bg, style.bgAlpha != null ? style.bgAlpha : 1);
  }
  return { vars, colored };
}

export function applyWidgetStyle(el, style) {
  ['--w-font', '--w-scale', '--w-color', '--w-bg'].forEach(k => el.style.removeProperty(k));
  const { vars, colored } = widgetStyleVars(style);
  Object.keys(vars).forEach(k => el.style.setProperty(k, vars[k]));
  el.classList.toggle('w-colored', colored);
}

export function widgetStyleAttr(style) {
  const { vars, colored } = widgetStyleVars(style);
  const css = Object.keys(vars).map(k => k + ':' + vars[k].replace(/"/g, "'")).join(';');
  return { style: css, cls: colored ? ' w-colored' : '' };
}

export function buildPage(page, orientation, appearance) {
  const resolved = resolveGrid(page, orientation);
  const el = document.createElement('section');
  el.className = 'panel-page';
  el.dataset.pageId = page.id;
  el.style.gridTemplateColumns = 'repeat(' + resolved.cols + ', minmax(0, 1fr))';
  el.style.gridTemplateRows = 'repeat(' + resolved.rows + ', minmax(0, 1fr))';
  el.style.gap = appearance.gap + 'px';

  const widgets = [];
  resolved.items.forEach(item => {
    if (item.hidden) return;
    const node = document.createElement('div');
    node.className = 'widget';
    node.dataset.id = item.id;
    node.dataset.type = item.type;
    node.style.gridColumn = (item.x + 1) + ' / span ' + item.w;
    node.style.gridRow = (item.y + 1) + ' / span ' + item.h;
    node.style.borderRadius = appearance.radius + 'px';
    applyWidgetStyle(node, item.style);
    widgets.push({ item, node });
    el.appendChild(node);
  });

  return { el, widgets, page, orientation };
}

export function paintPage(built, filter) {
  built.widgets.forEach(({ item, node }) => {
    if (filter && !filter(item.type)) return;
    node.innerHTML = renderWidget(item.type);
  });
}

export function paintLive(built) {
  paintPage(built, type => LIVE_TYPES.has(type));
}

export function applyAppearance(root, appearance) {
  root.style.setProperty('--panel-gap', appearance.gap + 'px');
  root.style.setProperty('--panel-radius', appearance.radius + 'px');
  root.style.setProperty('--font-scale', appearance.fontScale);
  root.style.setProperty('--accent-panel', appearance.accent);
}
