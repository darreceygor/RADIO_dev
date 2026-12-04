import { open } from "@tauri-apps/plugin-dialog";
import { BackgroundPicker } from "./BackgroundPicker";
import { BLOCK_ROWS } from "../lib/template";
import type { QslCard, QslField, TextAlign } from "../lib/types";
import { useQsl } from "../store";

const FONT_OPTIONS = [
  "Segoe UI",
  "Arial",
  "Times New Roman",
  "Courier New",
  "Comic Sans MS",
  "Georgia",
];

interface Props {
  card: QslCard;
}

export function EditorPanel({ card }: Props) {
  const template = useQsl((s) => s.template);
  const selectedFieldId = useQsl((s) => s.selectedFieldId);
  const selectField = useQsl((s) => s.selectField);
  const updateField = useQsl((s) => s.updateField);
  const removeField = useQsl((s) => s.removeField);
  const addField = useQsl((s) => s.addField);
  const updateBlock = useQsl((s) => s.updateBlock);
  const addOverlay = useQsl((s) => s.addOverlay);
  const resizeOverlay = useQsl((s) => s.resizeOverlay);
  const removeOverlay = useQsl((s) => s.removeOverlay);
  const setValue = useQsl((s) => s.setValue);
  const myCall = useQsl((s) => s.myCall);
  const setMyCall = useQsl((s) => s.setMyCall);

  const block = template.block;
  const selected: QslField | null =
    template.fields.find((f) => f.id === selectedFieldId) ?? null;

  const pickOverlay = async () => {
    const res = await open({
      multiple: false,
      filters: [
        {
          name: "Imágenes",
          extensions: ["png", "jpg", "jpeg", "webp", "bmp", "gif"],
        },
      ],
    });
    const path = typeof res === "string" ? res : res?.[0];
    if (!path) return;
    addOverlay(path, path.split(/[\\/]/).pop() || "imagen");
  };

  return (
    <aside className="editor-panel">
      <div className="section">
        <h3>Tu indicativo</h3>
        <input
          className="text-input"
          value={myCall}
          placeholder="p. ej. EA1ABC"
          onChange={(e) => setMyCall(e.target.value.toUpperCase())}
        />
      </div>

      <BackgroundPicker />

      <div className="section">
        <h3>Bloque de datos</h3>
        <p className="hint">Arrastra el bloque sobre la tarjeta para posicionarlo.</p>
        <label>
          Color de fondo
          <input
            type="color"
            value={block.bgColor}
            onChange={(e) => updateBlock({ bgColor: e.target.value })}
          />
        </label>
        <label>
          Opacidad del fondo: {Math.round(block.bgOpacity * 100)}%
          <input
            type="range"
            min={0}
            max={100}
            value={Math.round(block.bgOpacity * 100)}
            onChange={(e) =>
              updateBlock({ bgOpacity: Number(e.target.value) / 100 })
            }
          />
        </label>
        <label>
          Color de letra
          <input
            type="color"
            value={block.color}
            onChange={(e) => updateBlock({ color: e.target.value })}
          />
        </label>
        <label>
          Tipografía
          <select
            className="text-input"
            value={block.fontFamily}
            onChange={(e) => updateBlock({ fontFamily: e.target.value })}
          >
            {FONT_OPTIONS.map((f) => (
              <option key={f} value={f}>
                {f}
              </option>
            ))}
          </select>
        </label>
        <div className="row">
          <label>
            Tamaño
            <input
              className="text-input"
              type="number"
              min={12}
              max={120}
              value={block.fontSize}
              onChange={(e) =>
                updateBlock({ fontSize: Number(e.target.value) || 12 })
              }
            />
          </label>
          <label>
            Ancho %
            <input
              className="text-input"
              type="number"
              min={20}
              max={100}
              disabled={block.fullWidth}
              value={Math.round(block.width)}
              onChange={(e) =>
                updateBlock({ width: Number(e.target.value) || 20 })
              }
            />
          </label>
        </div>
        <div className="row">
          <div className="checks">
            <label className="check">
              <input
                type="checkbox"
                checked={block.fullWidth}
                onChange={(e) => updateBlock({ fullWidth: e.target.checked })}
              />
              Ancho completo
            </label>
          </div>
          {block.fullWidth && (
            <label>
              Ubicación
              <select
                className="text-input"
                value={block.vpos}
                onChange={(e) =>
                  updateBlock({ vpos: e.target.value as "top" | "bottom" })
                }
              >
                <option value="top">Arriba</option>
                <option value="bottom">Abajo</option>
              </select>
            </label>
          )}
        </div>
        {block.fullWidth && (
          <p className="hint">
            Los datos se muestran uno al lado del otro a lo ancho de la tarjeta.
          </p>
        )}
        <div className="row">
          <label>
            Alineación
            <select
              className="text-input"
              value={block.align}
              onChange={(e) =>
                updateBlock({ align: e.target.value as TextAlign })
              }
            >
              <option value="left">Izquierda</option>
              <option value="center">Centro</option>
              <option value="right">Derecha</option>
            </select>
          </label>
          <div className="checks">
            <label className="check">
              <input
                type="checkbox"
                checked={block.bold}
                onChange={(e) => updateBlock({ bold: e.target.checked })}
              />
              Negrita
            </label>
            <label className="check">
              <input
                type="checkbox"
                checked={block.visible}
                onChange={(e) => updateBlock({ visible: e.target.checked })}
              />
              Visible
            </label>
          </div>
        </div>
      </div>

      <div className="section">
        <h3>Imágenes sobre el fondo</h3>
        <p className="hint">Se dibujan encima del fondo; arrástralas en la tarjeta.</p>
        <div className="overlay-list">
          {template.overlays.length === 0 && (
            <p className="hint">Sin imágenes superpuestas.</p>
          )}
          {template.overlays.map((o) => (
            <div key={o.id} className="overlay-item">
              <div className="overlay-head">
                <span className="overlay-name" title={o.name}>
                  {o.name}
                </span>
                <button
                  className="btn icon danger"
                  title="Quitar imagen"
                  onClick={() => removeOverlay(o.id)}
                >
                  ✕
                </button>
              </div>
              <label className="overlay-width">
                Ancho: {Math.round(o.width)}%
                <input
                  type="range"
                  min={5}
                  max={100}
                  value={Math.round(o.width)}
                  onChange={(e) =>
                    resizeOverlay(o.id, Number(e.target.value))
                  }
                />
              </label>
            </div>
          ))}
        </div>
        <button className="btn ghost" onClick={pickOverlay}>
          + Agregar imagen
        </button>
      </div>

      <div className="section">
        <h3>Contenido de la tarjeta</h3>
        {BLOCK_ROWS.map((r) => (
          <label key={r.key}>
            {r.label}
            <input
              className="text-input"
              value={card.values[r.key] ?? ""}
              onChange={(e) => setValue(card.id, r.key, e.target.value)}
            />
          </label>
        ))}
      </div>

      <div className="section">
        <h3>Campos libres</h3>
        <p className="hint">Textos sueltos opcionales, también arrastrables.</p>
        <div className="field-list">
          {template.fields.map((f) => (
            <button
              key={f.id}
              className={
                "field-item" + (f.id === selectedFieldId ? " active" : "")
              }
              onClick={() => selectField(f.id === selectedFieldId ? null : f.id)}
            >
              <span>{f.label}</span>
              <span className="field-coords">
                {f.x.toFixed(0)}%, {f.y.toFixed(0)}%
              </span>
            </button>
          ))}
        </div>
        <button className="btn ghost" onClick={addField}>
          + Agregar campo
        </button>

        {selected && (
          <div className="field-editor">
            <label>
              Etiqueta
              <input
                className="text-input"
                value={selected.label}
                onChange={(e) =>
                  updateField(selected.id, { label: e.target.value })
                }
              />
            </label>
            <label>
              Prefijo fijo
              <input
                className="text-input"
                value={selected.prefix}
                placeholder="p. ej. Frec: "
                onChange={(e) =>
                  updateField(selected.id, { prefix: e.target.value })
                }
              />
            </label>
            <div className="row">
              <label>
                Tamaño
                <input
                  className="text-input"
                  type="number"
                  min={12}
                  max={200}
                  value={selected.fontSize}
                  onChange={(e) =>
                    updateField(selected.id, {
                      fontSize: Number(e.target.value) || 12,
                    })
                  }
                />
              </label>
              <label>
                Color
                <input
                  type="color"
                  value={selected.color}
                  onChange={(e) =>
                    updateField(selected.id, { color: e.target.value })
                  }
                />
              </label>
            </div>
            <label>
              Fuente
              <select
                className="text-input"
                value={selected.fontFamily}
                onChange={(e) =>
                  updateField(selected.id, { fontFamily: e.target.value })
                }
              >
                {FONT_OPTIONS.map((f) => (
                  <option key={f} value={f}>
                    {f}
                  </option>
                ))}
              </select>
            </label>
            <div className="row">
              <label>
                Alineación
                <select
                  className="text-input"
                  value={selected.align}
                  onChange={(e) =>
                    updateField(selected.id, {
                      align: e.target.value as TextAlign,
                    })
                  }
                >
                  <option value="left">Izquierda</option>
                  <option value="center">Centro</option>
                  <option value="right">Derecha</option>
                </select>
              </label>
              <div className="checks">
                <label className="check">
                  <input
                    type="checkbox"
                    checked={selected.bold}
                    onChange={(e) =>
                      updateField(selected.id, { bold: e.target.checked })
                    }
                  />
                  Negrita
                </label>
                <label className="check">
                  <input
                    type="checkbox"
                    checked={selected.italic}
                    onChange={(e) =>
                      updateField(selected.id, { italic: e.target.checked })
                    }
                  />
                  Cursiva
                </label>
                <label className="check">
                  <input
                    type="checkbox"
                    checked={selected.visible}
                    onChange={(e) =>
                      updateField(selected.id, { visible: e.target.checked })
                    }
                  />
                  Visible
                </label>
              </div>
            </div>
            <label>
              Texto (valor)
              <input
                className="text-input"
                value={card.values[selected.id] ?? ""}
                onChange={(e) =>
                  setValue(card.id, selected.id, e.target.value)
                }
              />
            </label>
            <button
              className="btn danger"
              onClick={() => removeField(selected.id)}
            >
              Eliminar campo
            </button>
          </div>
        )}
      </div>
    </aside>
  );
}
