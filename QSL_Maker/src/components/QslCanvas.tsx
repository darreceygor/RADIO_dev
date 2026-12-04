import { useEffect, useRef, useState } from "react";
import type { QslCard, QslTemplate } from "../lib/types";
import { CARD_H, CARD_W } from "../lib/types";
import { CardView } from "./CardView";

interface Props {
  card: QslCard;
  template: QslTemplate;
  selectedFieldId: string | null;
  onSelectField: (id: string | null) => void;
  onMoveField: (id: string, x: number, y: number) => void;
  onMoveBlock: (x: number, y: number) => void;
  onMoveOverlay: (id: string, x: number, y: number) => void;
}

export function QslCanvas({
  card,
  template,
  selectedFieldId,
  onSelectField,
  onMoveField,
  onMoveBlock,
  onMoveOverlay,
}: Props) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1);

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => {
      const w = el.clientWidth;
      if (w > 0) setScale(w / CARD_W);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  return (
    <div className="canvas-stage" ref={wrapRef}>
      <div
        className="canvas-scaler"
        style={{
          transform: `scale(${scale})`,
          width: CARD_W,
          height: CARD_H,
        }}
      >
        <CardView
          card={card}
          template={template}
          interactive
          selectedFieldId={selectedFieldId}
          onSelectField={onSelectField}
          onMoveField={onMoveField}
          onMoveBlock={onMoveBlock}
          onMoveOverlay={onMoveOverlay}
        />
      </div>
    </div>
  );
}
