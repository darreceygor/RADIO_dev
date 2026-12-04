#!/usr/bin/env python3
"""APRS BOTsimple - responde mensajes APRS que contienen palabras clave,
registra cada contacto en contactos.md y exporta a ADIF desde una GUI web local.

Solo usa la libreria estandar de Python (3.8+). Ejecutar:  python bot.py
GUI:  http://127.0.0.1:8073
"""
import json
import os
import re
import socket
import threading
import time
import webbrowser
from datetime import datetime, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlparse, parse_qs

VERSION = "1.0"
TOCALL = "APZBOT"  # APZxxx = software experimental
BASE = os.path.dirname(os.path.abspath(__file__))
CONFIG_FILE = os.path.join(BASE, "config.json")
LOG_FILE = os.path.join(BASE, "contactos.md")
GUI_FILE = os.path.join(BASE, "index.html")
STATIC_FILES = {
    "/style.css": ("style.css", "text/css; charset=utf-8"),
    "/main.js": ("main.js", "application/javascript; charset=utf-8"),
    "/fondo.jfif": ("fondo.jfif", "image/jpeg"),
}

DEFAULT_CONFIG = {
    "callsign": "N0CALL",
    "ssid": "",
    "passcode": "",
    "modo": "aprsis",
    "aprsis_server": "rotate.aprs2.net",
    "aprsis_port": 14580,
    "kiss_host": "127.0.0.1",
    "kiss_port": 8001,
    "kiss_path": "WIDE1-1",
    "palabras": ["ISLANDIA"],
    "respuesta": "TKS FOR CONTACT. REG QRZ/LdA 2M PKT 144.390 ",
    "formato_hora": "%H:%M UTC",
    "adif_band": "2m",
    "adif_freq": "144.390",
    "adif_mode": "PKT",
    "gui_port": 8073,
}
CONN_KEYS = ("callsign", "ssid", "passcode", "modo", "aprsis_server", "aprsis_port",
             "kiss_host", "kiss_port", "kiss_path")
LOG_HEADER = ("# Registro de contactos APRS\n\n"
              "| Fecha (UTC) | Hora (UTC) | Indicativo | Palabra | Mensaje recibido | Respuesta enviada |\n"
              "|---|---|---|---|---|---|\n")


# ---------------------------------------------------------------- utilidades
def load_config():
    cfg = dict(DEFAULT_CONFIG)
    if os.path.exists(CONFIG_FILE):
        with open(CONFIG_FILE, encoding="utf-8") as f:
            cfg.update(json.load(f))
        if "-" in cfg["callsign"]:          # config vieja con SSID pegado al indicativo
            cfg["callsign"], _, cfg["ssid"] = cfg["callsign"].partition("-")
            save_config(cfg)
    else:
        save_config(cfg)
    return cfg


def save_config(cfg):
    with open(CONFIG_FILE, "w", encoding="utf-8") as f:
        json.dump(cfg, f, indent=2, ensure_ascii=False)


def aprs_passcode(call):
    c = call.split("-")[0].upper()
    h = 0x73E2
    for i in range(0, len(c), 2):
        h ^= ord(c[i]) << 8
        if i + 1 < len(c):
            h ^= ord(c[i + 1])
    return h & 0x7FFF


def full_call(cfg):
    """Indicativo + SSID, ej. LU1ABC + 10 -> LU1ABC-10 (SSID vacio o 0 -> LU1ABC)."""
    call, ssid = cfg["callsign"].strip().upper(), str(cfg.get("ssid", "")).strip()
    return f"{call}-{ssid}" if ssid not in ("", "0") else call


def base_call(call):
    return call.split("-")[0].upper()


def md_escape(s):
    return str(s).replace("\\", "/").replace("|", "\\|").replace("\r", " ").replace("\n", " ")


def read_contacts():
    """Lee contactos.md y devuelve una lista de dicts (mas antiguos primero)."""
    rows = []
    if not os.path.exists(LOG_FILE):
        return rows
    with open(LOG_FILE, encoding="utf-8") as f:
        for line in f:
            line = line.strip()
            if not line.startswith("|") or line.startswith("|---") or line.startswith("| Fecha"):
                continue
            cells = [c.strip().replace("\\|", "|") for c in re.split(r"(?<!\\)\|", line)[1:-1]]
            if len(cells) < 6:
                continue
            rows.append(dict(zip(("fecha", "hora", "indicativo", "palabra", "mensaje", "respuesta"), cells)))
    return rows


def append_contact(c):
    new = not os.path.exists(LOG_FILE)
    with open(LOG_FILE, "a", encoding="utf-8") as f:
        if new:
            f.write(LOG_HEADER)
        f.write("| " + " | ".join(md_escape(c[k]) for k in
                ("fecha", "hora", "indicativo", "palabra", "mensaje", "respuesta")) + " |\n")


def to_adif(contacts, cfg):
    def field(tag, val):
        val = str(val).encode("ascii", "replace").decode("ascii")
        return f"<{tag}:{len(val)}>{val} "

    now = datetime.now(timezone.utc)
    out = ["Exportado por APRS BOTsimple\n",
           field("ADIF_VER", "3.1.4"), field("PROGRAMID", "APRS BOTsimple"),
           field("PROGRAMVERSION", VERSION), field("CREATED_TIMESTAMP", now.strftime("%Y%m%d %H%M%S")),
           "<EOH>\n\n"]
    for c in contacts:
        out += [field("CALL", base_call(c["indicativo"])),
                field("QSO_DATE", c["fecha"].replace("-", "")),
                field("TIME_ON", c["hora"].replace(":", "")),
                field("BAND", cfg["adif_band"]),
                field("FREQ", cfg["adif_freq"]),
                field("MODE", cfg["adif_mode"]),
                field("STATION_CALLSIGN", base_call(cfg["callsign"])),
                field("COMMENT", f"APRS {c['palabra']}"),
                "<EOR>\n"]
    return "".join(out)


# ---------------------------------------------------------------- AX.25 / KISS
def _ax25_addr(call, last=False, cmd=False):
    base, _, ssid = call.upper().partition("-")
    ssid = int(ssid or 0)
    return bytes(ord(ch) << 1 for ch in base.ljust(6)[:6]) + \
        bytes([0x60 | (ssid << 1) | (0x80 if cmd else 0) | (1 if last else 0)])


def kiss_encode(src, dest, path, info):
    frame = _ax25_addr(dest, cmd=True) + _ax25_addr(src, last=not path)
    for i, p in enumerate(path):
        frame += _ax25_addr(p, last=(i == len(path) - 1))
    frame += b"\x03\xf0" + info.encode("latin-1", "replace")
    frame = frame.replace(b"\xdb", b"\xdb\xdd").replace(b"\xc0", b"\xdb\xdc")
    return b"\xc0\x00" + frame + b"\xc0"


def kiss_decode(frame):
    """Frame KISS (sin FEND) -> linea TNC2 'SRC>DEST,PATH:info' o None."""
    frame = frame.replace(b"\xdb\xdc", b"\xc0").replace(b"\xdb\xdd", b"\xdb")
    if not frame or frame[0] & 0x0F:
        return None
    f, addrs, i = frame[1:], [], 0
    while i + 7 <= len(f):
        a = f[i:i + 7]
        i += 7
        call = "".join(chr(b >> 1) for b in a[:6]).strip()
        ssid = (a[6] >> 1) & 0x0F
        addrs.append((call + (f"-{ssid}" if ssid else ""), a[6] & 0x80))
        if a[6] & 1:
            break
    if len(addrs) < 2 or f[i:i + 2] != b"\x03\xf0":
        return None
    path = [c + ("*" if h else "") for c, h in addrs[2:]]
    info = f[i + 2:].decode("latin-1").rstrip("\r\n")
    return f"{addrs[1][0]}>{','.join([addrs[0][0]] + path)}:{info}"


# ---------------------------------------------------------------- bot
class Bot:
    def __init__(self):
        self.lock = threading.RLock()
        self.cfg = load_config()
        self.sock = None
        self.buf = b""
        self.status = "desconectado"
        self.events = []          # actividad reciente para la GUI
        self.seen = {}            # (src, id) -> timestamp, evita respuestas duplicadas
        self.pending = {}         # (dest, msgno) -> dict de reintentos
        self.msgno = int(time.time()) % 900 + 1
        self.reconnect = threading.Event()
        self.last_rx = 0

    # ----- registro de actividad
    def log(self, text):
        line = datetime.now(timezone.utc).strftime("%H:%M:%SZ ") + text
        print(line, flush=True)
        with self.lock:
            self.events.append(line)
            del self.events[:-50]

    # ----- conexion
    def run(self):
        while True:
            self.reconnect.clear()
            cfg = dict(self.cfg)
            if base_call(cfg["callsign"]) in ("N0CALL", "NOCALL", ""):
                self.status = "configure su indicativo en la GUI"
                self.reconnect.wait(5)
                continue
            try:
                self.connect(cfg)
                self.read_loop(cfg)
            except Exception as e:
                self.log(f"Conexion perdida: {e}")
            self.close()
            self.status = "desconectado"
            self.reconnect.wait(10)  # espera 10 s, o menos si se cambio la config

    def connect(self, cfg):
        self.buf = b""
        if cfg["modo"] == "kiss":
            target = (cfg["kiss_host"], int(cfg["kiss_port"]))
            self.status = f"conectando a TNC KISS {target[0]}:{target[1]}..."
            self.sock = socket.create_connection(target, timeout=15)
        else:
            target = (cfg["aprsis_server"], int(cfg["aprsis_port"]))
            self.status = f"conectando a APRS-IS {target[0]}:{target[1]}..."
            self.sock = socket.create_connection(target, timeout=15)
            call = full_call(cfg)
            pw = str(cfg["passcode"]).strip() or str(aprs_passcode(call))
            login = f"user {call} pass {pw} vers BOTsimple {VERSION} filter g/{base_call(call)}*\r\n"
            self.sock.sendall(login.encode())
        self.sock.settimeout(5)
        self.last_rx = time.time()
        self.status = f"conectado ({'KISS ' + target[0] if cfg['modo'] == 'kiss' else 'APRS-IS ' + target[0]})"
        self.log(f"Conectado a {target[0]}:{target[1]} como {full_call(cfg)}")

    def close(self):
        try:
            if self.sock:
                self.sock.close()
        except OSError:
            pass
        self.sock = None

    def read_loop(self, cfg):
        while not self.reconnect.is_set():
            try:
                data = self.sock.recv(4096)
                if not data:
                    raise ConnectionError("cerrada por el otro extremo")
                self.last_rx = time.time()
                for pkt in self.feed(data, cfg["modo"]):
                    try:
                        self.handle(pkt)
                    except Exception as e:
                        self.log(f"Error procesando paquete: {e}")
            except socket.timeout:
                if cfg["modo"] != "kiss" and time.time() - self.last_rx > 120:
                    raise ConnectionError("sin datos del servidor en 120 s")
            self.process_retries()

    def feed(self, data, modo):
        self.buf += data
        if modo == "kiss":
            *frames, self.buf = self.buf.split(b"\xc0")
            return [p for p in (kiss_decode(fr) for fr in frames if fr) if p]
        *lines, self.buf = self.buf.split(b"\n")
        out = []
        for raw in lines:
            line = raw.decode("utf-8", "replace").strip()
            if line.startswith("#"):
                if "logresp" in line:
                    self.log(line[2:])
            elif line:
                out.append(line)
        return out

    def send_msg(self, dest, text):
        cfg = self.cfg
        call = full_call(cfg)
        payload = f":{dest.upper():<9}:{text}"
        if cfg["modo"] == "kiss":
            path = [p.strip() for p in cfg["kiss_path"].split(",") if p.strip()]
            data = kiss_encode(call, TOCALL, path, payload)
        else:
            data = f"{call}>{TOCALL},TCPIP*:{payload}\r\n".encode("utf-8", "replace")
        with self.lock:
            if self.sock:
                self.sock.sendall(data)

    # ----- procesamiento de mensajes
    def handle(self, pkt):
        m = re.match(r"^([^>]+)>([^:]*):(.*)$", pkt)
        if not m:
            return
        src, payload = m.group(1).upper(), m.group(3)
        if payload.startswith("}"):            # trafico de terceros
            return self.handle(payload[1:])
        mycall = full_call(self.cfg)
        if len(payload) < 11 or payload[0] != ":" or payload[10] != ":":
            return
        if payload[1:10].strip().upper() != mycall or src == mycall:
            return
        body = payload[11:]
        mm = re.match(r"^(.*?)\{([A-Za-z0-9]{1,5})(\}.*)?$", body)
        text, msgno = (mm.group(1), mm.group(2)) if mm else (body, None)

        low = text.lower()
        if low.startswith(("ack", "rej")):
            num = re.split(r"[}\s]", text[3:].strip())[0]
            if self.pending.pop((src, num), None):
                self.log(f"{src} confirmo recepcion ({low[:3]}{num})")
            return

        if msgno:
            self.send_msg(src, "ack" + msgno)

        now = time.time()
        key = (src, msgno or text)
        self.seen = {k: t for k, t in self.seen.items() if now - t < 1800}
        if key in self.seen:
            return                              # retransmision del mismo mensaje
        self.seen[key] = now
        self.log(f"Mensaje de {src}: {text}")

        up = text.upper()
        kw = next((k for k in self.cfg["palabras"]
                   if k and re.search(r"(?<![A-Z0-9])" + re.escape(k.upper()) + r"(?![A-Z0-9])", up)), None)
        if not kw:
            return
        utc = datetime.now(timezone.utc)
        reply = (self.cfg["respuesta"] + utc.strftime(self.cfg["formato_hora"]))[:67]
        self.send_numbered(src, reply)
        append_contact({"fecha": utc.strftime("%Y-%m-%d"), "hora": utc.strftime("%H:%M:%S"),
                        "indicativo": src, "palabra": kw.upper(), "mensaje": text, "respuesta": reply})
        self.log(f"Contacto registrado con {src} ({kw.upper()}) -> {reply}")

    def send_numbered(self, dest, text):
        self.msgno = self.msgno % 999 + 1
        num = str(self.msgno)
        line = f"{text}{{{num}"
        self.send_msg(dest, line)
        self.pending[(dest, num)] = {"line": line, "tries": 1, "next": time.time() + 30}

    def process_retries(self):
        now = time.time()
        for key, p in list(self.pending.items()):
            if now < p["next"]:
                continue
            if p["tries"] >= 3:
                self.pending.pop(key, None)
                self.log(f"{key[0]} no confirmo la respuesta (3 intentos)")
                continue
            p["tries"] += 1
            p["next"] = now + 30 * p["tries"]
            self.send_msg(key[0], p["line"])


BOT = Bot()


# ---------------------------------------------------------------- GUI web
class Handler(BaseHTTPRequestHandler):
    def log_message(self, *a):
        pass

    def reply(self, code, body, ctype="application/json; charset=utf-8", extra=None):
        data = body.encode("utf-8") if isinstance(body, str) else body
        self.send_response(code)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(data)))
        for k, v in (extra or {}).items():
            self.send_header(k, v)
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self):
        url = urlparse(self.path)
        if url.path == "/":
            with open(GUI_FILE, encoding="utf-8") as f:
                return self.reply(200, f.read(), "text/html; charset=utf-8")
        if url.path in STATIC_FILES:
            filename, ctype = STATIC_FILES[url.path]
            with open(os.path.join(BASE, filename), "rb") as f:
                return self.reply(200, f.read(), ctype)
        if url.path == "/api/state":
            with BOT.lock:
                state = {"config": BOT.cfg, "mycall": full_call(BOT.cfg), "status": BOT.status, "events": BOT.events[::-1],
                         "contactos": read_contacts()[::-1]}
            return self.reply(200, json.dumps(state, ensure_ascii=False))
        if url.path == "/contactos.md":
            body = open(LOG_FILE, encoding="utf-8").read() if os.path.exists(LOG_FILE) else LOG_HEADER
            return self.reply(200, body, "text/plain; charset=utf-8")
        if url.path == "/export.adi":
            q = parse_qs(url.query)
            desde, hasta = q.get("desde", [""])[0], q.get("hasta", [""])[0]
            rows = [c for c in read_contacts()
                    if (not desde or c["fecha"] >= desde) and (not hasta or c["fecha"] <= hasta)]
            name = f"aprs_{base_call(BOT.cfg['callsign'])}_{datetime.now(timezone.utc):%Y%m%d}.adi"
            return self.reply(200, to_adif(rows, BOT.cfg), "application/octet-stream",
                              {"Content-Disposition": f'attachment; filename="{name}"'})
        self.reply(404, '{"error":"no encontrado"}')

    def do_POST(self):
        if urlparse(self.path).path != "/api/config":
            return self.reply(404, '{"error":"no encontrado"}')
        try:
            new = json.loads(self.rfile.read(int(self.headers.get("Content-Length", 0))))
            cfg = dict(BOT.cfg)
            for k in DEFAULT_CONFIG:
                if k in new:
                    cfg[k] = type(DEFAULT_CONFIG[k])(new[k]) if not isinstance(DEFAULT_CONFIG[k], list) else new[k]
            cfg["palabras"] = [p.strip().upper() for p in cfg["palabras"] if p.strip()]
            cfg["callsign"] = cfg["callsign"].strip().upper()
            if "-" in cfg["callsign"]:
                cfg["callsign"], _, cfg["ssid"] = cfg["callsign"].partition("-")
            cfg["ssid"] = cfg["ssid"].strip()
            if cfg["ssid"] and not (cfg["ssid"].isdigit() and 0 <= int(cfg["ssid"]) <= 15):
                raise ValueError("el SSID debe ser un numero de 0 a 15 (o vacio)")
            if not re.fullmatch(r"[A-Z0-9]{3,6}", cfg["callsign"]):
                raise ValueError("indicativo invalido (3 a 6 letras/numeros, sin SSID)")
            if cfg["modo"] not in ("aprsis", "kiss"):
                raise ValueError("modo invalido")
            reconnect = any(cfg[k] != BOT.cfg[k] for k in CONN_KEYS)
            with BOT.lock:
                BOT.cfg = cfg
                save_config(cfg)
            BOT.log("Configuracion guardada" + (" - reconectando" if reconnect else ""))
            if reconnect:
                BOT.reconnect.set()
                BOT.close()
            self.reply(200, '{"ok":true}')
        except Exception as e:
            self.reply(400, json.dumps({"error": str(e)}))


def main():
    threading.Thread(target=BOT.run, daemon=True).start()
    port = int(BOT.cfg.get("gui_port", 8073))
    srv = ThreadingHTTPServer(("127.0.0.1", port), Handler)
    url = f"http://127.0.0.1:{port}"
    print(f"APRS BOTsimple {VERSION} - GUI en {url}  (Ctrl+C para salir)", flush=True)
    if os.environ.get("BOT_NO_BROWSER") != "1":
        webbrowser.open(url)
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
