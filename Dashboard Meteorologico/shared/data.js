const STORAGE_KEY = 'meteo_horiz_config';
const TLE_CACHE_KEY = 'meteo_tle_cache';
const SOLAR_CACHE_KEY = 'meteo_solar_cache';

export const DEFAULT_CONFIG = {
  name: 'ESTACIÓN LOCAL',
  lat: -36.9,
  lon: -60.32,
  altMeters: 180,
  refreshMinutes: 10,
  tempUnit: 'C',
  windUnit: 'kmh',
  clock24: true
};

export const SAT_TARGETS = [
  { norad: 25544, name: 'ISS (ZARYA)', freq: '145.800 MHz (FM / APRS)', fb: { tle1: '1 25544U 98067A   24080.52924769  .00014763  00000+0  26656-3 0  9997', tle2: '2 25544  51.6416 114.9317 0005470 118.8475  20.4796 15.49865181444655' } },
  { norad: 33591, name: 'NOAA 19', freq: '137.100 MHz (APT Meteo)', fb: { tle1: '1 33591U 09005A   24080.49089728  .00000109  00000+0  97401-4 0  9998', tle2: '2 33591  99.1923  81.5644 0013998 190.5891 169.5085 14.12457812779778' } },
  { norad: 28654, name: 'NOAA 18', freq: '137.9125 MHz (APT Meteo)', fb: { tle1: '1 28654U 05018A   24080.51245814  .00000142  00000+0  11717-3 0  9995', tle2: '2 28654  99.0436 122.1244 0014467  54.6732 305.5898 14.12658184970425' } },
  { norad: 27607, name: 'SO-50 (SaudiSat)', freq: '145.850 Rx / 436.795 Tx', fb: { tle1: '1 27607U 02058C   24080.47285197  .00000961  00000+0  18237-3 0  9998', tle2: '2 27607  64.5562 291.6882 0081822 253.9452 105.0215 14.75704147141512' } },
  { norad: 43017, name: 'AO-91 (RadFxSat)', freq: '145.960 Rx / 435.250 Tx', fb: { tle1: '1 43017U 17073E   24080.51860822  .00003014  00000+0  20456-3 0  9990', tle2: '2 43017  97.6896 160.7788 0244799 157.0754 204.6063 14.82565158342416' } }
];

export const WMO_ICON = {
  0: '☀️', 1: '🌤️', 2: '⛅', 3: '☁️', 45: '🌫️', 48: '🌫️',
  51: '🌦️', 53: '🌦️', 55: '🌧️', 56: '🌧️', 57: '🌧️',
  61: '🌧️', 63: '🌧️', 65: '🌧️', 66: '🌧️', 67: '🌧️',
  71: '🌨️', 73: '🌨️', 75: '❄️', 77: '❄️',
  80: '🌦️', 81: '🌧️', 82: '⛈️', 85: '🌨️', 86: '🌨️',
  95: '⛈️', 96: '⛈️', 99: '⛈️'
};

const A_FROM_KP = [0, 3, 7, 15, 27, 48, 80, 140, 240, 400];

function loadConfig() {
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
    return Object.assign({}, DEFAULT_CONFIG, raw || {});
  } catch (e) {
    return Object.assign({}, DEFAULT_CONFIG);
  }
}

function loadSolarCache() {
  const base = { sfi: null, sn: null, kIndex: null, xray: null, windSpeed: null, imfBt: null, imfBz: null, updated: null };
  try {
    const cached = JSON.parse(localStorage.getItem(SOLAR_CACHE_KEY) || 'null');
    if (cached) Object.assign(base, cached);
  } catch (e) {}
  return base;
}

export const state = {
  config: loadConfig(),
  weather: null,
  weatherStatus: 'Sin datos',
  hf: loadSolarCache(),
  passes: [],
  tleStatus: 'TLE: cargando...',
  sunTimes: { sunrise: null, sunset: null },
  sys: { battery: null, charging: false, cpuLoad: 0, fps: 0, ramUsed: null, ramTotal: null, cores: navigator.hardwareConcurrency || null },
  online: navigator.onLine
};

const listeners = new Set();

export function subscribe(fn) {
  listeners.add(fn);
  fn(state);
  return () => listeners.delete(fn);
}

function emit() {
  listeners.forEach(fn => {
    try { fn(state); } catch (e) {}
  });
}

export function degToCardinal(deg) {
  if (deg == null || !isFinite(deg)) return '--';
  const d = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSO', 'SO', 'OSO', 'O', 'ONO', 'NO', 'NNO'];
  return d[Math.round(deg / 22.5) % 16];
}

export async function fetchWithTimeout(url, ms) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms || 9000);
  try {
    return await fetch(url, { signal: controller.signal, cache: 'no-store' });
  } finally {
    clearTimeout(timer);
  }
}

async function fetchJSON(url, ms) {
  const res = await fetchWithTimeout(url, ms);
  if (!res.ok) throw new Error('HTTP ' + res.status);
  return res.json();
}

export function tempValue(c) {
  return state.config.tempUnit === 'F' ? c * 9 / 5 + 32 : c;
}

export function tempLabel(c) {
  if (c == null || !isFinite(c)) return '--';
  return Math.round(tempValue(c)) + '°' + state.config.tempUnit;
}

export function windValue(kmh) {
  return state.config.windUnit === 'mph' ? kmh * 0.621371 : kmh;
}

export function windUnitLabel() {
  return state.config.windUnit === 'mph' ? 'mph' : 'km/h';
}

export function weatherEmoji(code) {
  return WMO_ICON[code] || '🌡️';
}

export function isDaytime() {
  const now = new Date();
  const mins = now.getHours() * 60 + now.getMinutes();
  const s = state.sunTimes;
  if (s.sunrise != null && s.sunset != null) return mins >= s.sunrise && mins < s.sunset;
  return mins >= 360 && mins < 1170;
}

export function formatTime(date, opts) {
  return date.toLocaleTimeString('es-AR', Object.assign({ hour12: !state.config.clock24 }, opts || {}));
}

export function formatDate(date, opts) {
  return date.toLocaleDateString('es-AR', Object.assign({ weekday: 'short', day: '2-digit', month: '2-digit' }, opts || {})).toUpperCase();
}

export function classifyXray(flux) {
  if (flux < 1e-7) return 'A' + (flux * 1e8).toFixed(1);
  if (flux < 1e-6) return 'B' + (flux * 1e7).toFixed(1);
  if (flux < 1e-5) return 'C' + (flux * 1e6).toFixed(1);
  if (flux < 1e-4) return 'M' + (flux * 1e5).toFixed(1);
  return 'X' + (flux * 1e4).toFixed(1);
}

export function xrayColor(xray) {
  if (!xray) return 'var(--text-muted)';
  const c = xray.charAt(0);
  if (c === 'X') return 'var(--badge-poor)';
  if (c === 'M') return '#f97316';
  if (c === 'C') return 'var(--accent-utc)';
  if (c === 'B') return 'var(--accent-local)';
  return 'var(--text-muted)';
}

export function kColor(k) {
  if (k == null) return 'var(--text-muted)';
  if (k <= 2) return 'var(--badge-good)';
  if (k <= 4) return 'var(--badge-fair)';
  return 'var(--badge-poor)';
}

export function geomagDesc(k) {
  if (k == null) return { text: 'SIN DATOS', color: 'var(--text-muted)' };
  if (k <= 2) return { text: 'QUIETO', color: 'var(--accent-temp)' };
  if (k === 3) return { text: 'INESTABLE', color: 'var(--accent-utc)' };
  if (k === 4) return { text: 'ACTIVO', color: 'var(--accent-sat)' };
  return { text: 'TORMENTA G' + Math.min(k - 4, 5), color: 'var(--badge-poor)' };
}

export function getBands() {
  const hf = state.hf;
  const sfi = hf.sfi != null ? hf.sfi : 100;
  const k = hf.kIndex != null ? hf.kIndex : 2;
  const bands = [
    { name: '80m', freq: '3.5 MHz', day: 'poor', night: 'good', tip: 'DX nocturno / NVIS diurno' },
    { name: '40m', freq: '7.0 MHz', day: 'fair', night: 'good', tip: 'Excelente de noche' },
    { name: '30m', freq: '10.1 MHz', day: k > 3 ? 'fair' : 'good', night: 'good', tip: 'CW / FT8 continuo' },
    { name: '20m', freq: '14.0 MHz', day: 'good', night: sfi > 120 ? 'good' : 'fair', tip: 'Banda DX de referencia' },
    { name: '17m', freq: '18.1 MHz', day: sfi > 100 ? 'good' : 'fair', night: 'poor', tip: 'Aperturas diurnas' },
    { name: '15m', freq: '21.0 MHz', day: sfi > 110 ? 'good' : 'fair', night: 'poor', tip: 'Abierta con SFI > 110' },
    { name: '12m', freq: '24.9 MHz', day: sfi > 130 ? 'good' : 'poor', night: 'poor', tip: 'Intercontinental con sol alto' },
    { name: '10m', freq: '28.0 MHz', day: sfi > 140 ? 'good' : 'fair', night: 'poor', tip: 'Máximos de ciclo solar' }
  ];
  if (k >= 4) {
    bands.forEach(b => {
      if (b.day === 'good') b.day = 'fair';
      if (b.night === 'good') b.night = 'fair';
    });
  }
  return bands;
}

export function badgeLabel(v) {
  return v === 'good' ? 'Buena' : v === 'fair' ? 'Regular' : 'Pobre';
}

function parseTimeToMinutes(hhmm) {
  if (!hhmm) return null;
  const parts = hhmm.split(':');
  const h = parseInt(parts[0], 10);
  const m = parseInt(parts[1], 10);
  if (!isFinite(h) || !isFinite(m)) return null;
  return h * 60 + m;
}

async function fetchWeather() {
  const c = state.config;
  state.weatherStatus = 'Sincronizando clima...';
  emit();
  const url = 'https://api.open-meteo.com/v1/forecast?latitude=' + c.lat + '&longitude=' + c.lon +
    '&current=temperature_2m,relative_humidity_2m,apparent_temperature,precipitation,wind_speed_10m,wind_direction_10m' +
    '&daily=sunrise,sunset,precipitation_sum,temperature_2m_max,temperature_2m_min,weather_code,precipitation_probability_max' +
    '&timezone=auto&forecast_days=7';
  try {
    const data = await (await fetchWithTimeout(url, 12000)).json();
    if (!data.current) throw new Error('sin datos');
    state.weather = data;
    const sunriseRaw = data.daily.sunrise[0].split('T')[1];
    const sunsetRaw = data.daily.sunset[0].split('T')[1];
    state.sunTimes.sunrise = parseTimeToMinutes(sunriseRaw);
    state.sunTimes.sunset = parseTimeToMinutes(sunsetRaw);
    state.sunTimes.sunriseRaw = sunriseRaw;
    state.sunTimes.sunsetRaw = sunsetRaw;
    state.weatherStatus = 'Actualizado: ' + formatTime(new Date());
  } catch (e) {
    state.weatherStatus = 'Sin conexión o error Open-Meteo';
  }
  emit();
}

function parseTLEs(text) {
  const lines = text.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
  const map = {};
  for (let i = 0; i < lines.length; i++) {
    if (lines[i].charAt(0) === '1' && lines[i + 1] && lines[i + 1].charAt(0) === '2') {
      const norad = parseInt(lines[i].substring(2, 7), 10);
      if (isFinite(norad)) map[norad] = { tle1: lines[i], tle2: lines[i + 1] };
      i++;
    }
  }
  return map;
}

function tleEpochAgeDays(tle1) {
  try {
    const yy = parseInt(tle1.substring(18, 20), 10);
    const doy = parseFloat(tle1.substring(20, 32));
    const year = yy >= 57 ? 1900 + yy : 2000 + yy;
    const epoch = Date.UTC(year, 0, 1) + (doy - 1) * 86400000;
    return Math.max(0, (Date.now() - epoch) / 86400000);
  } catch (e) {
    return 0;
  }
}

async function fetchTLEs() {
  let merged = {};
  const results = await Promise.all(SAT_TARGETS.map(async target => {
    try {
      const res = await fetchWithTimeout('https://celestrak.org/NORAD/elements/gp.php?CATNR=' + target.norad + '&FORMAT=TLE', 9000);
      const parsed = parseTLEs(await res.text());
      return parsed[target.norad] || null;
    } catch (e) {
      return null;
    }
  }));

  results.forEach((tle, idx) => {
    if (tle) merged[SAT_TARGETS[idx].norad] = tle;
  });

  let fromCache = false;
  try {
    const cached = JSON.parse(localStorage.getItem(TLE_CACHE_KEY) || 'null');
    const cachedMap = (cached && cached.map) || {};
    if (Object.keys(merged).length) {
      localStorage.setItem(TLE_CACHE_KEY, JSON.stringify({ fetchedAt: Date.now(), map: Object.assign({}, cachedMap, merged) }));
    } else if (Object.keys(cachedMap).length) {
      merged = cachedMap;
      fromCache = true;
    }
  } catch (e) {}

  const satTLEs = {};
  let liveCount = 0;
  SAT_TARGETS.forEach(t => {
    if (merged[t.norad]) {
      satTLEs[t.norad] = merged[t.norad];
      liveCount++;
    } else {
      satTLEs[t.norad] = t.fb;
    }
  });

  let oldest = 0;
  SAT_TARGETS.forEach(t => {
    const age = tleEpochAgeDays(satTLEs[t.norad].tle1);
    if (age > oldest) oldest = age;
  });

  if (fromCache) {
    state.tleStatus = 'TLE: cache (' + Math.round(oldest) + ' d)';
  } else if (liveCount === SAT_TARGETS.length) {
    state.tleStatus = 'TLE: ' + (oldest < 1 ? 'menos de 24 h' : Math.round(oldest) + ' d de antigüedad');
  } else if (liveCount > 0) {
    state.tleStatus = 'TLE: ' + liveCount + '/' + SAT_TARGETS.length + ' en vivo';
  } else {
    state.tleStatus = 'TLE: fallback local (sin red)';
  }

  calculateRealPasses(satTLEs);
}

function calculateRealPasses(satTLEs) {
  if (typeof satellite === 'undefined') {
    state.passes = [];
    state.tleStatus = 'TLE: motor SGP4 no cargado';
    emit();
    return;
  }

  const c = state.config;
  const observerGd = {
    longitude: satellite.degreesToRadians(c.lon),
    latitude: satellite.degreesToRadians(c.lat),
    height: (c.altMeters || 180) / 1000
  };

  const now = new Date();
  const endTime = now.getTime() + 24 * 3600 * 1000;
  const passesFound = [];

  SAT_TARGETS.forEach(target => {
    const tle = satTLEs[target.norad];
    if (!tle) return;
    let satrec;
    try { satrec = satellite.twoline2satrec(tle.tle1, tle.tle2); } catch (e) { return; }
    let inPass = false;
    let passStart = null;
    let maxElevation = 0;
    let aosAzimuth = 0;
    let losAzimuth = 0;

    for (let t = now.getTime(); t < endTime; t += 60000) {
      const sampleTime = new Date(t);
      const posVel = satellite.propagate(satrec, sampleTime);
      if (!posVel || !posVel.position) continue;
      const gmst = satellite.gstime(sampleTime);
      const positionEcf = satellite.eciToEcf(posVel.position, gmst);
      const lookAngles = satellite.ecfToLookAngles(observerGd, positionEcf);
      const elDeg = satellite.radiansToDegrees(lookAngles.elevation);
      const azDeg = satellite.radiansToDegrees(lookAngles.azimuth);

      if (elDeg > 0) {
        if (!inPass) {
          inPass = true;
          passStart = sampleTime;
          maxElevation = elDeg;
          aosAzimuth = azDeg;
        } else if (elDeg > maxElevation) {
          maxElevation = elDeg;
        }
        losAzimuth = azDeg;
      } else if (inPass) {
        inPass = false;
        const durationMin = Math.round((sampleTime.getTime() - passStart.getTime()) / 60000);
        if (maxElevation >= 10 && durationMin >= 3) {
          passesFound.push({
            name: target.name,
            freq: target.freq,
            startTime: passStart,
            durationStr: durationMin + ' min',
            durationMs: sampleTime.getTime() - passStart.getTime(),
            maxEl: Math.round(maxElevation),
            path: degToCardinal(aosAzimuth) + ' → ' + degToCardinal(losAzimuth)
          });
        }
      }
    }
  });

  passesFound.sort((a, b) => a.startTime - b.startTime);
  state.passes = passesFound;
  emit();
}

async function fetchSolarData() {
  const hf = state.hf;

  try {
    const d = await fetchJSON('https://services.swpc.noaa.gov/products/summary/10cm-flux.json');
    const flux = Array.isArray(d) ? (d[d.length - 1] || {}).flux : d && d.flux;
    if (isFinite(flux)) hf.sfi = Math.round(flux);
  } catch (e) {
    try {
      const arr = await fetchJSON('https://services.swpc.noaa.gov/json/f107_cm_flux.json');
      const last = arr[arr.length - 1];
      if (last && isFinite(last.flux)) hf.sfi = Math.round(last.flux);
    } catch (e2) {}
  }

  try {
    const arr = await fetchJSON('https://services.swpc.noaa.gov/json/solar-cycle/observed-solar-cycle-indices.json');
    const last = arr[arr.length - 1];
    if (last && isFinite(last.ssn)) hf.sn = Math.round(last.ssn);
  } catch (e) {}

  try {
    const arr = await fetchJSON('https://services.swpc.noaa.gov/json/planetary_k_index_1m.json');
    const last = arr[arr.length - 1];
    const k = last ? (last.estimated_kp != null ? last.estimated_kp : last.kp) : null;
    if (isFinite(k)) hf.kIndex = Math.round(k);
  } catch (e) {
    try {
      const rows = await fetchJSON('https://services.swpc.noaa.gov/products/noaa-planetary-k-index.json');
      const last = rows[rows.length - 1];
      const k = last ? parseFloat(last[1]) : null;
      if (isFinite(k)) hf.kIndex = Math.round(k);
    } catch (e2) {}
  }

  try {
    const arr = await fetchJSON('https://services.swpc.noaa.gov/json/goes/primary/xrays-6-hour.json');
    const longBand = arr.filter(x => String(x.energy || '').indexOf('0.1-0.8') !== -1);
    const last = longBand.length ? longBand[longBand.length - 1] : arr[arr.length - 1];
    if (last && isFinite(last.flux)) hf.xray = classifyXray(last.flux);
  } catch (e) {}

  try {
    const arr = await fetchJSON('https://services.swpc.noaa.gov/products/summary/solar-wind-speed.json');
    const last = Array.isArray(arr) ? arr[arr.length - 1] : arr;
    if (last && isFinite(last.proton_speed)) hf.windSpeed = Math.round(last.proton_speed);
  } catch (e) {}

  try {
    const arr = await fetchJSON('https://services.swpc.noaa.gov/products/summary/solar-wind-mag-field.json');
    const last = Array.isArray(arr) ? arr[arr.length - 1] : arr;
    if (last && isFinite(last.bt)) {
      hf.imfBt = last.bt;
      hf.imfBz = last.bz_gsm;
    }
  } catch (e) {}

  hf.updated = Date.now();
  try { localStorage.setItem(SOLAR_CACHE_KEY, JSON.stringify(hf)); } catch (e) {}
  emit();
}

export function aIndexFromKp(k) {
  return A_FROM_KP[Math.min(9, Math.max(0, Math.round(k)))];
}

let started = false;
let weatherTimer = null;
let solarTimer = null;
let passTimer = null;

export function refreshAll() {
  fetchWeather();
  fetchSolarData();
  fetchTLEs();
}

export function initData() {
  if (started) return;
  started = true;

  initSystem();

  fetchWeather();
  fetchSolarData();
  fetchTLEs();

  weatherTimer = setInterval(fetchWeather, Math.max(2, state.config.refreshMinutes) * 60000);
  solarTimer = setInterval(fetchSolarData, 900000);
  passTimer = setInterval(() => fetchTLEs(), 1800000);

  setInterval(() => {
    if (!state.passes.length) return;
    const next = state.passes[0];
    if (Date.now() > next.startTime.getTime() + next.durationMs) fetchTLEs();
  }, 30000);
}

export function stopData() {
  if (weatherTimer) clearInterval(weatherTimer);
  if (solarTimer) clearInterval(solarTimer);
  if (passTimer) clearInterval(passTimer);
  started = false;
}

async function initSystem() {
  const sys = state.sys;

  if ('getBattery' in navigator) {
    try {
      const battery = await navigator.getBattery();
      const sync = () => {
        sys.battery = Math.round(battery.level * 100);
        sys.charging = battery.charging;
        emit();
      };
      sync();
      battery.addEventListener('levelchange', sync);
      battery.addEventListener('chargingchange', sync);
    } catch (e) {}
  }

  let frames = 0;
  let lastFps = performance.now();
  function fpsLoop(now) {
    frames++;
    if (now - lastFps >= 1000) {
      sys.fps = Math.round(frames * 1000 / (now - lastFps));
      frames = 0;
      lastFps = now;
    }
    requestAnimationFrame(fpsLoop);
  }
  requestAnimationFrame(fpsLoop);

  let lastLag = performance.now();
  setInterval(() => {
    const now = performance.now();
    const drift = Math.max(0, now - lastLag - 100);
    lastLag = now;
    const instant = Math.min(100, (drift / 100) * 100);
    sys.cpuLoad = Math.round(sys.cpuLoad * 0.7 + instant * 0.3);
    sys.ramUsed = (performance.memory && performance.memory.usedJSHeapSize)
      ? Math.round(performance.memory.usedJSHeapSize / 1048576)
      : null;
    sys.ramTotal = navigator.deviceMemory || null;
    sys.cores = navigator.hardwareConcurrency || null;
  }, 1000);

  const netSync = () => { state.online = navigator.onLine; emit(); };
  window.addEventListener('online', netSync);
  window.addEventListener('offline', netSync);

  let wakeLock = null;
  async function requestWakeLock() {
    if (!('wakeLock' in navigator) || wakeLock) return;
    try {
      wakeLock = await navigator.wakeLock.request('screen');
      wakeLock.addEventListener('release', () => { wakeLock = null; });
    } catch (e) {}
  }
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') requestWakeLock();
  });
  window.addEventListener('pointerdown', () => requestWakeLock(), { once: true });
  requestWakeLock();
}
