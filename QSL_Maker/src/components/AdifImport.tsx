import { useRef, useState } from "react";
import { parseAdif, qsoToValues } from "../lib/adif";
import { newCard } from "../lib/template";
import { useQsl } from "../store";

interface Props {
  onStatus: (msg: string) => void;
}

export function AdifImport({ onStatus }: Props) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const addCards = useQsl((s) => s.addCards);

  const handleFile = async (file: File) => {
    setBusy(true);
    try {
      const text = await file.text();
      const qsos = parseAdif(text);
      if (qsos.length === 0) {
        onStatus("No se encontraron QSOs en el archivo ADIF.");
        return;
      }
      const cards = qsos.map((qso) => {
        const c = newCard();
        return { ...c, values: { ...c.values, ...qsoToValues(qso) } };
      });
      addCards(cards);
      onStatus(`${cards.length} QSO(s) importados como tarjetas.`);
    } catch (err) {
      onStatus(`Error al leer el ADIF: ${String(err)}`);
    } finally {
      setBusy(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  };

  return (
    <>
      <input
        ref={inputRef}
        type="file"
        accept=".adi,.adif,text/plain"
        hidden
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) handleFile(f);
        }}
      />
      <button
        className="btn"
        disabled={busy}
        onClick={() => inputRef.current?.click()}
        title="Importar QSOs desde un archivo ADIF"
      >
        Importar ADIF
      </button>
    </>
  );
}
