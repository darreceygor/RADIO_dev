import { create } from "zustand";
import { persist } from "zustand/middleware";
import type {
  OverlayImage,
  QslBlock,
  QslCard,
  QslField,
  QslTemplate,
} from "./lib/types";
import { freqToBand } from "./lib/adif";
import { defaultBlock, defaultTemplate, newCard, uid } from "./lib/template";

interface QslState {
  template: QslTemplate;
  cards: QslCard[];
  activeId: string | null;
  selectedFieldId: string | null;
  myCall: string;

  setTemplate: (t: QslTemplate) => void;
  setBackground: (t: QslTemplate["background"]) => void;
  moveField: (id: string, x: number, y: number) => void;
  updateField: (id: string, patch: Partial<QslField>) => void;
  addField: () => void;
  removeField: (id: string) => void;
  selectField: (id: string | null) => void;

  updateBlock: (patch: Partial<QslBlock>) => void;
  moveBlock: (x: number, y: number) => void;

  addOverlay: (path: string, name: string) => void;
  moveOverlay: (id: string, x: number, y: number) => void;
  resizeOverlay: (id: string, width: number) => void;
  removeOverlay: (id: string) => void;

  setActive: (id: string) => void;
  addCard: () => void;
  removeCard: (id: string) => void;
  setValue: (cardId: string, key: string, value: string) => void;
  addCards: (cards: QslCard[]) => void;
  setMyCall: (call: string) => void;
}

export const useQsl = create<QslState>()(
  persist(
    (set) => ({
      template: defaultTemplate(),
      cards: [],
      activeId: null,
      selectedFieldId: null,
      myCall: "",

      setTemplate: (t) => set({ template: t }),
      setBackground: (bg) =>
        set((s) => ({ template: { ...s.template, background: bg } })),
      moveField: (id, x, y) =>
        set((s) => ({
          template: {
            ...s.template,
            fields: s.template.fields.map((f) =>
              f.id === id ? { ...f, x, y } : f,
            ),
          },
        })),
      updateField: (id, patch) =>
        set((s) => ({
          template: {
            ...s.template,
            fields: s.template.fields.map((f) =>
              f.id === id ? { ...f, ...patch } : f,
            ),
          },
        })),
      addField: () => {
        const f: QslField = {
          id: uid("field"),
          label: "Texto libre",
          prefix: "",
          x: 40,
          y: 45,
          fontSize: 36,
          color: "#ffffff",
          bold: false,
          italic: false,
          fontFamily: "Segoe UI",
          align: "left",
          visible: true,
        };
        set((s) => ({
          template: { ...s.template, fields: [...s.template.fields, f] },
          selectedFieldId: f.id,
        }));
      },
      removeField: (id) =>
        set((s) => ({
          template: {
            ...s.template,
            fields: s.template.fields.filter((f) => f.id !== id),
          },
          selectedFieldId:
            s.selectedFieldId === id ? null : s.selectedFieldId,
        })),
      selectField: (id) => set({ selectedFieldId: id }),

      updateBlock: (patch) =>
        set((s) => ({
          template: {
            ...s.template,
            block: { ...s.template.block, ...patch },
          },
        })),
      moveBlock: (x, y) =>
        set((s) => ({
          template: { ...s.template, block: { ...s.template.block, x, y } },
        })),

      addOverlay: (path, name) =>
        set((s) => {
          const o: OverlayImage = {
            id: uid("ov"),
            path,
            name,
            x: 35,
            y: 35,
            width: 30,
          };
          return { template: { ...s.template, overlays: [...s.template.overlays, o] } };
        }),
      moveOverlay: (id, x, y) =>
        set((s) => ({
          template: {
            ...s.template,
            overlays: s.template.overlays.map((o) =>
              o.id === id ? { ...o, x, y } : o,
            ),
          },
        })),
      resizeOverlay: (id, width) =>
        set((s) => ({
          template: {
            ...s.template,
            overlays: s.template.overlays.map((o) =>
              o.id === id ? { ...o, width } : o,
            ),
          },
        })),
      removeOverlay: (id) =>
        set((s) => ({
          template: {
            ...s.template,
            overlays: s.template.overlays.filter((o) => o.id !== id),
          },
        })),

      setActive: (id) => set({ activeId: id, selectedFieldId: null }),
      addCard: () =>
        set((s) => {
          const c = newCard();
          return { cards: [...s.cards, c], activeId: c.id };
        }),
      removeCard: (id) =>
        set((s) => {
          const cards = s.cards.filter((c) => c.id !== id);
          const activeId =
            s.activeId === id ? (cards[0]?.id ?? null) : s.activeId;
          return { cards, activeId };
        }),
      setValue: (cardId, key, value) =>
        set((s) => ({
          cards: s.cards.map((c) =>
            c.id === cardId
              ? { ...c, values: { ...c.values, [key]: value } }
              : c,
          ),
        })),
      addCards: (newCards) =>
        set((s) => {
          if (newCards.length === 0) return {};
          const cards = [...s.cards, ...newCards];
          return {
            cards,
            activeId: s.activeId ?? newCards[0].id,
          };
        }),
      setMyCall: (call) => set({ myCall: call }),
    }),
    {
      name: "qsl-maker-store-v2",
      partialize: (s) => ({
        template: s.template,
        cards: s.cards,
        activeId: s.activeId,
        myCall: s.myCall,
      }),
      merge: (persisted, current) => {
        const p = persisted as Partial<QslState> | undefined;
        const tpl = p?.template as QslTemplate | undefined;
        const template: QslTemplate = tpl
          ? {
              ...defaultTemplate(),
              ...tpl,
              fields: tpl.fields ?? [],
              block: { ...defaultBlock(), ...(tpl.block ?? {}) },
              overlays: tpl.overlays ?? [],
            }
          : defaultTemplate();
        const cards = (p?.cards ?? []).map((c) => {
          const values = { ...newCard().values, ...c.values };
          // tarjetas guardadas antes de existir "band": derivarla de la frecuencia
          if (!values.band && values.freq) values.band = freqToBand(values.freq);
          return { ...c, values };
        });
        return {
          ...current,
          ...p,
          template,
          cards,
          selectedFieldId: null,
        };
      },
    },
  ),
);

export function activeCard(s: QslState): QslCard | null {
  return s.cards.find((c) => c.id === s.activeId) ?? s.cards[0] ?? null;
}
