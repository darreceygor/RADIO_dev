"""
Descargador de tarjetas QSL desde Gmail con OCR.

Se conecta a Gmail por IMAP (contraseña de aplicación), descarga las imágenes
adjuntas de los correos que cumplen los filtros, les hace OCR con EasyOCR y las
guarda como  FECHA_HORA_DISTINTIVA_BANDA_MODO.ext

Uso:
    python adjuntos_qsl.py                      -> abre la ventana
    python adjuntos_qsl.py --probar tarjeta.jpg -> OCR de una imagen local (prueba)
"""

import argparse
import base64
import csv
import datetime as dt
import email
import email.policy
import email.utils
import hashlib
import imaplib
import io
import json
import os
import queue
import re
import sys
import threading
from pathlib import Path

import tkinter as tk
from tkinter import filedialog, messagebox, ttk
from tkinter.scrolledtext import ScrolledText

try:
    from tkcalendar import DateEntry
except ImportError:  # el selector de fechas es opcional
    DateEntry = None

CONFIG_PATH = Path(__file__).with_name("config.json")
ENV_PATH = Path(__file__).with_name(".env")
IMAP_HOST = "imap.gmail.com"
EXT_IMAGEN = {".jpg", ".jpeg", ".png", ".gif", ".bmp", ".tif", ".tiff", ".webp"}

SIN_FECHA, SIN_HORA, SIN_DIST, SIN_BANDA, SIN_MODO = (
    "SINFECHA", "0000", "SINDIST", "SINBANDA", "SINMODO")


# =============================================================================
#  Extracción de datos del texto OCR
# =============================================================================

MESES = {
    "JAN": 1, "ENE": 1, "FEB": 2, "MAR": 3, "APR": 4, "ABR": 4, "MAY": 5,
    "JUN": 6, "JUL": 7, "AUG": 8, "AGO": 8, "SEP": 9, "SET": 9, "OCT": 10,
    "NOV": 11, "DEC": 12, "DIC": 12,
}
_MES_RE = r"(JAN|ENE|FEB|MAR|APR|ABR|MAY|JUN|JUL|AUG|AGO|SEPT?|SET|OCT|NOV|DEC|DIC)[A-Z]*\.?"

BANDAS = ["2190M", "630M", "160M", "80M", "60M", "40M", "30M", "20M", "17M",
          "15M", "12M", "10M", "6M", "4M", "2M", "1.25M", "70CM", "33CM",
          "23CM", "13CM", "9CM", "6CM", "3CM"]

# (MHz desde, MHz hasta, banda)
RANGOS_FREQ = [
    (0.135, 0.139, "2190M"), (0.47, 0.48, "630M"), (1.8, 2.0, "160M"),
    (3.5, 4.0, "80M"), (5.0, 5.5, "60M"), (7.0, 7.3, "40M"), (10.1, 10.15, "30M"),
    (14.0, 14.35, "20M"), (18.068, 18.168, "17M"), (21.0, 21.45, "15M"),
    (24.89, 24.99, "12M"), (28.0, 29.7, "10M"), (50.0, 54.0, "6M"),
    (70.0, 71.0, "4M"), (144.0, 148.0, "2M"), (219.0, 225.0, "1.25M"),
    (420.0, 450.0, "70CM"), (902.0, 928.0, "33CM"), (1240.0, 1300.0, "23CM"),
    (2300.0, 2450.0, "13CM"),
]

# Más largos primero para que PSK31 gane sobre PSK, etc.
# (un espacio en el nombre acepta "con o sin espacio": DIG VOI / DIGVOI)
MODOS = ["DIGITAL VOICE", "DIG VOICE", "DIG VOI", "OLIVIA", "PSK125", "PSK63",
         "PSK31", "C4FM", "DSTAR", "D-STAR", "PACKET", "RTTY", "SSTV", "MFSK",
         "JT65", "JT9", "JS8", "FT8", "FT4", "Q65", "FST4", "MSK144", "APRS",
         "DIGI", "DMR", "PKT", "SSB", "USB", "LSB", "DV", "CW", "AM", "FM"]
MODOS_AMBIGUOS = {"AM", "FM"}  # muy comunes en texto normal: solo junto a etiqueta o al final
MODO_NORMALIZADO = {"USB": "SSB", "LSB": "SSB", "D-STAR": "DSTAR",
                    "DIGITAL VOICE": "DV", "DIG VOICE": "DV", "DIG VOI": "DV",
                    "PACKET": "PKT"}

# Confusiones típicas del OCR entre letras y números dentro de un indicativo
LETRA_A_DIGITO = {"O": "0", "Q": "0", "D": "0", "I": "1", "L": "1", "|": "1",
                  "Z": "2", "A": "4", "S": "5", "G": "6", "T": "7", "B": "8"}
# Para comparar indicativos tolerando esas confusiones (LUGEFF ≈ LU9EFF)
_ESQUELETO = str.maketrans({"O": "0", "Q": "0", "D": "0", "I": "1", "L": "1",
                            "|": "1", "Z": "2", "S": "5", "G": "6", "9": "6",
                            "T": "7", "B": "8"})
# Palabras de los rótulos que nunca son un indicativo
PALABRAS_ROTULO = {"DATE", "FECHA", "TIME", "HORA", "BAND", "BANDA", "MODE",
                   "MODO", "FREQ", "RST", "UTC", "QSO", "WITH", "OPERATOR",
                   "OPERADOR", "UTCTIME"}

CALL_RE = re.compile(
    r"\b(?:[A-Z0-9]{1,4}/)?"                  # prefijo portable opcional (CE/LU1ABC)
    r"(?:[A-Z]{1,2}|\d[A-Z]{1,2}|[A-Z]\d)"    # prefijo (LU, W, 9A, E5, 2E)
    r"\d[A-Z]{1,4}"                           # número + sufijo
    r"(?:/[A-Z0-9]{1,4})?\b"                  # /P, /M, /QRP
)

ETIQUETAS = {
    "fecha": r"\b(FECHA|DATE|DATUM|DATA|DAY)\b",
    "hora": r"\b(UTC\s*TIME|TIME\s*UTC|HORA\s*UTC|HORA|TIME|UTC|GMT|ZULU)\b",
    "distintiva": r"\b(OPERADOR|OPERATOR|OPERADORA|OP)\b",
    "banda": r"\b(BANDA|BAND)\b",
    "modo": r"\b(MODO|MODE|EMISSION)\b",
    "freq": r"\b(FREQ\w*|FRECUENCIA|MHZ|QRG)\b",
    "destinatario": r"\b(TO\s*RADIO|TO\s*:|CONFIRMING|QSO\s+WITH|OTORGADO\s+A|AWARDED\s+TO|ISSUED\s+TO)",
}


def _arreglar_digitos(s):
    """Corrige confusiones típicas del OCR (O→0, I/l→1) pegadas a dígitos."""
    s = re.sub(r"(?<=\d)[OQ]|[OQ](?=\d)", "0", s)
    s = re.sub(r"(?<=\d)[IL|]|[IL|](?=\d)", "1", s)
    return s


def _fecha_valida(a, m, d):
    if a < 100:
        a += 2000
    try:
        f = dt.date(a, m, d)
    except ValueError:
        return None
    if not (1950 <= f.year <= dt.date.today().year + 1):
        return None
    return f.strftime("%Y%m%d")


def buscar_fecha(s):
    """Devuelve (YYYYMMDD, span) o (None, None)."""
    s = _arreglar_digitos(s.upper())
    patrones = [
        (r"\b((?:19|20)\d{2})[-/.](\d{1,2})[-/.](\d{1,2})\b", "ymd"),
        (r"\b(\d{1,2})[-/. ]*" + _MES_RE + r"[-/., ]*((?:19|20)?\d{2})\b", "dMy"),
        (r"\b" + _MES_RE + r"[-/. ]*(\d{1,2})(?:ST|ND|RD|TH)?[,. ]+((?:19|20)\d{2})\b", "Mdy"),
        (r"\b(\d{1,2})[-/.](\d{1,2})[-/.]((?:19|20)\d{2}|\d{2})\b", "dmy"),
        (r"\b((?:19|20)\d{2})(\d{2})(\d{2})\b", "ymd"),
    ]
    for patron, orden in patrones:
        for m in re.finditer(patron, s):
            g = m.groups()
            if orden == "ymd":
                r = _fecha_valida(int(g[0]), int(g[1]), int(g[2]))
            elif orden == "dMy":
                r = _fecha_valida(int(g[2]), MESES[g[1][:3].replace("SEPT", "SEP")], int(g[0]))
            elif orden == "Mdy":
                r = _fecha_valida(int(g[2]), MESES[g[0][:3]], int(g[1]))
            else:  # dmy (formato argentino); si el 2º > 12 se asume m/d/a
                d, mes, a = int(g[0]), int(g[1]), int(g[2])
                r = _fecha_valida(a, mes, d) or _fecha_valida(a, d, mes)
            if r:
                return r, m.span()
    return None, None


def buscar_hora(s, junto_a_etiqueta=False):
    s = _arreglar_digitos(s.upper())
    # quitar fechas para que el año no se lea como hora
    _, span = buscar_fecha(s)
    while span:
        s = s[:span[0]] + " " + s[span[1]:]
        _, span = buscar_fecha(s)
    patrones = [
        r"\b([01]?\d|2[0-3])[:.H]([0-5]\d)(?::[0-5]\d)?\s*(?:Z|UTC|GMT|UT)?\b",
        r"\b([01]\d|2[0-3])([0-5]\d)\s*(?:Z|UTC|GMT|UT)\b",
    ]
    if junto_a_etiqueta:
        patrones.append(r"\b([01]\d|2[0-3])([0-5]\d)Z?\b")
    for p in patrones:
        m = re.search(p, s)
        if m:
            return f"{int(m.group(1)):02d}{m.group(2)}"
    return None


def _freq_a_banda(valor, unidad=""):
    try:
        f = float(valor.replace(",", "."))
    except ValueError:
        return None
    unidad = unidad.upper()
    if unidad == "KHZ" or (not unidad and f > 3000):
        f /= 1000
    elif unidad == "GHZ":
        f *= 1000
    for desde, hasta, banda in RANGOS_FREQ:
        if desde <= f <= hasta:
            return banda
    return None


def buscar_banda(s, junto_a_etiqueta=False):
    s = _arreglar_digitos(s.upper())
    for m in re.finditer(r"\b(\d{1,4}(?:[.,]\d{1,2})?)\s?(CM|M)\b", s):
        b = m.group(1).replace(",", ".") + m.group(2)
        if b in BANDAS:
            return b
    for m in re.finditer(r"\b(\d{1,5}(?:[.,]\d{1,6})?)\s?(MHZ|KHZ|GHZ)\b", s):
        b = _freq_a_banda(m.group(1), m.group(2))
        if b:
            return b
    if junto_a_etiqueta:
        m = re.search(r"\b(\d{1,4}(?:[.,]\d{1,2})?)\b", s)
        if m and m.group(1) + "M" in BANDAS:
            return m.group(1) + "M"
    return None


def buscar_banda_por_freq(s):
    s = _arreglar_digitos(s.upper())
    for m in re.finditer(r"\b(\d{1,5}(?:[.,]\d{1,6})?)\s?(MHZ|KHZ|GHZ)?\b", s):
        b = _freq_a_banda(m.group(1), m.group(2) or "")
        if b:
            return b
    return None


def buscar_modo(s, permitir_ambiguos=True):
    s = s.upper()
    for modo in MODOS:
        if not permitir_ambiguos and modo in MODOS_AMBIGUOS:
            continue
        patron = re.escape(modo).replace(r"\ ", r"\s*")
        if re.search(r"(?<![A-Z0-9])" + patron + r"(?![A-Z0-9])", s):
            return MODO_NORMALIZADO.get(modo, modo)
    return None


def _es_indicativo_valido(c):
    base = c.split("/")
    if c in BANDAS or any(p in MODOS for p in base):
        return False
    return True


def _base_indicativo(c):
    """LU1ABC/P -> LU1ABC ; CE/LU1ABC -> LU1ABC (la parte más larga)."""
    return max(c.split("/"), key=len)


def _esqueleto(c):
    """Forma 'tolerante' de un indicativo para compararlo pese a errores de OCR."""
    return _base_indicativo(c.upper()).translate(_ESQUELETO)


def _es_indicativo_exacto(c):
    return bool(CALL_RE.fullmatch(c)) and _es_indicativo_valido(c)


def variantes_indicativo(palabra):
    """Interpretaciones posibles de una palabra leída por OCR como indicativo,
    corrigiendo errores típicos:  LU8CSRIZ -> LU8CSR/Z ,  LUBHEG -> LU8HEG ,
    LUTISAIZ -> LU7ISA/Z.  La lectura literal va primero si ya es válida."""
    w = re.sub(r"[^A-Z0-9/|]", "", palabra.upper())
    if not w or w in PALABRAS_ROTULO:
        return []
    if _es_indicativo_exacto(w):
        return [w]
    bases = [w]
    # el número del indicativo leído como letra (LUBHEG, WIAW)
    for i in (1, 2):
        if (len(w) > i + 1 and w[:i].isalpha() and w[i] in LETRA_A_DIGITO
                and not any(ch.isdigit() for ch in w[:i + 1])):
            bases.append(w[:i] + LETRA_A_DIGITO[w[i]] + w[i + 1:])
    salida = []
    for b in bases:
        candidatos = [b]
        # la barra "/" leída como I, 1, L o | (LU8CSRIZ -> LU8CSR/Z)
        for k in (1, 2, 3):
            if len(b) > k + 4 and b[-k - 1] in "I1L|":
                candidatos.append(b[:-k - 1] + "/" + b[-k:])
        for c in candidatos:
            if c != w and len(c) >= 5 and _es_indicativo_exacto(c) and c not in salida:
                salida.append(c)
    return salida


# --------------------------------------------------------------------------- tokens

class Token:
    def __init__(self, caja, texto, conf):
        xs = [p[0] for p in caja]
        ys = [p[1] for p in caja]
        self.x0, self.x1, self.y0, self.y1 = min(xs), max(xs), min(ys), max(ys)
        self.h = max(1, self.y1 - self.y0)
        self.cy = (self.y0 + self.y1) / 2
        self.texto = str(texto).strip()
        self.up = self.texto.upper()
        self.conf = conf


def texto_en_orden(tokens):
    """Arma el texto por renglones (arriba→abajo, izquierda→derecha)."""
    if not tokens:
        return ""
    ordenados = sorted(tokens, key=lambda t: (t.cy, t.x0))
    lineas, actual = [], [ordenados[0]]
    for t in ordenados[1:]:
        ref = actual[-1]
        if abs(t.cy - ref.cy) < 0.5 * max(t.h, ref.h):
            actual.append(t)
        else:
            lineas.append(actual)
            actual = [t]
    lineas.append(actual)
    return "\n".join(" ".join(t.texto for t in sorted(l, key=lambda t: t.x0)) for l in lineas)


def _candidatos_etiqueta(tokens, patron):
    """Textos candidatos a valor para cada token que contiene la etiqueta:
    resto del mismo token, vecinos a la derecha y vecinos debajo."""
    salida = []
    for lab in tokens:
        m = re.search(patron, lab.up)
        if not m:
            continue
        resto = lab.up[m.end():].strip(" :.-=()")
        if resto:
            salida.append(resto)
        derecha = [t for t in tokens if t is not lab
                   and abs(t.cy - lab.cy) < 0.6 * max(t.h, lab.h)
                   and t.x0 >= lab.x1 - 0.3 * lab.h]
        derecha.sort(key=lambda t: t.x0 - lab.x1)
        ancho = lab.x1 - lab.x0
        debajo = [t for t in tokens if t is not lab
                  and t.y0 >= lab.cy
                  and t.y0 - lab.y1 < 4 * lab.h
                  and t.x1 >= lab.x0 - 0.5 * ancho and t.x0 <= lab.x1 + 0.5 * ancho]
        debajo.sort(key=lambda t: (t.y0 - lab.y1, abs((t.x0 + t.x1) / 2 - (lab.x0 + lab.x1) / 2)))
        for i in range(max(len(derecha), len(debajo))):
            if i < len(derecha) and i < 2:
                salida.append(derecha[i].up)
            if i < len(debajo) and i < 2:
                salida.append(debajo[i].up)
    return salida


def extraer_datos(tokens, mi_indicativo="", asunto=""):
    """Devuelve dict con fecha, hora, distintiva, banda, modo (None si falta)."""
    texto = texto_en_orden(tokens).upper()
    mi = _base_indicativo(mi_indicativo.upper().strip()) if mi_indicativo.strip() else ""

    def por_etiqueta(campo, fn):
        for c in _candidatos_etiqueta(tokens, ETIQUETAS[campo]):
            r = fn(c)
            if r:
                return r
        return None

    fecha = por_etiqueta("fecha", lambda c: buscar_fecha(c)[0]) or buscar_fecha(texto)[0]
    hora = (por_etiqueta("hora", lambda c: buscar_hora(c, True))
            or buscar_hora(texto))
    banda = (por_etiqueta("banda", lambda c: buscar_banda(c, True))
             or por_etiqueta("freq", buscar_banda_por_freq)
             or buscar_banda(texto))
    modo = (por_etiqueta("modo", buscar_modo)
            or buscar_modo(texto, permitir_ambiguos=False)
            or buscar_modo(asunto, permitir_ambiguos=False)
            or buscar_modo(texto))

    # ---- distintiva (nunca la mía ni la del destinatario "QSO WITH / TO RADIO")
    excluir = {_esqueleto(mi)} if mi else set()

    def primer_indicativo(texto_candidato):
        for palabra in texto_candidato.split():
            for c in variantes_indicativo(palabra):
                if _esqueleto(c) not in excluir:
                    return c
        return None

    for c in _candidatos_etiqueta(tokens, ETIQUETAS["destinatario"]):
        palabra = next((p for p in c.split() if variantes_indicativo(p)), None)
        if palabra:
            excluir.add(_esqueleto(variantes_indicativo(palabra)[0]))
            break
    # 1º: el indicativo que aparece junto a "Operador"/"Operator"
    distintiva = None
    for c in _candidatos_etiqueta(tokens, ETIQUETAS["distintiva"]):
        distintiva = primer_indicativo(c)
        if distintiva:
            break
    # 2º: el indicativo más grande de la tarjeta
    puntaje = {}
    for t in tokens if not distintiva else []:
        for m in CALL_RE.finditer(t.up):
            c = m.group(0)
            if not _es_indicativo_valido(c) or _esqueleto(c) in excluir:
                continue
            # altura del texto (en proporción a cuánto ocupa el token) + repeticiones
            altura = t.h * min(1.0, len(c) / max(1, len(t.up)) * 2)
            puntaje[c] = puntaje.get(c, 0) + altura
    if puntaje:
        distintiva = max(puntaje, key=puntaje.get)
    # 3º: el asunto del correo
    if not distintiva and asunto:
        for m in CALL_RE.finditer(asunto.upper()):
            c = m.group(0)
            if _es_indicativo_valido(c) and _esqueleto(c) not in excluir:
                distintiva = c
                break

    return {"fecha": fecha, "hora": hora, "distintiva": distintiva,
            "banda": banda, "modo": modo, "texto": texto}


def nombre_archivo(datos, ext):
    partes = [
        datos["fecha"] or SIN_FECHA,
        datos["hora"] or SIN_HORA,
        (datos["distintiva"] or SIN_DIST).replace("/", "-"),
        datos["banda"] or SIN_BANDA,
        datos["modo"] or SIN_MODO,
    ]
    nombre = "_".join(re.sub(r"[^A-Z0-9.\-]", "", p.upper()) for p in partes)
    return nombre + ext.lower()


def datos_completos(datos):
    return all(datos[k] for k in ("fecha", "hora", "distintiva", "banda", "modo"))


# =============================================================================
#  OCR
# =============================================================================

class MotorOCR:
    def __init__(self, log=print):
        self._reader = None
        self._log = log

    def _lector(self):
        if self._reader is None:
            self._log("Cargando EasyOCR (la primera vez descarga los modelos, puede tardar)…")
            import easyocr  # import diferido: es pesado
            self._reader = easyocr.Reader(["en", "es"], gpu=False, verbose=False)
            self._log("EasyOCR listo.")
        return self._reader

    def leer(self, datos_imagen):
        import numpy as np
        from PIL import Image, ImageOps

        img = Image.open(io.BytesIO(datos_imagen))
        img = ImageOps.exif_transpose(img).convert("RGB")
        lado = max(img.size)
        if lado > 2500:
            f = 2500 / lado
        elif lado < 1400:
            f = min(2.0, 1400 / lado)
        else:
            f = 1.0
        if f != 1.0:
            img = img.resize((int(img.width * f), int(img.height * f)), Image.LANCZOS)
        resultado = self._lector().readtext(np.array(img), detail=1)
        return [Token(caja, txt, conf) for caja, txt, conf in resultado if str(txt).strip()]


# =============================================================================
#  Gmail (IMAP)
# =============================================================================

def _decodificar_utf7_imap(s):
    """Nombres de carpetas IMAP vienen en 'modified UTF-7' (RFC 3501)."""
    def rep(m):
        cuerpo = m.group(1)
        if not cuerpo:
            return "&"
        b = cuerpo.replace(",", "/")
        b += "=" * (-len(b) % 4)
        return base64.b64decode(b).decode("utf-16-be")
    return re.sub(r"&([^-]*)-", rep, s)


def conectar(usuario, clave):
    imap = imaplib.IMAP4_SSL(IMAP_HOST)
    # la contraseña de app se muestra en grupos "abcd efgh ijkl mnop": quitar todo espacio
    imap.login(usuario.strip(), re.sub(r"\s", "", clave))
    return imap


def listar_etiquetas(imap):
    """Devuelve lista de (nombre_visible, nombre_crudo_para_select)."""
    typ, data = imap.list()
    if typ != "OK":
        raise RuntimeError("No se pudieron listar las etiquetas")
    salida = []
    for linea in data:
        if not linea:
            continue
        linea = linea.decode("utf-8", "replace") if isinstance(linea, bytes) else str(linea)
        m = re.match(r'\((?P<flags>[^)]*)\) (?P<delim>"[^"]*"|NIL) (?P<nombre>.+)$', linea)
        if not m or "\\Noselect" in m.group("flags"):
            continue
        crudo = m.group("nombre").strip()
        if crudo.startswith('"') and crudo.endswith('"'):
            visible = crudo[1:-1].replace('\\"', '"').replace("\\\\", "\\")
        else:
            visible = crudo
            crudo = f'"{crudo}"'
        salida.append((_decodificar_utf7_imap(visible), crudo))
    salida.sort(key=lambda x: (x[0] != "INBOX", x[0].lower()))
    return salida


def buscar_correos(imap, carpeta_cruda, remitente="", asunto="", desde=None, hasta=None):
    typ, _ = imap.select(carpeta_cruda, readonly=True)
    if typ != "OK":
        raise RuntimeError("No se pudo abrir la etiqueta seleccionada")
    q = ["has:attachment"]
    if remitente.strip():
        q.append(f"from:({remitente.strip()})")
    if asunto.strip():
        q.append(f'subject:("{asunto.strip()}")')
    if desde:
        q.append(f"after:{desde:%Y/%m/%d}")
    if hasta:
        q.append(f"before:{hasta + dt.timedelta(days=1):%Y/%m/%d}")
    consulta = " ".join(q)
    if consulta.isascii():
        arg = '"' + consulta.replace("\\", "\\\\").replace('"', '\\"') + '"'
        typ, data = imap.uid("SEARCH", "X-GM-RAW", arg)
    else:
        imap.literal = consulta.encode("utf-8")
        typ, data = imap.uid("SEARCH", "CHARSET", "UTF-8", "X-GM-RAW")
    if typ != "OK":
        raise RuntimeError(f"Búsqueda fallida: {data}")
    return data[0].split() if data and data[0] else []


def bajar_correo(imap, uid):
    # BODY.PEEK no marca el correo como leído
    typ, data = imap.uid("FETCH", uid, "(BODY.PEEK[])")
    if typ != "OK" or not data or not isinstance(data[0], tuple):
        raise RuntimeError(f"No se pudo descargar el correo UID {uid!r}")
    return email.message_from_bytes(data[0][1], policy=email.policy.default)


def imagenes_adjuntas(msg, min_bytes=0):
    """Genera (nombre, bytes) para cada imagen del correo."""
    for i, parte in enumerate(msg.walk()):
        if parte.is_multipart():
            continue
        nombre = parte.get_filename() or ""
        ext = Path(nombre).suffix.lower()
        tipo = parte.get_content_type()
        if ext not in EXT_IMAGEN:
            if not tipo.startswith("image/"):
                continue
            ext = "." + tipo.split("/")[1].replace("jpeg", "jpg")
            nombre = nombre or f"imagen_{i}{ext}"
        datos = parte.get_payload(decode=True)
        if not datos or len(datos) < min_bytes:
            continue
        yield nombre, datos


# =============================================================================
#  Procesamiento
# =============================================================================

def _hashes_existentes(*carpetas):
    hs = set()
    for c in carpetas:
        if not c or not Path(c).is_dir():
            continue
        for f in Path(c).iterdir():
            if f.is_file() and f.suffix.lower() in EXT_IMAGEN:
                try:
                    hs.add(hashlib.sha1(f.read_bytes()).hexdigest())
                except OSError:
                    pass
    return hs


def _ruta_libre(carpeta, nombre):
    ruta = Path(carpeta) / nombre
    n = 2
    while ruta.exists():
        ruta = Path(carpeta) / f"{Path(nombre).stem}_{n}{Path(nombre).suffix}"
        n += 1
    return ruta


CAMPOS_CSV = ["procesado", "fecha_correo", "remitente", "asunto", "adjunto_original",
              "archivo_nuevo", "fecha", "hora", "distintiva", "banda", "modo",
              "estado", "texto_ocr"]


def procesar(cfg, clave, ocr, log, progreso, cancelado):
    destino = Path(cfg["destino"])
    revisar = Path(cfg["revisar"]) if cfg.get("revisar") else destino / "_revisar"
    destino.mkdir(parents=True, exist_ok=True)
    revisar.mkdir(parents=True, exist_ok=True)
    vistos = _hashes_existentes(destino, revisar)
    min_bytes = int(float(cfg.get("min_kb") or 0) * 1024)

    log(f"Conectando a {IMAP_HOST}…")
    imap = conectar(cfg["email"], clave)
    try:
        uids = buscar_correos(imap, cfg["etiqueta_cruda"], cfg.get("remitente", ""),
                              cfg.get("asunto", ""), cfg.get("desde"), cfg.get("hasta"))
        log(f"{len(uids)} correo(s) encontrados.")
        csv_path = destino / "registro.csv"
        nuevo_csv = not csv_path.exists()
        cont = {"ok": 0, "revisar": 0, "duplicados": 0, "errores": 0}
        with open(csv_path, "a", newline="", encoding="utf-8-sig") as fcsv:
            w = csv.DictWriter(fcsv, fieldnames=CAMPOS_CSV, delimiter=";")
            if nuevo_csv:
                w.writeheader()
            for i, uid in enumerate(uids, 1):
                if cancelado():
                    log("Cancelado por el usuario.")
                    break
                progreso(i - 1, len(uids))
                try:
                    msg = bajar_correo(imap, uid)
                except Exception as e:  # noqa: BLE001
                    log(f"  ERROR bajando correo {uid.decode()}: {e}")
                    cont["errores"] += 1
                    continue
                asunto = str(msg.get("Subject", ""))
                remitente = str(msg.get("From", ""))
                try:
                    fecha_correo = email.utils.parsedate_to_datetime(msg["Date"]).strftime("%Y-%m-%d %H:%M")
                except Exception:  # noqa: BLE001
                    fecha_correo = ""
                log(f"[{i}/{len(uids)}] {fecha_correo}  {asunto[:70]}")
                for nombre, datos in imagenes_adjuntas(msg, min_bytes):
                    h = hashlib.sha1(datos).hexdigest()
                    if h in vistos:
                        log(f"    = {nombre}: ya estaba guardado, se omite")
                        cont["duplicados"] += 1
                        continue
                    try:
                        tokens = ocr.leer(datos)
                    except Exception as e:  # noqa: BLE001
                        log(f"    ERROR OCR en {nombre}: {e}")
                        cont["errores"] += 1
                        continue
                    info = extraer_datos(tokens, cfg.get("mi_indicativo", ""), asunto)
                    completo = datos_completos(info)
                    nuevo = nombre_archivo(info, Path(nombre).suffix or ".jpg")
                    ruta = _ruta_libre(destino if completo else revisar, nuevo)
                    ruta.write_bytes(datos)
                    vistos.add(h)
                    estado = "OK" if completo else "REVISAR"
                    cont["ok" if completo else "revisar"] += 1
                    log(f"    {'✔' if completo else '⚠'} {nombre} → {ruta.name}"
                        + ("" if completo else f"   (en {revisar.name})"))
                    if not completo:
                        log("      Texto OCR: " + info["texto"].replace("\n", " | ")[:300])
                    w.writerow({
                        "procesado": dt.datetime.now().strftime("%Y-%m-%d %H:%M:%S"),
                        "fecha_correo": fecha_correo, "remitente": remitente,
                        "asunto": asunto, "adjunto_original": nombre,
                        "archivo_nuevo": str(ruta), "fecha": info["fecha"] or "",
                        "hora": info["hora"] or "", "distintiva": info["distintiva"] or "",
                        "banda": info["banda"] or "", "modo": info["modo"] or "",
                        "estado": estado, "texto_ocr": info["texto"].replace("\n", " | "),
                    })
                    fcsv.flush()
            progreso(len(uids), len(uids))
        log(f"Listo. OK: {cont['ok']}  ·  A revisar: {cont['revisar']}  ·  "
            f"Duplicados: {cont['duplicados']}  ·  Errores: {cont['errores']}")
        log(f"Registro: {csv_path}")
    finally:
        try:
            imap.logout()
        except Exception:  # noqa: BLE001
            pass


# =============================================================================
#  Interfaz gráfica
# =============================================================================

def leer_credenciales():
    """Lee GMAIL_USER y GMAIL_APP_PASSWORD del archivo .env (junto al script).
    Si no están en el archivo, usa las variables de entorno del sistema."""
    valores = {}
    try:
        for linea in ENV_PATH.read_text(encoding="utf-8-sig").splitlines():
            linea = linea.strip()
            if not linea or linea.startswith("#") or "=" not in linea:
                continue
            clave, valor = linea.split("=", 1)
            valor = valor.strip()
            if len(valor) >= 2 and valor[0] == valor[-1] and valor[0] in "\"'":
                valor = valor[1:-1]
            valores[clave.strip()] = valor
    except OSError:
        pass
    usuario = valores.get("GMAIL_USER") or os.environ.get("GMAIL_USER", "")
    clave = valores.get("GMAIL_APP_PASSWORD") or os.environ.get("GMAIL_APP_PASSWORD", "")
    return usuario.strip(), clave


def cargar_config():
    try:
        return json.loads(CONFIG_PATH.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}


def guardar_config(cfg):
    guardable = {k: v for k, v in cfg.items() if k not in ("desde", "hasta", "email")}
    for k in ("desde", "hasta"):
        if cfg.get(k):
            guardable[k] = cfg[k].isoformat()
    try:
        CONFIG_PATH.write_text(json.dumps(guardable, indent=2, ensure_ascii=False), encoding="utf-8")
    except OSError:
        pass


class App(tk.Tk):
    def __init__(self):
        super().__init__()
        self.title("Descargador de QSL desde Gmail")
        self.minsize(760, 640)
        self.cola = queue.Queue()
        self.etiquetas = {}  # visible -> crudo
        self.trabajando = False
        self._cancelar = threading.Event()
        self.ocr = MotorOCR(log=lambda m: self.cola.put(("log", m)))
        cfg = cargar_config()
        self._construir(cfg)
        self.protocol("WM_DELETE_WINDOW", self._cerrar)
        self.after(100, self._atender_cola)

    # ------------------------------------------------------------------ layout
    def _construir(self, cfg):
        pad = {"padx": 6, "pady": 3}
        raiz = ttk.Frame(self, padding=10)
        raiz.pack(fill="both", expand=True)
        raiz.columnconfigure(0, weight=1)

        # Cuenta
        f = ttk.LabelFrame(raiz, text="1. Cuenta de Gmail", padding=6)
        f.grid(row=0, column=0, sticky="ew", **pad)
        f.columnconfigure(0, weight=1)
        self.v_cuenta = tk.StringVar()
        ttk.Label(f, textvariable=self.v_cuenta).grid(row=0, column=0, sticky="w", **pad)
        ttk.Button(f, text="Abrir .env", command=self._abrir_env).grid(row=0, column=1, **pad)
        self.b_conectar = ttk.Button(f, text="Conectar", command=self._conectar)
        self.b_conectar.grid(row=0, column=2, **pad)
        self._mostrar_cuenta()

        # Origen y filtros
        f = ttk.LabelFrame(raiz, text="2. Qué correos procesar", padding=6)
        f.grid(row=1, column=0, sticky="ew", **pad)
        f.columnconfigure(1, weight=1)
        f.columnconfigure(3, weight=1)
        ttk.Label(f, text="Etiqueta / carpeta:").grid(row=0, column=0, sticky="w")
        self.v_etiqueta = tk.StringVar(value=cfg.get("etiqueta", ""))
        self.cb_etiqueta = ttk.Combobox(f, textvariable=self.v_etiqueta, state="readonly")
        self.cb_etiqueta.grid(row=0, column=1, columnspan=3, sticky="ew", **pad)
        if cfg.get("etiqueta"):
            self.etiquetas[cfg["etiqueta"]] = cfg.get("etiqueta_cruda", f'"{cfg["etiqueta"]}"')
            self.cb_etiqueta["values"] = [cfg["etiqueta"]]
        ttk.Label(f, text="Remitente contiene:").grid(row=1, column=0, sticky="w")
        self.v_remitente = tk.StringVar(value=cfg.get("remitente", ""))
        ttk.Entry(f, textvariable=self.v_remitente).grid(row=1, column=1, sticky="ew", **pad)
        ttk.Label(f, text="Asunto contiene:").grid(row=1, column=2, sticky="w")
        self.v_asunto = tk.StringVar(value=cfg.get("asunto", ""))
        ttk.Entry(f, textvariable=self.v_asunto).grid(row=1, column=3, sticky="ew", **pad)

        hoy = dt.date.today()
        self.v_usar_fechas = tk.BooleanVar(value=cfg.get("usar_fechas", True))
        ttk.Checkbutton(f, text="Filtrar por fecha", variable=self.v_usar_fechas,
                        command=self._toggle_fechas).grid(row=2, column=0, sticky="w")
        fr = ttk.Frame(f)
        fr.grid(row=2, column=1, columnspan=3, sticky="w", **pad)
        ttk.Label(fr, text="Desde:").pack(side="left")
        self.e_desde = self._campo_fecha(fr, cfg.get("desde"), hoy - dt.timedelta(days=30))
        self.e_desde.pack(side="left", padx=(4, 16))
        ttk.Label(fr, text="Hasta:").pack(side="left")
        self.e_hasta = self._campo_fecha(fr, cfg.get("hasta"), hoy)
        self.e_hasta.pack(side="left", padx=4)
        self._toggle_fechas()

        # Destino
        f = ttk.LabelFrame(raiz, text="3. Dónde guardar", padding=6)
        f.grid(row=2, column=0, sticky="ew", **pad)
        f.columnconfigure(1, weight=1)
        ttk.Label(f, text="Carpeta destino:").grid(row=0, column=0, sticky="w")
        self.v_destino = tk.StringVar(value=cfg.get("destino", ""))
        ttk.Entry(f, textvariable=self.v_destino).grid(row=0, column=1, sticky="ew", **pad)
        ttk.Button(f, text="Examinar…", command=lambda: self._elegir(self.v_destino)).grid(row=0, column=2, **pad)
        ttk.Label(f, text="Carpeta 'a revisar':").grid(row=1, column=0, sticky="w")
        self.v_revisar = tk.StringVar(value=cfg.get("revisar", ""))
        ttk.Entry(f, textvariable=self.v_revisar).grid(row=1, column=1, sticky="ew", **pad)
        ttk.Button(f, text="Examinar…", command=lambda: self._elegir(self.v_revisar)).grid(row=1, column=2, **pad)
        ttk.Label(f, text="(vacío = subcarpeta _revisar dentro del destino; ahí van las QSL con datos incompletos)",
                  foreground="gray").grid(row=2, column=1, sticky="w")
        fr = ttk.Frame(f)
        fr.grid(row=3, column=0, columnspan=3, sticky="w", **pad)
        ttk.Label(fr, text="Mi indicativo:").pack(side="left")
        self.v_mi = tk.StringVar(value=cfg.get("mi_indicativo", ""))
        ttk.Entry(fr, textvariable=self.v_mi, width=12).pack(side="left", padx=(4, 16))
        ttk.Label(fr, text="Ignorar imágenes menores a (KB):").pack(side="left")
        self.v_min_kb = tk.StringVar(value=str(cfg.get("min_kb", 15)))
        ttk.Entry(fr, textvariable=self.v_min_kb, width=6).pack(side="left", padx=4)

        # Acciones
        f = ttk.Frame(raiz)
        f.grid(row=3, column=0, sticky="ew", **pad)
        f.columnconfigure(3, weight=1)
        self.b_buscar = ttk.Button(f, text="Buscar correos", command=self._buscar)
        self.b_buscar.grid(row=0, column=0, padx=4)
        self.b_procesar = ttk.Button(f, text="Descargar y procesar", command=self._procesar)
        self.b_procesar.grid(row=0, column=1, padx=4)
        self.b_cancelar = ttk.Button(f, text="Cancelar", command=self._cancelar.set, state="disabled")
        self.b_cancelar.grid(row=0, column=2, padx=4)
        self.barra = ttk.Progressbar(f, mode="determinate")
        self.barra.grid(row=0, column=3, sticky="ew", padx=8)

        # Log
        raiz.rowconfigure(4, weight=1)
        self.t_log = ScrolledText(raiz, height=14, state="disabled", font=("Consolas", 9))
        self.t_log.grid(row=4, column=0, sticky="nsew", **pad)

    def _campo_fecha(self, padre, guardada, defecto):
        try:
            valor = dt.date.fromisoformat(guardada) if guardada else defecto
        except ValueError:
            valor = defecto
        if DateEntry:
            e = DateEntry(padre, width=12, date_pattern="dd/mm/yyyy", locale="es_AR")
            e.set_date(valor)
        else:
            e = ttk.Entry(padre, width=12)
            e.insert(0, valor.strftime("%d/%m/%Y"))
        return e

    def _leer_fecha(self, e):
        if DateEntry and isinstance(e, DateEntry):
            return e.get_date()
        return dt.datetime.strptime(e.get().strip(), "%d/%m/%Y").date()

    def _toggle_fechas(self):
        estado = "normal" if self.v_usar_fechas.get() else "disabled"
        for e in (self.e_desde, self.e_hasta):
            e.configure(state=estado)

    def _mostrar_cuenta(self):
        usuario, clave = leer_credenciales()
        if usuario and clave:
            self.v_cuenta.set(f"Cuenta: {usuario}   (credenciales tomadas de .env)")
        else:
            self.v_cuenta.set("⚠ Faltan GMAIL_USER y/o GMAIL_APP_PASSWORD en el archivo .env")

    def _abrir_env(self):
        if not ENV_PATH.exists():
            ENV_PATH.write_text("GMAIL_USER=\nGMAIL_APP_PASSWORD=\n", encoding="utf-8")
        os.startfile(ENV_PATH) if hasattr(os, "startfile") else None

    def _elegir(self, var):
        c = filedialog.askdirectory(initialdir=var.get() or None, title="Elegir carpeta")
        if c:
            var.set(c)

    # ------------------------------------------------------------------ helpers
    def _log(self, msg):
        self.t_log.configure(state="normal")
        self.t_log.insert("end", msg + "\n")
        self.t_log.see("end")
        self.t_log.configure(state="disabled")

    def _atender_cola(self):
        try:
            while True:
                item = self.cola.get_nowait()
                tipo = item[0]
                if tipo == "log":
                    self._log(item[1])
                elif tipo == "progreso":
                    self.barra["maximum"] = max(1, item[2])
                    self.barra["value"] = item[1]
                elif tipo == "etiquetas":
                    self.etiquetas = dict(item[1])
                    nombres = [v for v, _ in item[1]]
                    self.cb_etiqueta["values"] = nombres
                    if self.v_etiqueta.get() not in self.etiquetas:
                        self.v_etiqueta.set("INBOX" if "INBOX" in self.etiquetas else nombres[0])
                elif tipo == "error":
                    messagebox.showerror("Error", item[1])
                elif tipo == "fin":
                    self._set_trabajando(False)
        except queue.Empty:
            pass
        self.after(100, self._atender_cola)

    def _set_trabajando(self, si):
        self.trabajando = si
        st = "disabled" if si else "normal"
        for b in (self.b_conectar, self.b_buscar, self.b_procesar):
            b.configure(state=st)
        self.b_cancelar.configure(state="normal" if si else "disabled")

    def _cfg(self):
        cfg = {
            "email": leer_credenciales()[0],
            "etiqueta": self.v_etiqueta.get(),
            "etiqueta_cruda": self.etiquetas.get(self.v_etiqueta.get(), ""),
            "remitente": self.v_remitente.get().strip(),
            "asunto": self.v_asunto.get().strip(),
            "usar_fechas": self.v_usar_fechas.get(),
            "destino": self.v_destino.get().strip(),
            "revisar": self.v_revisar.get().strip(),
            "mi_indicativo": self.v_mi.get().strip().upper(),
            "min_kb": self.v_min_kb.get().strip() or "0",
            "desde": None, "hasta": None,
        }
        try:
            float(cfg["min_kb"])
        except ValueError:
            raise ValueError("El tamaño mínimo (KB) debe ser un número")
        try:
            cfg["desde"] = self._leer_fecha(self.e_desde)
            cfg["hasta"] = self._leer_fecha(self.e_hasta)
        except ValueError:
            raise ValueError("Fechas inválidas (formato dd/mm/aaaa)")
        if not cfg["usar_fechas"]:
            guardar = dict(cfg)
            cfg["desde"] = cfg["hasta"] = None
            guardar_config(guardar)
        else:
            if cfg["desde"] > cfg["hasta"]:
                raise ValueError("La fecha 'Desde' es posterior a 'Hasta'")
            guardar_config(cfg)
        return cfg

    def _validar(self, necesita_etiqueta=True, necesita_destino=False):
        self._mostrar_cuenta()
        usuario, clave = leer_credenciales()
        if not usuario or not clave.strip():
            raise ValueError(f"Completá GMAIL_USER y GMAIL_APP_PASSWORD en:\n{ENV_PATH}")
        if necesita_etiqueta and not self.etiquetas.get(self.v_etiqueta.get()):
            raise ValueError("Conectá y elegí una etiqueta de Gmail")
        if necesita_destino and not self.v_destino.get().strip():
            raise ValueError("Elegí la carpeta destino")

    def _en_hilo(self, fn):
        self._cancelar.clear()
        self._set_trabajando(True)

        def correr():
            try:
                fn()
            except imaplib.IMAP4.error as e:
                msg = str(e)
                if "AUTHENTICATIONFAILED" in msg.upper() or "Invalid credentials" in msg:
                    msg = ("Gmail rechazó el inicio de sesión.\n\nVerificá que uses una "
                           "'contraseña de aplicación' (no tu clave normal) y que IMAP esté habilitado.\n\n"
                           f"Revisá GMAIL_USER y GMAIL_APP_PASSWORD en:\n{ENV_PATH}")
                self.cola.put(("log", f"ERROR: {e}"))
                self.cola.put(("error", msg))
            except Exception as e:  # noqa: BLE001
                self.cola.put(("log", f"ERROR: {e}"))
                self.cola.put(("error", str(e)))
            finally:
                self.cola.put(("fin",))

        threading.Thread(target=correr, daemon=True).start()

    # ------------------------------------------------------------------ acciones
    def _conectar(self):
        try:
            self._validar(necesita_etiqueta=False)
        except ValueError as e:
            messagebox.showwarning("Falta información", str(e))
            return
        usuario, clave = leer_credenciales()

        def tarea():
            self.cola.put(("log", f"Conectando como {usuario}…"))
            imap = conectar(usuario, clave)
            try:
                et = listar_etiquetas(imap)
            finally:
                imap.logout()
            self.cola.put(("etiquetas", et))
            self.cola.put(("log", f"Conectado. {len(et)} etiquetas disponibles."))

        self._en_hilo(tarea)

    def _buscar(self):
        try:
            self._validar()
            cfg = self._cfg()
        except ValueError as e:
            messagebox.showwarning("Falta información", str(e))
            return
        clave = leer_credenciales()[1]

        def tarea():
            imap = conectar(cfg["email"], clave)
            try:
                uids = buscar_correos(imap, cfg["etiqueta_cruda"], cfg["remitente"],
                                      cfg["asunto"], cfg["desde"], cfg["hasta"])
            finally:
                imap.logout()
            self.cola.put(("log", f"Encontrados {len(uids)} correo(s) con adjuntos en '{cfg['etiqueta']}'."))

        self._en_hilo(tarea)

    def _procesar(self):
        try:
            self._validar(necesita_destino=True)
            cfg = self._cfg()
        except ValueError as e:
            messagebox.showwarning("Falta información", str(e))
            return
        clave = leer_credenciales()[1]
        self._en_hilo(lambda: procesar(
            cfg, clave, self.ocr,
            log=lambda m: self.cola.put(("log", m)),
            progreso=lambda i, n: self.cola.put(("progreso", i, n)),
            cancelado=self._cancelar.is_set,
        ))

    def _cerrar(self):
        if self.trabajando and not messagebox.askyesno("Salir", "Hay un proceso en curso. ¿Salir igual?"):
            return
        try:
            self._cfg()
        except ValueError:
            pass
        self.destroy()


# =============================================================================
#  Main
# =============================================================================

def probar_imagen(ruta, mi_indicativo=""):
    ocr = MotorOCR()
    tokens = ocr.leer(Path(ruta).read_bytes())
    info = extraer_datos(tokens, mi_indicativo)
    print("----- Texto OCR -----")
    print(info["texto"])
    print("----- Datos detectados -----")
    for k in ("fecha", "hora", "distintiva", "banda", "modo"):
        print(f"{k:11}: {info[k]}")
    print("Nombre     :", nombre_archivo(info, Path(ruta).suffix))


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--probar", metavar="IMAGEN", help="hace OCR de una imagen local y muestra los datos")
    ap.add_argument("--mi", default="", help="tu indicativo (para --probar)")
    args = ap.parse_args()
    if args.probar:
        if sys.stdout.encoding and sys.stdout.encoding.lower() != "utf-8":
            sys.stdout.reconfigure(encoding="utf-8")
        probar_imagen(args.probar, args.mi or cargar_config().get("mi_indicativo", ""))
    else:
        App().mainloop()


if __name__ == "__main__":
    main()
