import { useQsl } from "../store";

export function CardList() {
  const cards = useQsl((s) => s.cards);
  const activeId = useQsl((s) => s.activeId);
  const setActive = useQsl((s) => s.setActive);
  const addCard = useQsl((s) => s.addCard);
  const removeCard = useQsl((s) => s.removeCard);

  return (
    <div className="card-list">
      <div className="card-list-head">
        <h3>Tarjetas ({cards.length})</h3>
        <button className="btn small" onClick={addCard}>
          + Nueva
        </button>
      </div>
      <div className="card-items">
        {cards.length === 0 && <p className="hint">Sin tarjetas todavía.</p>}
        {cards.map((c, i) => {
          const title = c.values.to || `Tarjeta ${i + 1}`;
          return (
            <div
              key={c.id}
              className={"card-item" + (c.id === activeId ? " active" : "")}
              onClick={() => setActive(c.id)}
            >
              <div className="card-item-main">
                <strong>{title}</strong>
                <span className="card-item-sub">
                  {c.values.date || c.values.band || "—"}
                </span>
              </div>
              <button
                className="btn icon danger"
                title="Eliminar"
                onClick={(e) => {
                  e.stopPropagation();
                  removeCard(c.id);
                }}
              >
                ✕
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
}
