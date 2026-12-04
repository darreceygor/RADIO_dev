import {
  state, tempLabel, windValue, windUnitLabel, degToCardinal, weatherEmoji,
  formatTime, formatDate, xrayColor, kColor, geomagDesc, getBands, badgeLabel,
  aIndexFromKp, isDaytime
} from './data.js';

function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  })[c]);
}

function head(label, tag) {
  return '<div class="w-head"><span>' + label + '</span>' + (tag ? '<span class="w-tag">' + tag + '</span>' : '') + '</div>';
}

function pad2(n) {
  return String(n).padStart(2, '0');
}

function countdown(pass) {
  if (!pass) return null;
  const diff = pass.startTime.getTime() - Date.now();
  if (diff > 0) {
    const total = Math.floor(diff / 1000);
    return pad2(Math.floor(total / 3600)) + ':' + pad2(Math.floor((total % 3600) / 60)) + ':' + pad2(total % 60);
  }
  if (diff > -pass.durationMs) return '¡EN PASE!';
  return '00:00:00';
}

const PASS_COLS = ['Satélite', 'Inicio', 'Dur.', 'Máx', 'Ruta', 'Frecuencia'];

export const WIDGETS = {
  clockLocal: {
    label: 'Reloj local', category: 'Tiempo', w: 3, h: 2, minW: 2, minH: 1,
    render() {
      const now = new Date();
      return '<div class="w-inner w-clock">' + head('HORA LOCAL') +
        '<div class="w-big">' + esc(now.toLocaleTimeString('es-AR', { hour12: !state.config.clock24 })) + '</div>' +
        '<div class="w-sub">' + esc(formatDate(now)) + '</div></div>';
    }
  },
  clockUtc: {
    label: 'Reloj UTC', category: 'Tiempo', w: 3, h: 2, minW: 2, minH: 1,
    render() {
      const now = new Date();
      return '<div class="w-inner w-clock">' + head('HORA UTC') +
        '<div class="w-big">' + esc(now.toLocaleTimeString('en-GB', { timeZone: 'UTC', hour12: !state.config.clock24 })) + '</div>' +
        '<div class="w-sub">' + esc(now.toLocaleDateString('en-GB', { timeZone: 'UTC', weekday: 'short', day: '2-digit', month: '2-digit' }).toUpperCase()) + '</div></div>';
    }
  },
  temp: {
    label: 'Temperatura', category: 'Clima', w: 4, h: 2, minW: 2, minH: 1,
    render() {
      const w = state.weather;
      const cur = w && w.current;
      const code = w && w.daily && w.daily.weather_code ? w.daily.weather_code[0] : (cur ? cur.weather_code : null);
      const emoji = code != null ? weatherEmoji(code) : '';
      return '<div class="w-inner">' + head('TEMPERATURA', state.config.name) +
        (cur
          ? '<div class="w-temp-row"><div class="w-temp-ico">' + emoji + '</div><div class="w-temp-val">' + tempLabel(cur.temperature_2m) + '</div></div>' +
            '<div class="w-sub">ST ' + tempLabel(cur.apparent_temperature) + ' · ' + (cur.relative_humidity_2m != null ? cur.relative_humidity_2m + '% HR' : '--') + '</div>'
          : '<div class="w-empty">Sin datos</div>') +
        '</div>';
    }
  },
  humidity: {
    label: 'Humedad', category: 'Clima', w: 2, h: 1, minW: 1, minH: 1,
    render() {
      const cur = state.weather && state.weather.current;
      return '<div class="w-inner">' + head('HUMEDAD') +
        '<div class="w-big">' + (cur && cur.relative_humidity_2m != null ? cur.relative_humidity_2m + '<span class="w-unit">%</span>' : '--') + '</div></div>';
    }
  },
  wind: {
    label: 'Viento', category: 'Clima', w: 2, h: 1, minW: 1, minH: 1,
    render() {
      const cur = state.weather && state.weather.current;
      if (!cur) return '<div class="w-inner">' + head('VIENTO') + '<div class="w-big">--</div></div>';
      const speed = Math.round(windValue(cur.wind_speed_10m));
      const deg = cur.wind_direction_10m;
      return '<div class="w-inner">' + head('VIENTO') +
        '<div class="w-wind-row"><span class="w-arrow" style="transform:rotate(' + (deg + 180) + 'deg)">↑</span>' +
        '<span class="w-big">' + speed + '<span class="w-unit"> ' + windUnitLabel() + '</span></span></div>' +
        '<div class="w-sub">' + degToCardinal(deg) + ' (' + deg + '°)</div></div>';
    }
  },
  rain: {
    label: 'Lluvia', category: 'Clima', w: 2, h: 1, minW: 1, minH: 1,
    render() {
      const w = state.weather;
      const rain = w && w.daily && w.daily.precipitation_sum && w.daily.precipitation_sum[0] != null ? w.daily.precipitation_sum[0] : 0;
      return '<div class="w-inner">' + head('LLUVIA HOY') +
        '<div class="w-big">' + rain.toFixed(1) + '<span class="w-unit"> mm</span></div></div>';
    }
  },
  sun: {
    label: 'Sol', category: 'Clima', w: 2, h: 1, minW: 1, minH: 1,
    render() {
      const s = state.sunTimes;
      const day = isDaytime();
      return '<div class="w-inner">' + head('SOL', day ? 'DÍA' : 'NOCHE') +
        '<div class="w-sun-row"><span>↑ ' + (s.sunriseRaw || '--') + '</span><span>↓ ' + (s.sunsetRaw || '--') + '</span></div></div>';
    }
  },
  forecast: {
    label: 'Pronóstico 7 días', category: 'Clima', w: 6, h: 2, minW: 3, minH: 2,
    render() {
      const daily = state.weather && state.weather.daily;
      if (!daily || !daily.time) return '<div class="w-inner">' + head('PRONÓSTICO 7 DÍAS') + '<div class="w-empty">Sin datos</div></div>';
      const count = Math.min(daily.time.length, 7);
      let cells = '';
      for (let i = 0; i < count; i++) {
        const dayDate = new Date(daily.time[i] + 'T12:00:00');
        const wd = dayDate.toLocaleDateString('es-AR', { weekday: 'short' }).replace('.', '');
        const maxT = daily.temperature_2m_max ? daily.temperature_2m_max[i] : null;
        const minT = daily.temperature_2m_min ? daily.temperature_2m_min[i] : null;
        const pp = daily.precipitation_probability_max ? daily.precipitation_probability_max[i] : null;
        cells += '<div class="fc-day">' +
          '<div class="fc-wd">' + (i === 0 ? 'HOY' : esc(wd.toUpperCase())) + '</div>' +
          '<div class="fc-ic">' + weatherEmoji(daily.weather_code ? daily.weather_code[i] : null) + '</div>' +
          '<div class="fc-t"><span class="fc-max">' + tempLabel(maxT) + '</span><span class="fc-min">' + tempLabel(minT) + '</span></div>' +
          (pp != null ? '<div class="fc-pp">' + pp + '%</div>' : '') +
          '</div>';
      }
      return '<div class="w-inner">' + head('PRONÓSTICO 7 DÍAS') + '<div class="w-forecast">' + cells + '</div></div>';
    }
  },
  nextPass: {
    label: 'Próximo pase', category: 'Satélites', w: 4, h: 3, minW: 2, minH: 2,
    render() {
      const p = state.passes[0];
      if (!p) {
        return '<div class="w-inner">' + head('PRÓXIMO PASE') +
          '<div class="w-empty">Sin pases &gt; 10° en 24 h</div>' +
          '<div class="w-tag">' + esc(state.tleStatus) + '</div></div>';
      }
      const cd = countdown(p);
      const inPass = cd === '¡EN PASE!';
      return '<div class="w-inner">' + head('PRÓXIMO PASE', esc(state.tleStatus)) +
        '<div class="w-pass-name">' + esc(p.name) + '</div>' +
        '<div class="w-countdown' + (inPass ? ' live' : '') + '">' + cd + '</div>' +
        '<div class="w-pass-meta">' +
          '<span>Inicio <strong>' + esc(formatTime(p.startTime)) + '</strong></span>' +
          '<span>Máx <strong>' + p.maxEl + '°</strong></span>' +
          '<span>Dur. <strong>' + esc(p.durationStr) + '</strong></span>' +
        '</div>' +
        '<div class="w-sub">' + esc(p.path) + ' · ' + esc(p.freq) + '</div></div>';
    }
  },
  passTable: {
    label: 'Tabla de pases', category: 'Satélites', w: 8, h: 4, minW: 3, minH: 2,
    render() {
      let rows = '';
      if (!state.passes.length) {
        rows = '<tr><td colspan="6" class="w-empty">Sin pases calculados &gt; 10° en 24 h.</td></tr>';
      } else {
        state.passes.slice(0, 12).forEach((p, idx) => {
          rows += '<tr' + (idx === 0 ? ' class="active-row"' : '') + '>' +
            '<td><strong>' + esc(p.name) + '</strong></td>' +
            '<td>' + esc(formatTime(p.startTime)) + '</td>' +
            '<td>' + esc(p.durationStr) + '</td>' +
            '<td><span class="badge-el">' + p.maxEl + '°</span></td>' +
            '<td>' + esc(p.path) + '</td>' +
            '<td class="w-freq">' + esc(p.freq) + '</td></tr>';
        });
      }
      return '<div class="w-inner">' + head('PASES PRÓXIMAS 24 H', esc(state.tleStatus)) +
        '<div class="w-table-wrap"><table class="w-table"><thead><tr>' +
        PASS_COLS.map(c => '<th>' + c + '</th>').join('') +
        '</tr></thead><tbody>' + rows + '</tbody></table></div></div>';
    }
  },
  hfIndices: {
    label: 'Índices HF', category: 'HF', w: 4, h: 3, minW: 2, minH: 2,
    render() {
      const hf = state.hf;
      const a = hf.kIndex != null ? aIndexFromKp(hf.kIndex) : '--';
      const geo = geomagDesc(hf.kIndex);
      const cells = [
        { l: 'FLUJO SOLAR', v: hf.sfi != null ? hf.sfi : '--' },
        { l: 'MANCHAS SOLARES', v: hf.sn != null ? hf.sn : '--' },
        { l: 'ÍNDICE K', v: hf.kIndex != null ? hf.kIndex : '--', color: kColor(hf.kIndex) },
        { l: 'ÍNDICE A', v: a },
        { l: 'RAYOS X', v: hf.xray || '--', color: xrayColor(hf.xray) },
        { l: 'VIENTO SOLAR', v: hf.windSpeed != null ? hf.windSpeed : '--', unit: 'km/s' }
      ];
      let html = '';
      cells.forEach(c => {
        html += '<div class="w-metric"><div class="w-metric-l">' + c.l + '</div>' +
          '<div class="w-metric-v"' + (c.color ? ' style="color:' + c.color + '"' : '') + '>' + c.v +
          (c.unit ? '<span class="w-unit"> ' + c.unit + '</span>' : '') + '</div></div>';
      });
      return '<div class="w-inner">' + head('ÍNDICES DE PROPAGACIÓN HF', hf.updated ? esc(formatTime(new Date(hf.updated))) : 'sin datos') +
        '<div class="w-metrics">' + html + '</div>' +
        '<div class="w-sub" style="color:' + geo.color + '">' + geo.text +
        (hf.imfBz != null ? ' · Bz ' + hf.imfBz + ' nT' : '') + '</div></div>';
    }
  },
  hfBands: {
    label: 'Bandas HF', category: 'HF', w: 8, h: 4, minW: 3, minH: 2,
    render() {
      const bands = getBands();
      let rows = '';
      bands.forEach(b => {
        rows += '<tr><td>' + b.name + '</td>' +
          '<td class="w-muted">' + b.freq + '</td>' +
          '<td><span class="cond-badge cond-' + b.day + '">' + badgeLabel(b.day) + '</span></td>' +
          '<td><span class="cond-badge cond-' + b.night + '">' + badgeLabel(b.night) + '</span></td>' +
          '<td class="w-muted w-tip">' + esc(b.tip) + '</td></tr>';
      });
      const day = isDaytime();
      return '<div class="w-inner">' + head('PROPAGACIÓN HF', day ? 'DÍA' : 'NOCHE') +
        '<div class="w-table-wrap"><table class="w-table"><thead><tr><th>Banda</th><th>Freq</th><th>Día</th><th>Noche</th><th>Nota</th></tr></thead>' +
        '<tbody>' + rows + '</tbody></table></div></div>';
    }
  },
  equipment: {
    label: 'Equipo / Sistema', category: 'Sistema', w: 4, h: 2, minW: 2, minH: 1,
    render() {
      const sys = state.sys;
      const cores = sys.cores || '?';
      let ram;
      if (sys.ramUsed != null) ram = sys.ramUsed + '<span class="w-unit"> MB</span>';
      else ram = sys.ramTotal ? sys.ramTotal + '<span class="w-unit"> GB</span>' : 'N/D';
      const bat = sys.battery != null ? sys.battery + '%' + (sys.charging ? ' · cargando' : '') : 'N/D';
      const net = state.online ? 'EN LÍNEA' : 'SIN CONEXIÓN';
      return '<div class="w-inner">' + head('EQUIPO', 'v1') +
        '<div class="w-sys">' +
          '<div class="w-sys-cell"><div class="w-metric-l">CPU</div><div class="w-sys-v">~' + sys.cpuLoad + '%</div><div class="w-sys-s">' + cores + ' núcleos</div></div>' +
          '<div class="w-sys-cell"><div class="w-metric-l">RAM</div><div class="w-sys-v">' + ram + '</div><div class="w-sys-s">' + (sys.ramTotal ? sys.ramTotal + ' GB total' : 'N/D') + '</div></div>' +
          '<div class="w-sys-cell"><div class="w-metric-l">BAT</div><div class="w-sys-v' + (sys.battery != null && sys.battery < 20 && !sys.charging ? ' batt-low' : '') + '">' + bat + '</div><div class="w-sys-s">' + state.config.name + '</div></div>' +
        '</div>' +
        '<div class="w-net ' + (state.online ? 'online' : 'offline') + '">' + net + '</div></div>';
    }
  }
};

export const WIDGET_LIST = Object.keys(WIDGETS);

export function widgetMeta(type) {
  return WIDGETS[type] || null;
}

export function renderWidget(type) {
  const w = WIDGETS[type];
  if (!w) return '<div class="w-inner"><div class="w-empty">Widget desconocido</div></div>';
  try {
    return w.render(state);
  } catch (e) {
    return '<div class="w-inner"><div class="w-empty">Error al renderizar</div></div>';
  }
}
