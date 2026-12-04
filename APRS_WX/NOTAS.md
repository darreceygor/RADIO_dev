# APRS_WX — notas de la sesión (2026-11-05)

Retomar mañana por acá. Este archivo resume el estado y lo que falta.

## Archivo principal

- `C:\Users\darreceygor\Desktop\RC\APRS_WX\aprs_wx_beacon.py`

## Estación

- CALLSIGN: `LU9EFF-10` (evaluar pasar a `-13`, SSID de estación meteorológica; `-10` es iGate).
- PASSCODE: `16564` (verificado en vivo: `# logresp LU9EFF verified, server T2CAEAST`).
- Coordenadas: 36.8998 S / 60.2742 W → APRS `3653.99S` / `06016.45W`.
- Servidor: `rotate.aprs2.net:14580`.

## Bugs corregidos

1. Las coordenadas estaban en grados decimales (paquete inválido). Ahora se derivan con `decimal_to_aprs()`.
2. La longitud manual `6016.45W` tenía 8 caracteres (faltaba el 0 inicial); correcto: `06016.45W` (9).
3. El script no leía el `logresp` ni drenaba el socket: cerraba con datos sin leer (RST en Windows) y
   mostraba "Baliza enviada" falsamente. Ahora: handshake con verificación, CRLF, drenaje y shutdown limpio.
4. `--verificar` debe loguearse como `LU9EFF-15` (no `LU9EFF`), si no APRS-IS no devuelve los paquetes
   propios. Corregido y probado: el paquete apareció en el feed.

## Prueba end-to-end

Paquete confirmado en APRS-IS:

```
LU9EFF-10>APRS,TCPIP*,qAC,T2CSNGRAD:=3653.99S/06016.45W_262/008g017t060r000p000P000h64b09925
```

## Decisión tomada

Opción: **solo teléfono** — Termux + script → APRS-IS (sin RF). UV-82/APRSdroid no se usan para transmitir.

## Plan Termux (pendiente de ejecutar)

1. Termux desde F-Droid (no Play Store). Opcional: Termux:Boot y Termux:API.
2. `pkg update -y && pkg upgrade -y`; `pkg install -y python`; `pip install requests`; `termux-setup-storage`.
3. Copiar `aprs_wx_beacon.py` a `~/` y probar: `python ~/aprs_wx_beacon.py --verificar`.
4. Programar:
   `termux-job-scheduler -s ~/aprs_wx_beacon.py --job-id 4711 --period-ms 1800000 --network any --persisted true --battery-not-low false`
   Alternativa: `tmux` + `termux-wake-lock` + loop de 1800 s.
5. Batería: Termux sin restricciones; autoinicio del fabricante; *phantom process killer* en Android 12+.
6. Verificar con `tail` del log y en aprs.fi cada 30 min.

## Pendiente de definir

- Marca/modelo y versión de Android.
- Termux ya instalado y desde dónde.
- Wi-Fi fija o datos móviles.
- Mantener `LU9EFF-10` o cambiar a `-13`.
- ¿Arranque automático tras reinicio?
- Mejoras al script: reintentos/backoff, validación HTTP 200, logging con rotación.

## Limitación

Sin internet no hay baliza (no hay RF). No transmitir con el mismo callsign desde APRSdroid.
