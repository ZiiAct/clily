import type { ImageSource } from './content.types';
import type { ConservationFilter, SpeciesDetail } from './species.types';

/** PRD ScanResult: what the identification API returns for one photo. */
export type ScanResult = {
  id: string;
  imageUri: string;
  speciesId: string;
  commonName: string;
  englishName: string;
  scientificName: string;
  /** 0–1 */
  confidence: number;
  createdAt: string;
  location?: string;
  /** Full AI-generated species profile & distribution so non-encyclopedia organisms render accurately */
  detail: SpeciesDetail;
};

export type GalleryKingdom = 'animalia' | 'plantae' | 'fungi';
export type GalleryHabitat = 'rumahan' | 'perkebunan' | 'darat' | 'air' | 'hutan-kecil' | 'hutan-besar' | 'udara';

/** One photo in "Galeri Fotomu" (a saved scan). */
export type GalleryItem = {
  id: string;
  /** Card label, e.g. "Common Palmfly" */
  title: string;
  /** Polaroid heading, e.g. "Kupu-kupu Common Palmfly" */
  commonName: string;
  scientificName: string;
  photo: ImageSource;
  /** ISO timestamp */
  takenAt: string;
  location?: string;
  kingdom: GalleryKingdom;
  habitat: GalleryHabitat[];
  status: ConservationFilter;
  /** Links to the encyclopedia when the species is known */
  speciesId?: string;
  confidence?: number;
  /** Persisted AI detail & distribution for scanned species */
  scannedDetail?: SpeciesDetail;
};

export type GalleryFilters = {
  kingdom: GalleryKingdom[];
  habitat: GalleryHabitat[];
  status: ConservationFilter[];
};
