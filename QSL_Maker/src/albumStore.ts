import { create } from "zustand";
import { persist } from "zustand/middleware";
import type { AlbumEntry } from "./lib/types";

interface AlbumState {
  entries: AlbumEntry[];
  /** Agrega una enviada; si ya hay una de la misma tarjeta, la reemplaza y devuelve la anterior. */
  upsertSent: (entry: AlbumEntry) => AlbumEntry | null;
  addReceived: (entries: AlbumEntry[]) => void;
  setEntryValue: (id: string, key: string, value: string) => void;
  updateEntry: (id: string, patch: Partial<AlbumEntry>) => void;
  removeEntry: (id: string) => void;
}

export const useAlbums = create<AlbumState>()(
  persist(
    (set, get) => ({
      entries: [],
      upsertSent: (entry) => {
        const prev =
          get().entries.find(
            (e) => e.kind === "sent" && !!entry.cardId && e.cardId === entry.cardId,
          ) ?? null;
        set((s) => ({
          entries: prev
            ? s.entries.map((e) => (e.id === prev.id ? entry : e))
            : [...s.entries, entry],
        }));
        return prev;
      },
      addReceived: (list) => set((s) => ({ entries: [...s.entries, ...list] })),
      setEntryValue: (id, key, value) =>
        set((s) => ({
          entries: s.entries.map((e) =>
            e.id === id ? { ...e, values: { ...e.values, [key]: value } } : e,
          ),
        })),
      updateEntry: (id, patch) =>
        set((s) => ({
          entries: s.entries.map((e) => (e.id === id ? { ...e, ...patch } : e)),
        })),
      removeEntry: (id) =>
        set((s) => ({ entries: s.entries.filter((e) => e.id !== id) })),
    }),
    { name: "qsl-maker-albums-v1" },
  ),
);
