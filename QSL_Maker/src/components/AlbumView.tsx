import { convertFileSrc } from "@tauri-apps/api/core";
import { open } from "@tauri-apps/plugin-dialog";
import { useMemo, useState } from "react";
import { useAlbums } from "../albumStore";
import {
  RECEIVED_EXTENSIONS,
  buildConfirmations,
  entrySortKey,
  NO_CONTEST,
  contestList,
  importReceived,
  normContest,
  readCardIntoAlbum,
} from "../lib/album";
import type { AlbumKind } from "../lib/types";
import { AlbumDetail } from "./AlbumDetail";

type ConfFilter = "all" | "confirmed" | "pending";

interface Props {
  kind: AlbumKind;
  onStatus: (msg: string) => void;
  onOpenCard: (cardId: string) => void;
}

export function AlbumView({ kind, onStatus, onOpenCard }: Props) {
  const entries = useAlbums((s) => s.entries);
  const addReceived = useAlbums((s) => s.addReceived);
  const [query, setQuery] = useState("");
  const [band, setBand] = useState("");
  const [contest, setContest] = useState("");
  const [conf, setConf] = useState<ConfFilter>("all");
  const [newestFirst, setNewestFirst] = useState(true);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const confirmed = useMemo(
    () =>
      buildConfirmations(
        entries.filter((e) => e.kind === "sent"),
        entries.filter((e) => e.kind === "received"),
      ),
    [entries],
  );

  const mine = useMemo(() => entries.filter((e) => e.kind === kind), [entries, kind]);

  const bands = useMemo(
    () =>
      Array.from(new Set(mine.map((e) => (e.values.band ?? "").trim()).filter(Boolean))).sort(),
    [mine],
  );

  // Concursos cargados (sin distinguir mayúsculas), para el filtro.
  const contests = useMemo(() => contestList(mine), [mine]);

  const shown = useMemo(() => {
    const q = query.trim().toUpperCase();
    const list = mine.filter((e) => {
      if (q && !(e.values.to ?? "").toUpperCase().includes(q)) return false;
      if (band && (e.values.band ?? "").trim() !== band) return false;
      if (contest === NO_CONTEST && (e.values.contest ?? "").trim()) return false;
      if (contest && contest !== NO_CONTEST && normContest(e.values.contest) !== normContest(contest))
        return false;
      if (conf === "confirmed" && !confirmed.has(e.id)) return false;
      if (conf === "pending" && confirmed.has(e.id)) return false;
      return true;
    });
    list.sort((a, b) => (entrySortKey(a) - entrySortKey(b)) * (newestFirst ? -1 : 1));
    return list;
  }, [mine, query, band, contest, conf, confirmed, newestFirst]);

  const selected = mine.find((e) => e.id === selectedId) ?? null;
  const nConfirmed = mine.filter((e) => confirmed.has(e.id)).length;

  const addFiles = async () => {
    const res = await open({
      multiple: true,
      filters: [{ name: "QSL (imagen o PDF)", extensions: RECEIVED_EXTENSIONS }],
    });
    if (!res) return;
    const paths = Array.isArray(res) ? res : [res];
    if (paths.length === 0) return;
    setBusy(true);
    try {
      const list = await importReceived(paths);
      addReceived(list);
      setSelectedId(list[0]?.id ?? null);
      // Leer cada tarjeta con OCR (de a una, el motor de Windows es secuencial).
      let read = 0;
      let failed = 0;
      for (const [i, entry] of list.entries()) {
        onStatus(`Leyendo tarjeta ${i + 1} de ${list.length}…`);
        try {
          const filled = await readCardIntoAlbum(entry.id);
          if (filled?.length) read += 1;
        } catch (err) {
          console.error(err);
          failed += 1;
        }
      }
      onStatus(
        `${list.length} QSL agregada(s); se leyeron datos de ${read}.` +
          (failed ? ` ${failed} no se pudieron leer.` : "") +
          " Revisá los datos en el panel.",
      );
    } catch (err) {
      onStatus(`Error al agregar las QSL: ${String(err)}`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="album-body">
      <main className="album-main">
        <div className="album-toolbar">
          <input
            className="text-input"
            placeholder="Buscar indicativo…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <select className="text-input" value={band} onChange={(e) => setBand(e.target.value)}>
            <option value="">Todas las bandas</option>
            {bands.map((b) => (
              <option key={b} value={b}>
                {b}
              </option>
            ))}
          </select>
          {kind === "received" && (
            <select
              className="text-input"
              value={contest}
              onChange={(e) => setContest(e.target.value)}
            >
              <option value="">Todos los concursos</option>
              <option value={NO_CONTEST}>Sin concurso</option>
              {contests.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          )}
          <select
            className="text-input"
            value={conf}
            onChange={(e) => setConf(e.target.value as ConfFilter)}
          >
            <option value="all">Todas</option>
            <option value="confirmed">Confirmadas</option>
            <option value="pending">Pendientes</option>
          </select>
          <button className="btn" onClick={() => setNewestFirst((v) => !v)}>
            {newestFirst ? "↓ Más recientes" : "↑ Más antiguas"}
          </button>
          <span className="album-count">
            {shown.length} de {mine.length} · {nConfirmed} confirmada(s)
          </span>
          {kind === "received" && (
            <button className="btn primary" disabled={busy} onClick={addFiles}>
              + Agregar QSL recibida
            </button>
          )}
        </div>

        {mine.length === 0 ? (
          <div className="empty">
            {kind === "sent" ? (
              <p>
                Todavía no enviaste QSL. Se agregan solas al descargar el PNG,
                exportar todas o enviar por mail.
              </p>
            ) : (
              <>
                <p>Agregá las QSL que recibiste (imágenes o PDF).</p>
                <button className="btn primary" disabled={busy} onClick={addFiles}>
                  + Agregar QSL recibida
                </button>
              </>
            )}
          </div>
        ) : shown.length === 0 ? (
          <p className="hint">Ninguna QSL coincide con el filtro.</p>
        ) : (
          <div className="album-grid">
            {shown.map((e) => (
              <button
                key={e.id}
                className={"album-tile" + (e.id === selectedId ? " active" : "")}
                onClick={() => setSelectedId(e.id)}
              >
                <div className="album-thumb">
                  {e.fileType === "pdf" ? (
                    <span className="album-pdf">PDF</span>
                  ) : (
                    <img src={convertFileSrc(e.file)} alt="" loading="lazy" draggable={false} />
                  )}
                  {confirmed.has(e.id) && <span className="badge-ok">✔ Confirmada</span>}
                </div>
                <div className="album-meta">
                  <strong>{e.values.to || "Sin indicativo"}</strong>
                  <span>
                    {[e.values.date, e.values.band, e.values.mode, e.values.contest]
                      .filter(Boolean)
                      .join(" · ") ||
                      "—"}
                  </span>
                </div>
              </button>
            ))}
          </div>
        )}
      </main>

      {selected ? (
        <AlbumDetail
          entry={selected}
          confirmed={confirmed.has(selected.id)}
          onClose={() => setSelectedId(null)}
          onStatus={onStatus}
          onOpenCard={onOpenCard}
        />
      ) : (
        <aside className="editor-panel">
          <p className="hint">Elegí una QSL para ver y editar sus datos.</p>
        </aside>
      )}
    </div>
  );
}
