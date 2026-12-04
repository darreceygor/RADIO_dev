const $ = id => document.getElementById(id);
const FIELDS = ["respuesta","callsign","ssid","modo","aprsis_server","aprsis_port","passcode","kiss_host","kiss_port","kiss_path","adif_band","adif_freq","adif_mode"];
let loaded = false, fmt = "%H:%M UTC";
const esc = s => String(s).replace(/[&<>"]/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]));

function preview() {
  const d = new Date(), p = n => String(n).padStart(2, "0");
  const t = fmt.replace("%H", p(d.getUTCHours())).replace("%M", p(d.getUTCMinutes())).replace("%S", p(d.getUTCSeconds()));
  const full = $("respuesta").value + t;
  $("preview").textContent = full.slice(0, 67);
  $("len").textContent = `(${full.length}/67)`;
  $("len").style.color = full.length > 67 ? "var(--bad)" : "";
}
function adifLink() {
  const q = new URLSearchParams();
  if ($("desde").value) q.set("desde", $("desde").value);
  if ($("hasta").value) q.set("hasta", $("hasta").value);
  $("adif").href = "/export.adi" + (q.toString() ? "?" + q : "");
}
async function refresh() {
  try {
    const s = await (await fetch("/api/state")).json();
    if (!loaded) {
      FIELDS.forEach(k => $(k).value = s.config[k]);
      $("palabras").value = s.config.palabras.join("\n");
      fmt = s.config.formato_hora; loaded = true; preview();
    }
    $("mycall").textContent = s.mycall;
    $("status").textContent = s.status;
    $("status").className = s.status.startsWith("conectado") ? "ok" : "bad";
    $("count").textContent = `(${s.contactos.length})`;
    $("rows").innerHTML = s.contactos.map(c =>
      `<tr><td>${esc(c.fecha)}</td><td class="mono">${esc(c.hora)}</td><td class="mono"><b>${esc(c.indicativo)}</b></td><td>${esc(c.palabra)}</td><td class="msg">${esc(c.mensaje)}</td><td class="mut">${esc(c.respuesta)}</td></tr>`
    ).join("") || `<tr><td colspan="6" class="mut">Todavía no hay contactos.</td></tr>`;
    $("events").textContent = s.events.join("\n");
  } catch (e) {
    $("status").textContent = "GUI sin conexión con el bot"; $("status").className = "bad";
  }
}
$("save").onclick = async () => {
  const body = {palabras: $("palabras").value.split(/[\n,]+/)};
  FIELDS.forEach(k => body[k] = $(k).value);
  const r = await fetch("/api/config", {method: "POST", body: JSON.stringify(body)});
  const j = await r.json();
  $("saved").textContent = r.ok ? "Guardado ✓" : "Error: " + j.error;
  if (r.ok) { loaded = false; refresh(); }
  setTimeout(() => $("saved").textContent = "", 3000);
};
$("respuesta").oninput = preview;
$("desde").onchange = $("hasta").onchange = adifLink;
refresh(); setInterval(refresh, 4000); setInterval(preview, 30000);
