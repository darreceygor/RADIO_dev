import { open } from "@tauri-apps/plugin-dialog";
import { DEFAULT_BACKGROUNDS } from "../lib/template";
import type { Background } from "../lib/types";
import { useQsl } from "../store";

export function BackgroundPicker() {
  const background = useQsl((s) => s.template.background);
  const setBackground = useQsl((s) => s.setBackground);

  const pickImage = async () => {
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
    const bg: Background = {
      kind: "image",
      path,
      name: path.split(/[\\/]/).pop() || "imagen",
    };
    setBackground(bg);
  };

  return (
    <div className="section">
      <h3>Fondo</h3>
      <div className="bg-swatches">
        {DEFAULT_BACKGROUNDS.map((bg) => (
          <button
            key={bg.id}
            title={bg.name}
            className={
              "swatch" +
              (background.kind === "gradient" && background.id === bg.id
                ? " active"
                : "")
            }
            style={
              bg.kind === "gradient"
                ? { background: bg.css }
                : { background: "#333" }
            }
            onClick={() => setBackground(bg)}
          />
        ))}
        <button
          className={
            "swatch swatch-file" +
            (background.kind === "image" ? " active" : "")
          }
          onClick={pickImage}
          title="Elegir imagen de fondo"
        >
          {background.kind === "image" ? background.name : "📁"}
        </button>
      </div>
      <p className="hint">Fondo actual: {background.name}</p>
    </div>
  );
}
