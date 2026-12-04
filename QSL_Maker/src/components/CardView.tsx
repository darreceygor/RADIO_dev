import { convertFileSrc } from "@tauri-apps/api/core";
import { useRef } from "react";
import type { CSSProperties, PointerEvent as ReactPointerEvent } from "react";
import { BLOCK_ROWS } from "../lib/template";
import {
  CARD_H,
  CARD_W,
  type QslCard,
  type QslField,
  type QslTemplate,
} from "../lib/types";

type DragKind = "field" | "block" | "overlay";

interface DragState {
  kind: DragKind;
  id: string | null;
  ox: number;
  oy: number;
}

function backgroundStyle(bg: QslTemplate["background"]): CSSProperties {
  if (bg.kind === "gradient") return { background: bg.css };
  return {
    backgroundImage: `url(${convertFileSrc(bg.path)})`,
    backgroundSize: "cover",
    backgroundPosition: "center",
    backgroundRepeat: "no-repeat",
  };
}

function alignTransform(align: QslField["align"]): string {
  if (align === "center") return "translateX(-50%)";
  if (align === "right") return "translateX(-100%)";
  return "none";
}

function hexToRgba(hex: string, a: number): string {
  let h = hex.replace("#", "");
  if (h.length === 3)
    h = h
      .split("")
      .map((c) => c + c)
      .join("");
  const n = parseInt(h, 16);
  if (Number.isNaN(n)) return `rgba(0, 0, 0, ${a})`;
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${a})`;
}

interface CardViewProps {
  id?: string;
  card: QslCard;
  template: QslTemplate;
  interactive?: boolean;
  selectedFieldId?: string | null;
  onSelectField?: (id: string | null) => void;
  onMoveField?: (id: string, x: number, y: number) => void;
  onMoveBlock?: (x: number, y: number) => void;
  onMoveOverlay?: (id: string, x: number, y: number) => void;
}

export function CardView({
  id,
  card,
  template,
  interactive = false,
  selectedFieldId = null,
  onSelectField,
  onMoveField,
  onMoveBlock,
  onMoveOverlay,
}: CardViewProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<DragState | null>(null);

  const toCardPx = (e: ReactPointerEvent) => {
    const rect = rootRef.current!.getBoundingClientRect();
    const scale = rect.width / CARD_W;
    return {
      x: (e.clientX - rect.left) / scale,
      y: (e.clientY - rect.top) / scale,
    };
  };

  const startDrag = (
    e: ReactPointerEvent,
    kind: DragKind,
    dragId: string | null,
    anchorX: number,
    anchorY: number,
  ) => {
    if (!interactive) return;
    e.preventDefault();
    e.stopPropagation();
    if (kind === "field" && dragId) onSelectField?.(dragId);
    if (kind === "block") onSelectField?.(null);
    const p = toCardPx(e);
    const ax = (anchorX / 100) * CARD_W;
    const ay = (anchorY / 100) * CARD_H;
    dragRef.current = { kind, id: dragId, ox: p.x - ax, oy: p.y - ay };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const onPointerMove = (e: ReactPointerEvent) => {
    const d = dragRef.current;
    if (!d || !interactive) return;
    const p = toCardPx(e);
    const nx = Math.max(0, Math.min(CARD_W, p.x - d.ox));
    const ny = Math.max(0, Math.min(CARD_H, p.y - d.oy));
    const xp = (nx / CARD_W) * 100;
    const yp = (ny / CARD_H) * 100;
    if (d.kind === "field" && d.id) onMoveField?.(d.id, xp, yp);
    else if (d.kind === "block") onMoveBlock?.(xp, yp);
    else if (d.kind === "overlay" && d.id) onMoveOverlay?.(d.id, xp, yp);
  };

  const onPointerUp = (e: ReactPointerEvent) => {
    if (dragRef.current) {
      try {
        e.currentTarget.releasePointerCapture(e.pointerId);
      } catch {
        /* ignore */
      }
      dragRef.current = null;
    }
  };

  const dragHandlers = {
    onPointerMove,
    onPointerUp,
  };

  const b = template.block;
  const rows = BLOCK_ROWS.map((r) => ({ ...r, value: card.values[r.key] ?? "" }));
  const hasAnyValue = rows.some((r) => r.value);
  const showBlock = b.visible && (interactive || hasAnyValue);

  const isFull = b.fullWidth;
  const justify =
    b.align === "left" ? "start" : b.align === "right" ? "end" : "center";

  const blockStyle: CSSProperties = {
    background: hexToRgba(b.bgColor, b.bgOpacity),
    color: b.color,
    fontFamily: b.fontFamily,
    fontSize: b.fontSize,
    fontWeight: b.bold ? 700 : 400,
    ...(isFull
      ? {
          left: 0,
          width: "100%",
          top: b.vpos === "top" ? 0 : undefined,
          bottom: b.vpos === "bottom" ? 0 : undefined,
          display: "grid",
          gridTemplateColumns: rows
            .map((r) => (r.key === "comments" ? "minmax(0, 1fr)" : "auto"))
            .join(" "),
          justifyContent: justify,
          textAlign: b.align,
        }
      : {
          left: `${b.x}%`,
          top: `${b.y}%`,
          width: `${b.width}%`,
          transform: alignTransform(b.align),
          textAlign: b.align,
        }),
  };

  return (
    <div
      id={id}
      ref={rootRef}
      className={"card-view" + (interactive ? " interactive" : "")}
      style={{
        width: CARD_W,
        height: CARD_H,
        ...backgroundStyle(template.background),
      }}
      onPointerDown={() => interactive && onSelectField?.(null)}
    >
      {template.overlays.map((o) => (
        <img
          key={o.id}
          className="card-overlay"
          src={convertFileSrc(o.path)}
          alt=""
          draggable={false}
          style={{
            left: `${o.x}%`,
            top: `${o.y}%`,
            width: `${o.width}%`,
          }}
          onPointerDown={(e) => startDrag(e, "overlay", o.id, o.x, o.y)}
          {...dragHandlers}
        />
      ))}

      {showBlock && (
        <div
          className={"card-block" + (isFull ? " full" : "")}
          style={blockStyle}
          onPointerDown={
            isFull ? undefined : (e) => startDrag(e, "block", null, b.x, b.y)
          }
          {...(isFull ? {} : dragHandlers)}
        >
          {isFull &&
            rows.map((r) => (
              <div key={r.key} className="block-cell">
                <div className="block-head">{r.label}</div>
                <div className="block-val">
                  {r.value ||
                    (interactive ? <em className="placeholder">—</em> : " ")}
                </div>
              </div>
            ))}
          {!isFull && rows.map((r) => (
            <div key={r.key} className="block-row">
              {interactive && !r.value ? (
                <em className="placeholder">{r.label}</em>
              ) : (
                <>
                  {r.label}: {r.value}
                </>
              )}
            </div>
          ))}
        </div>
      )}

      {template.fields.map((f) => {
        if (!f.visible) return null;
        const value = card.values[f.id] ?? "";
        if (!interactive && !value && !f.prefix) return null;
        const isEmpty = !value;
        return (
          <span
            key={f.id}
            className={
              "card-field" +
              (interactive && selectedFieldId === f.id ? " selected" : "") +
              (interactive && isEmpty ? " empty" : "")
            }
            style={{
              left: `${f.x}%`,
              top: `${f.y}%`,
              fontSize: f.fontSize,
              color: f.color,
              fontWeight: f.bold ? 700 : 400,
              fontStyle: f.italic ? "italic" : "normal",
              fontFamily: f.fontFamily,
              textAlign: f.align,
              transform: alignTransform(f.align),
            }}
            onPointerDown={(e) => startDrag(e, "field", f.id, f.x, f.y)}
            {...dragHandlers}
          >
            {interactive && isEmpty ? (
              <em className="placeholder">{f.label}</em>
            ) : (
              <>
                {f.prefix}
                {value}
              </>
            )}
          </span>
        );
      })}
    </div>
  );
}
