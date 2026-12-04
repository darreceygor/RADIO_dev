import { convertFileSrc } from "@tauri-apps/api/core";
import { openPath, revealItemInDir } from "@tauri-apps/plugin-opener";
import { useState } from "react";
import { useAlbums } from "../albumStore";
import { contestList, deleteEntryFile, readCardIntoAlbum } from "../lib/album";
import { BLOCK_ROWS } from "../lib/template";
import type { AlbumEntry } from "../lib/types";
import { useQsl } from "../store";

interface Props {
  entry: AlbumEntry;
  confirmed: boolean;
  onClose: () => void;
  onStatus: (msg: string) => void;
  onOpenCard: (cardId: string) => void;
}

function formatWhen(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleString();
}

export function AlbumDetail({ entry, confirmed, onClose, onStatus, onOpenCard }: Props) {
  const setEntryValue = useAlbums((s) => s.setEntryValue);
  const removeEntry = useAlbums((s) => s.removeEntry);
  const [reading, setReading] = useState(false);
  const allEntries = useAlbums((s) => s.entries);
  const cardExists = useQsl((s) => !!entry.cardId && s.cards.some((c) => c.id === entry.cardId));

  const isSent = entry.kind === "sent";

  const run = async (fn: () => Promise<void>, what: string) => {
    try {
      await fn();
    } catch (err) {
      onStatus(`No se pudo ${what}: ${String(err)}`);
    }
  };

  const reread = async () => {
    setReading(true);
    try {
      const filled = (await readCardIntoAlbum(entry.id)) ?? [];
      onStatus(
        filled.length
          ? `Se completó: ${filled.join(", ")}.`
          : "No se encontraron datos nuevos (los campos ya completados no se modifican).",
      );
    } catch (err) {
      onStatus(`No se pudo leer la tarjeta: ${String(err)}`);
    } finally {
      setReading(false);
    }
  };

  const del = async () => {
    const who = entry.values.to || "esta QSL";
    if (!window.confirm(`¿Eliminar ${who} del álbum? También se borra el archivo guardado.`)) return;
    await deleteEntryFile(entry);
    removeEntry(entry.id);
    onClose();
    onStatus("QSL eliminada del álbum.");
  };

  return (
    <aside className="editor-panel album-detail">
      <div className="section">
        <div className="card-list-head">
          <h3>{isSent ? "QSL enviada" : "QSL recibida"}</h3>
          <button className="btn icon" title="Cerrar" onClick={onClose}>
            ✕
          </button>
        </div>
        <div className="album-preview">
          {entry.fileType === "pdf" ? (
            <span className="album-pdf">PDF</span>
          ) : (
            <img src={convertFileSrc(entry.file)} alt="" draggable={false} />
          )}
        </div>
        {confirmed && <p className="badge-ok inline">✔ Contacto confirmado</p>}
        <p className="hint">
          {isSent ? "Enviada" : "Agregada"}: {formatWhen(entry.addedAt)}
          {isSent && entry.via && ` · por ${entry.via === "mail" ? "mail" : "PNG"}`}
        </p>
        <div className="album-actions">
          <button className="btn small" onClick={() => run(() => openPath(entry.file), "abrir el archivo")}>
            Abrir archivo
          </button>
          <button
            className="btn small"
            onClick={() => run(() => revealItemInDir(entry.file), "abrir la carpeta")}
          >
            Mostrar en carpeta
          </button>
          {isSent && cardExists && (
            <button className="btn small" onClick={() => onOpenCard(entry.cardId!)}>
              Ir a la tarjeta
            </button>
          )}
        </div>
      </div>

      <div className="section">
        <div className="card-list-head">
          <h3>Datos del contacto</h3>
          {!isSent && (
            <button className="btn small" disabled={reading} onClick={reread}>
              {reading ? "Leyendo…" : "Leer de la tarjeta"}
            </button>
          )}
        </div>
        {BLOCK_ROWS.map((r) => (
          <label key={r.key}>
            {r.label}
            <input
              className="text-input"
              value={entry.values[r.key] ?? ""}
              placeholder={r.key === "date" ? "dd/mm/aaaa hh:mm UTC" : r.key === "band" ? "2m, 40m, 70cm…" : ""}
              onChange={(e) =>
                setEntryValue(
                  entry.id,
                  r.key,
                  r.key === "to" ? e.target.value.toUpperCase() : e.target.value,
                )
              }
            />
          </label>
        ))}
        {!isSent && (
          <label>
            Concurso
            <input
              className="text-input"
              list="contest-options"
              placeholder="Ej.: CQ WW DX, Día de la Radio…"
              value={entry.values.contest ?? ""}
              onChange={(e) => setEntryValue(entry.id, "contest", e.target.value)}
            />
            <datalist id="contest-options">
              {contestList(allEntries.filter((e) => e.kind === "received")).map((c) => (
                <option key={c} value={c} />
              ))}
            </datalist>
          </label>
        )}
        {!isSent && (
          <p className="hint">
            Fecha, hora, banda y modo se leen de la imagen al agregarla. Solo se completan los
            campos vacíos: para volver a leer uno, borralo y tocá «Leer de la tarjeta».
          </p>
        )}
        {!isSent && entry.ocrText !== undefined && (
          <details className="ocr-text">
            <summary>Texto leído de la tarjeta</summary>
            <pre>{entry.ocrText || "(no se reconoció texto)"}</pre>
          </details>
        )}
        <p className="hint">
          Se marca como confirmada cuando hay una QSL {isSent ? "recibida" : "enviada"} de la misma
          estación y banda, con fecha a ±1 día.
        </p>
      </div>

      <div className="section">
        <button className="btn danger" onClick={del}>
          Eliminar del álbum
        </button>
      </div>
    </aside>
  );
}
