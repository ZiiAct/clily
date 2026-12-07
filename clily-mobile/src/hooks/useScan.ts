import { useCallback } from 'react';

import { identifySpecies } from '../api/scanApi';
import { useGalleryStore } from '../store/galleryStore';
import type { GalleryHabitat, GalleryItem, GalleryKingdom } from '../types/scan.types';
import type { HabitatFilter } from '../types/species.types';

/** Encyclopedia habitats → gallery habitat tags (the gallery filter uses its own Figma groups). */
const HABITAT_TO_GALLERY: Record<HabitatFilter, GalleryHabitat> = {
  darat: 'darat',
  laut: 'air',
  'air-tawar': 'air',
  hutan: 'hutan-kecil',
};

function resolveGalleryKingdom(taxonomy: [string, string][]): GalleryKingdom {
  const raw = (taxonomy.find(([label]) => label.toLowerCase() === 'kingdom')?.[1] ?? 'Animalia').toLowerCase();
  if (raw.includes('plant')) return 'plantae';
  if (raw.includes('fung')) return 'fungi';
  return 'animalia';
}

/**
 * Identify a photo via backend Gemini AI and persist it to "Galeri Fotomu" (galleryStore).
 * Returns the gallery item id, which is also the scan id used by the result screen.
 */
export function useScan() {
  const add = useGalleryStore((s) => s.add);

  return useCallback(
    async (photoUri: string): Promise<string> => {
      const scan = await identifySpecies(photoUri);
      const species = scan.detail;
      const kingdom = resolveGalleryKingdom(species.taxonomy);

      const item: GalleryItem = {
        id: scan.id,
        title: scan.commonName || scan.englishName || scan.scientificName,
        commonName: scan.commonName,
        scientificName: scan.scientificName,
        photo: { uri: scan.imageUri },
        takenAt: scan.createdAt,
        location: scan.location,
        kingdom,
        habitat: [...new Set(species.habitat.map((h) => HABITAT_TO_GALLERY[h]))],
        status: species.conservationStatus,
        speciesId: species.id,
        confidence: scan.confidence,
        scannedDetail: species,
      };
      add(item);
      return item.id;
    },
    [add],
  );
}
