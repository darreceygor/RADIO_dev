import { useState } from "react";
import { openUrl } from "@tauri-apps/plugin-opener";
import { useAlbums } from "./albumStore";
import { AdifImport } from "./components/AdifImport";
import { AlbumView } from "./components/AlbumView";
import { CardList } from "./components/CardList";
import { CardView } from "./components/CardView";
import { EditorPanel } from "./components/EditorPanel";
import { QslCanvas } from "./components/QslCanvas";
import {
  buildMailto,
  pickDirectory,
  renderCardPng,
  saveDataUrl,
  saveDataUrlToDir,
} from "./lib/export";
import { archiveSentPng, deleteEntryFile } from "./lib/album";
import { cardFileName } from "./lib/template";
import type { QslCard } from "./lib/types";
import { activeCard, useQsl } from "./store";
import "./App.css";

function nextFrames(n = 2): Promise<void> {
  return new Promise((resolve) => {
    let left = n;
    const tick = () => {
      left -= 1;
      if (left <= 0) resolve();
      else requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
}

type View = "designer" | "sent" | "received";

export default function App() {
  const state = useQsl();
  const albumEntries = useAlbums((s) => s.entries);
  const upsertSent = useAlbums((s) => s.upsertSent);
  const [view, setView] = useState<View>("designer");
  const card = activeCard(state);
  const [stageIds, setStageIds] = useState<string[]>([]);
  const [status, setStatus] = useState("");
  const [exporting, setExporting] = useState(false);

  const say = (msg: string) => {
    setStatus(msg);
    window.setTimeout(() => setStatus((s) => (s === msg ? "" : s)), 6000);
  };

  const withStage = async (ids: string[], fn: () => Promise<void>) => {
    setStageIds(ids);
    await nextFrames(3);
    try {
      await fn();
    } finally {
      setStageIds([]);
    }
  };

  const stageNode = (id: string): HTMLElement | null =>
    document.getElementById(`export-${id}`);

  /** Guarda en el álbum de Enviadas una copia reducida. Un error acá no cancela la exportación. */
  const archiveSent = async (png: string, c: QslCard, via: "png" | "mail") => {
    try {
      const entry = await archiveSentPng(png, c, via);
      const prev = upsertSent(entry);
      if (prev) await deleteEntryFile(prev);
      return true;
    } catch (err) {
      console.error(err);
      return false;
    }
  };

  const exportActive = async () => {
    if (!card || exporting) return;
    setExporting(true);
    try {
      await withStage([card.id], async () => {
        await nextFrames(2);
        const node = stageNode(card.id);
        if (!node) throw new Error("Nodo de exportación no encontrado");
        const png = await renderCardPng(node);
        const saved = await saveDataUrl(png, cardFileName(card));
        if (!saved) {
          say("Exportación cancelada.");
          return;
        }
        const archived = await archiveSent(png, card, "png");
        say(
          archived
            ? "PNG guardado y archivado en Enviadas."
            : "PNG guardado (no se pudo archivar en Enviadas).",
        );
      });
    } catch (err) {
      say(`Error al exportar: ${String(err)}`);
    } finally {
      setExporting(false);
    }
  };

  const exportAll = async () => {
    if (state.cards.length === 0 || exporting) return;
    setExporting(true);
    try {
      const dir = await pickDirectory();
      if (!dir) {
        say("Exportación cancelada.");
        return;
      }
      await withStage(
        state.cards.map((c) => c.id),
        async () => {
          let ok = 0;
          for (const c of state.cards) {
            const node = stageNode(c.id);
            if (!node) continue;
            const png = await renderCardPng(node);
            await saveDataUrlToDir(png, dir, cardFileName(c));
            await archiveSent(png, c, "png");
            ok += 1;
            say(`Exportando ${ok}/${state.cards.length}…`);
          }
          say(`${ok} PNG(s) guardados en la carpeta elegida y archivados en Enviadas.`);
        },
      );
    } catch (err) {
      say(`Error al exportar: ${String(err)}`);
    } finally {
      setExporting(false);
    }
  };

  const sendMail = async () => {
    if (!card || exporting) return;
    const url = buildMailto(card.values, state.myCall);
    try {
      await openUrl(url);
    } catch (err) {
      say(`No se pudo abrir el correo: ${String(err)}`);
      return;
    }
    setExporting(true);
    try {
      await withStage([card.id], async () => {
        await nextFrames(2);
        const node = stageNode(card.id);
        if (!node) throw new Error("Nodo de exportación no encontrado");
        const png = await renderCardPng(node);
        await archiveSent(png, card, "mail");
      });
      say("Cliente de correo abierto — adjuntá el PNG exportado. Archivada en Enviadas.");
    } catch (err) {
      say(`Correo abierto, pero no se pudo archivar en Enviadas: ${String(err)}`);
    } finally {
      setExporting(false);
    }
  };

  const nSent = albumEntries.filter((e) => e.kind === "sent").length;
  const nReceived = albumEntries.length - nSent;

  const openCard = (cardId: string) => {
    state.setActive(cardId);
    setView("designer");
  };

  return (
    <div className="app">
      <header className="topbar">
        <div className="topbar-left">
          <div className="brand">QSL Manager</div>
          <nav className="tabs">
            <button
              className={"tab" + (view === "designer" ? " active" : "")}
              onClick={() => setView("designer")}
            >
              Diseñador
            </button>
            <button
              className={"tab" + (view === "sent" ? " active" : "")}
              onClick={() => setView("sent")}
            >
              Enviadas ({nSent})
            </button>
            <button
              className={"tab" + (view === "received" ? " active" : "")}
              onClick={() => setView("received")}
            >
              Recibidas ({nReceived})
            </button>
          </nav>
        </div>
        {view === "designer" && (
        <div className="actions">
          <AdifImport onStatus={say} />
          <button
            className="btn primary"
            disabled={!card || exporting}
            onClick={exportActive}
          >
            Descargar PNG
          </button>
          <button
            className="btn"
            disabled={state.cards.length === 0 || exporting}
            onClick={exportAll}
          >
            Exportar todas ({state.cards.length})
          </button>
          <button className="btn" disabled={!card || exporting} onClick={sendMail}>
            Enviar por mail
          </button>
        </div>
        )}
      </header>

      {view !== "designer" ? (
        <>
          <AlbumView key={view} kind={view} onStatus={say} onOpenCard={openCard} />
          {status && <div className="status floating">{status}</div>}
        </>
      ) : (
      <div className="body">
        <aside className="sidebar">
          <CardList />
        </aside>

        <main className="workspace">
          {card ? (
            <QslCanvas
              card={card}
              template={state.template}
              selectedFieldId={state.selectedFieldId}
              onSelectField={state.selectField}
              onMoveField={state.moveField}
              onMoveBlock={state.moveBlock}
              onMoveOverlay={state.moveOverlay}
            />
          ) : (
            <div className="empty">
              <p>Crea una tarjeta o importa un archivo ADIF para empezar.</p>
              <button className="btn primary" onClick={state.addCard}>
                + Nueva tarjeta
              </button>
            </div>
          )}
          {status && <div className="status">{status}</div>}
        </main>

        {card && <EditorPanel card={card} />}
      </div>
      )}

      <div className="export-stage" aria-hidden>
        {stageIds.map((id) => {
          const c = state.cards.find((x) => x.id === id);
          if (!c) return null;
          return (
            <CardView key={id} id={`export-${id}`} card={c} template={state.template} />
          );
        })}
      </div>
    </div>
  );
}
