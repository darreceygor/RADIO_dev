import socket
import sys
import time
from datetime import datetime
import requests

# Configuración de tu estación
CALLSIGN = "LU9EFF-10"
PASSCODE = "16564"  # El passcode de 5 dígitos generado para tu indicativo
SERVER = "rotate.aprs2.net"
PORT = 14580

# Coordenadas (Sierras Bayas / Olavarría)
# Formato APRS: DDMM.hhN/S y DDDMM.hhE/W
LAT_DEC = -36.8998
LON_DEC = -60.2742


def decimal_to_aprs(lat, lon):
  lat_deg = int(abs(lat))
  lat_min = (abs(lat) - lat_deg) * 60
  lon_deg = int(abs(lon))
  lon_min = (abs(lon) - lon_deg) * 60
  lat_str = f"{lat_deg:02d}{lat_min:05.2f}{'S' if lat < 0 else 'N'}"
  lon_str = f"{lon_deg:03d}{lon_min:05.2f}{'W' if lon < 0 else 'E'}"
  if len(lat_str) != 8 or len(lon_str) != 9:
    raise ValueError(f"Coordenadas APRS inválidas: {lat_str}/{lon_str}")
  return lat_str, lon_str


LAT_APRS, LON_APRS = decimal_to_aprs(LAT_DEC, LON_DEC)


def c_to_f(c):
  return round((c * 9 / 5) + 32)


def kmh_to_mph(kmh):
  return round(kmh * 0.621371)


def mm_to_hundredths(mm):
  return round((mm / 25.4) * 100)


def obtener_datos_clima():
  url = (
      "https://api.open-meteo.com/v1/forecast"
      f"?latitude={LAT_DEC}&longitude={LON_DEC}&current=temperature_2m,relative_humidity_2m,"
      "precipitation,surface_pressure,wind_speed_10m,wind_direction_10m,wind_gusts_10m"
  )
  res = requests.get(url, timeout=10).json()["current"]

  wind_dir = f"{int(res['wind_direction_10m']):03d}"
  wind_spd = f"{kmh_to_mph(res['wind_speed_10m']):03d}"
  wind_gst = f"{kmh_to_mph(res['wind_gusts_10m']):03d}"
  temp_f = f"{c_to_f(res['temperature_2m']):03d}"
  rain_1h = f"{mm_to_hundredths(res['precipitation']):03d}"
  hum = (
      f"{int(res['relative_humidity_2m']):02d}"
      if res["relative_humidity_2m"] < 100
      else "00"
  )
  baro = f"{int(res['surface_pressure'] * 10):05d}"

  # Cadena meteorológica estándar APRS: c...s...g...t...r...p...P...h..b.....
  return f"{wind_dir}/{wind_spd}g{wind_gst}t{temp_f}r{rain_1h}p{rain_1h}P{rain_1h}h{hum}b{baro}"


def _login(s, callsign=CALLSIGN):
  login = f"user {callsign} pass {PASSCODE} vers ScriptWX 1.0\r\n"
  s.sendall(login.encode("ascii"))
  s.settimeout(1.0)
  datos = ""
  fin = time.time() + 10
  while time.time() < fin:
    try:
      chunk = s.recv(4096)
    except socket.timeout:
      continue
    if not chunk:
      break
    datos += chunk.decode("ascii", errors="replace")
    if "logresp" in datos:
      break
  if "logresp" not in datos:
    raise ConnectionError(f"Sin respuesta de login de APRS-IS: {datos!r}")
  linea = datos[datos.index("logresp"):].splitlines()[0]
  if "unverified" in linea:
    raise ConnectionError(f"Login no verificado: {linea}")
  if "verified" not in linea:
    raise ConnectionError(f"Login rechazado: {linea}")
  return linea


def _drenar(s, duracion):
  s.settimeout(duracion)
  datos = ""
  while True:
    try:
      chunk = s.recv(4096)
    except socket.timeout:
      break
    if not chunk:
      break
    datos += chunk.decode("ascii", errors="replace")
  return datos


def _abrir_verificador():
  v = socket.create_connection((SERVER, PORT), timeout=15)
  _login(v, "LU9EFF-15")
  filtro = f"#filter b/{CALLSIGN}* r/{LAT_DEC}/{LON_DEC}/50\r\n"
  v.sendall(filtro.encode("ascii"))
  _drenar(v, 1.0)
  return v


def _esperar_paquete(v, trama, timeout=30):
  esperado = trama.split(":", 1)[1].strip()
  v.settimeout(1.0)
  fin = time.time() + timeout
  datos = ""
  while time.time() < fin:
    try:
      chunk = v.recv(4096)
    except socket.timeout:
      continue
    if not chunk:
      break
    datos += chunk.decode("ascii", errors="replace")
    for linea in datos.splitlines():
      if linea.startswith(f"{CALLSIGN}>") and esperado in linea:
        v.close()
        print(f"[{datetime.now()}] Verificado en el feed APRS-IS: {linea}")
        return True
  v.close()
  raise TimeoutError("La baliza no apareció en el feed APRS-IS")


def enviar_baliza(verificar=False):
  wx = obtener_datos_clima()

  # Símbolo /_ corresponde a estación meteorológica
  trama = f"{CALLSIGN}>APRS,TCPIP*:={LAT_APRS}/{LON_APRS}_{wx}\r\n"

  verificador = _abrir_verificador() if verificar else None

  s = socket.create_connection((SERVER, PORT), timeout=15)
  try:
    _login(s)
    s.sendall(trama.encode("ascii"))
    _drenar(s, 1.5)
    try:
      s.shutdown(socket.SHUT_WR)
    except OSError:
      pass
    _drenar(s, 0.5)
  finally:
    s.close()

  print(f"[{datetime.now()}] Baliza enviada: {trama.strip()}")

  if verificador is not None:
    _esperar_paquete(verificador, trama)


if __name__ == "__main__":
  try:
    enviar_baliza(verificar="--verificar" in sys.argv)
  except Exception as e:
    with open("error_aprs.log", "a") as f:
      f.write(f"[{datetime.now()}] Error: {e}\n")
    raise

#  if __name__ == "__main__":
#  INTERVALO = 30 * 60  # 30 minutos

#  while True:
#    try:
#      enviar_baliza()
#    except Exception as e:
#      # Evita que se cierre si la API o internet fallan puntualmente
#      with open("error_aprs.log", "a") as f:
#        f.write(f"[{datetime.now()}] Error: {e}\n")

#    time.sleep(INTERVALO)
