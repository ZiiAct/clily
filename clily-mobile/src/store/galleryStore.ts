import AsyncStorage from '@react-native-async-storage/async-storage';
import { create } from 'zustand';

import { MOCK_GALLERY } from '../mocks/gallery';
import { MOCK_DISTRIBUTION } from '../mocks/speciesDetails';
import type { GalleryFilters, GalleryItem } from '../types/scan.types';

const STORAGE_KEY = 'clily_user_gallery_v1';
const EMPTY: GalleryFilters = { kingdom: [], habitat: [], status: [] };

type GalleryState = {
  /** User-scanned items persisted locally (newest first). */
  scannedItems: GalleryItem[];
  /** Combined gallery: user scans on top, followed by Figma seed items. */
  items: GalleryItem[];
  hydrated: boolean;
  applied: GalleryFilters;
  draft: GalleryFilters;
  hydrate: () => Promise<void>;
  add: (item: GalleryItem) => void;
  findById: (id: string) => GalleryItem | undefined;
  findBySpeciesId: (speciesId: string) => GalleryItem | undefined;
  toggle: (group: keyof GalleryFilters, value: string) => void;
  startEditing: () => void;
  apply: () => void;
  reset: () => void;
};

function sanitizeForStorage(item: GalleryItem): GalleryItem {
  // Replace non-serializable numeric asset IDs (e.g. bundled map image) safely before JSON stringify.
  if (!item.scannedDetail) return item;
  return {
    ...item,
    scannedDetail: {
      ...item.scannedDetail,
      distribution: {
        ...item.scannedDetail.distribution,
        map: typeof item.scannedDetail.distribution.map === 'number' ? { uri: '' } : item.scannedDetail.distribution.map,
      },
    },
  };
}

function restoreFromStorage(raw: GalleryItem): GalleryItem {
  if (!raw.scannedDetail) return raw;
  const distMap = raw.scannedDetail.distribution?.map;
  const restoredMap =
    !distMap || (typeof distMap === 'object' && 'uri' in distMap && !distMap.uri)
      ? MOCK_DISTRIBUTION.map
      : distMap;
  return {
    ...raw,
    scannedDetail: {
      ...raw.scannedDetail,
      distribution: {
        ...raw.scannedDetail.distribution,
        map: restoredMap,
      },
    },
  };
}

async function persistScannedItems(items: GalleryItem[]): Promise<void> {
  try {
    const payload = items.map(sanitizeForStorage);
    await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
  } catch {
    // Non-fatal: keep in-memory state if storage is unavailable
  }
}

export const useGalleryStore = create<GalleryState>((set, get) => ({
  scannedItems: [],
  items: MOCK_GALLERY,
  hydrated: false,
  applied: EMPTY,
  draft: EMPTY,
  hydrate: async () => {
    if (get().hydrated) return;
    try {
      const raw = await AsyncStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          const restored = parsed.map(restoreFromStorage);
          set({
            scannedItems: restored,
            items: [...restored, ...MOCK_GALLERY],
            hydrated: true,
          });
          return;
        }
      }
    } catch {
      // Ignore corrupted cache and fall back to default gallery
    }
    set({ hydrated: true });
  },
  add: (item) =>
    set((state) => {
      const nextScanned = [item, ...state.scannedItems.filter((existing) => existing.id !== item.id)];
      void persistScannedItems(nextScanned);
      return {
        scannedItems: nextScanned,
        items: [...nextScanned, ...MOCK_GALLERY],
      };
    }),
  findById: (id) => get().items.find((i) => i.id === id),
  findBySpeciesId: (speciesId) => {
    const target = speciesId.trim().toLowerCase();
    return get().scannedItems.find((i) => i.speciesId?.toLowerCase() === target && i.scannedDetail);
  },
  toggle: (group, value) =>
    set((state) => {
      const current = state.draft[group] as string[];
      const next = current.includes(value) ? current.filter((v) => v !== value) : [...current, value];
      return { draft: { ...state.draft, [group]: next } };
    }),
  startEditing: () => set((state) => ({ draft: state.applied })),
  apply: () => set((state) => ({ applied: state.draft })),
  reset: () => set({ applied: EMPTY, draft: EMPTY }),
}));

const matchesAny = (selected: string[], values: string[]) =>
  selected.length === 0 || selected.some((v) => values.includes(v));

/** OR within a group, AND across groups (same rule as the Ensiklopedia filter). */
export function filterGallery(items: GalleryItem[], f: GalleryFilters): GalleryItem[] {
  return items.filter(
    (i) => matchesAny(f.kingdom, [i.kingdom]) && matchesAny(f.habitat, i.habitat) && matchesAny(f.status, [i.status]),
  );
}

export const hasGalleryFilters = (f: GalleryFilters) => f.kingdom.length + f.habitat.length + f.status.length > 0;
