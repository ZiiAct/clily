import { MOCK_SPECIES, MOCK_TAXA } from '../mocks/encyclopedia';
import { MOCK_DISTRIBUTION, MOCK_SPECIES_DETAILS } from '../mocks/speciesDetails';
import type { ImageSource } from '../types/content.types';
import type {
  ConservationFilter,
  DietFilter,
  HabitatFilter,
  IucnStatus,
  PopulationTrend,
  Species,
  SpeciesDetail,
  SpeciesFilters,
  Taxon,
  TraitFilter,
} from '../types/species.types';
import { apiClient } from './apiClient';
import { mockResponse } from './mock';

/**
 * Ensiklopedia API client connected to clily-backend (`/api/species`),
 * with safe fallback to local mock data when offline or for mock-only entries.
 */

type BackendIucnCode = 'LC' | 'NT' | 'VU' | 'EN' | 'CR' | 'DD' | 'NE';

export type BackendSpecies = {
  speciesId: string;
  scientificName: string;
  commonName: string;
  englishName?: string | null;
  orderName: string;
  familyName: string;
  genusName?: string | null;
  characteristics: string;
  habitat: string;
  ecologicalRole: string;
  iucnStatus: BackendIucnCode;
  populationTrend: string | null;
  referenceImageUrl: string | null;
  bugGuideId?: string | null;
  sourceUrl?: string | null;
  updatedAt: string | null;
};

type SpeciesListResponse = {
  message: string;
  count: number;
  data: BackendSpecies[];
};

type SpeciesDetailResponse = {
  message: string;
  data: BackendSpecies;
};

export type TaxonPage = {
  /** The taxon whose children are listed (null = all kingdoms) */
  taxon: Taxon | null;
  /** Path from the kingdom down to `taxon`, for the breadcrumb */
  path: Taxon[];
  children: Taxon[];
  /** Species when `taxon` is a genus */
  species: Species[];
};

const FALLBACK_SPECIES_PHOTO: ImageSource = MOCK_SPECIES[0].photo;

const IUCN_LABEL_MAP: Record<BackendIucnCode, IucnStatus> = {
  LC: 'Least Concern',
  NT: 'Near Threatened',
  VU: 'Vulnerable',
  EN: 'Endangered',
  CR: 'Critically Endangered',
  DD: 'Data Deficient',
  NE: 'Not Evaluated',
};

function mapConservationFilter(code: BackendIucnCode): ConservationFilter {
  if (code === 'CR' || code === 'EN') return 'terancam';
  if (code === 'VU' || code === 'NT') return 'rentan';
  return 'risiko-rendah';
}

function mapPopulationTrend(value: string | null | undefined): PopulationTrend {
  const normalized = (value || '').trim().toLowerCase();
  if (normalized === 'meningkat' || normalized === 'increasing') return 'Meningkat';
  if (normalized === 'menurun' || normalized === 'decreasing') return 'Menurun';
  return 'Stabil';
}

function inferHabitatFilters(habitatText: string): HabitatFilter[] {
  const text = habitatText.toLowerCase();
  const result = new Set<HabitatFilter>();
  if (text.includes('hutan') || text.includes('kanopi') || text.includes('pegunungan')) {
    result.add('hutan');
  }
  if (text.includes('laut') || text.includes('pesisir') || text.includes('karang')) {
    result.add('laut');
  }
  if (text.includes('sungai') || text.includes('danau') || text.includes('rawa') || text.includes('air tawar')) {
    result.add('air-tawar');
  }
  if (
    result.size === 0 ||
    text.includes('padang') ||
    text.includes('kebun') ||
    text.includes('darat') ||
    text.includes('taman') ||
    text.includes('lahan')
  ) {
    result.add('darat');
  }
  return Array.from(result);
}

function inferDietFilters(item: BackendSpecies): DietFilter[] {
  const text = `${item.characteristics} ${item.ecologicalRole}`.toLowerCase();
  if (text.includes('predator') || text.includes('pemangsa') || text.includes('karnivora')) {
    return ['karnivora'];
  }
  if (text.includes('omnivora')) {
    return ['omnivora'];
  }
  return ['herbivora'];
}

function inferTraitFilters(item: BackendSpecies): TraitFilter[] {
  const text = `${item.characteristics} ${item.orderName} ${item.familyName}`.toLowerCase();
  const traits = new Set<TraitFilter>();
  if (
    text.includes('sayap') ||
    text.includes('terbang') ||
    text.includes('lepidoptera') ||
    text.includes('hymenoptera')
  ) {
    traits.add('terbang');
  }
  if (text.includes('nokturnal') || text.includes('malam') || text.includes('ngengat')) {
    traits.add('nokturnal');
  }
  if (text.includes('racun') || text.includes('berbisa') || text.includes('sengat')) {
    traits.add('berbisa');
  }
  return Array.from(traits);
}

function resolveGenusId(item: BackendSpecies): string | null {
  const genus = (item.genusName || item.scientificName.split(/\s+/)[0] || '').trim().toLowerCase();
  const matchedTaxon = MOCK_TAXA.find((t) => t.rank === 'genus' && t.id === genus);
  return matchedTaxon ? matchedTaxon.id : null;
}

function resolvePhoto(item: BackendSpecies): ImageSource {
  if (item.referenceImageUrl && /^https?:\/\//i.test(item.referenceImageUrl)) {
    return { uri: item.referenceImageUrl };
  }
  const mockMatch = MOCK_SPECIES.find((s) => s.id === item.speciesId);
  return mockMatch ? mockMatch.photo : FALLBACK_SPECIES_PHOTO;
}

function mapBackendSpeciesToSpecies(item: BackendSpecies): Species {
  const mockMatch = MOCK_SPECIES.find((s) => s.id === item.speciesId);
  return {
    id: item.speciesId,
    scientificName: item.scientificName,
    commonName: item.commonName,
    genusId: mockMatch?.genusId ?? resolveGenusId(item),
    photo: resolvePhoto(item),
    habitat: mockMatch?.habitat ?? inferHabitatFilters(item.habitat),
    diet: mockMatch?.diet ?? inferDietFilters(item),
    traits: mockMatch?.traits ?? inferTraitFilters(item),
    conservationStatus: mapConservationFilter(item.iucnStatus),
  };
}

function mapBackendSpeciesToDetail(item: BackendSpecies): SpeciesDetail {
  const base = mapBackendSpeciesToSpecies(item);
  const mockDetail = MOCK_SPECIES_DETAILS[item.speciesId];
  const genus = item.genusName || item.scientificName.split(/\s+/)[0] || '-';

  const taxonomy: [string, string][] = [
    ['Kingdom', 'Animalia'],
    ['Filum', 'Arthropoda'],
    ['Kelas', 'Insecta'],
    ['Ordo', item.orderName],
    ['Famili', item.familyName],
    ['Genus', genus],
    ['Spesies', item.scientificName],
  ];

  const descriptionParts = [
    item.characteristics,
    item.habitat ? `Habitat: ${item.habitat}` : '',
    item.ecologicalRole ? `Peran ekologis: ${item.ecologicalRole}` : '',
  ].filter(Boolean);

  const gallery: ImageSource[] =
    item.referenceImageUrl && /^https?:\/\//i.test(item.referenceImageUrl)
      ? [{ uri: item.referenceImageUrl }]
      : mockDetail?.gallery ?? [base.photo];

  return {
    ...base,
    englishName: item.englishName || mockDetail?.englishName || item.commonName,
    gallery,
    taxonomy,
    iucnStatus: IUCN_LABEL_MAP[item.iucnStatus] ?? 'Not Evaluated',
    populationTrend: mapPopulationTrend(item.populationTrend),
    description: descriptionParts.join(' '),
    distribution: {
      map: MOCK_DISTRIBUTION.map,
      hotspots: mockDetail?.hotspots ?? MOCK_DISTRIBUTION.hotspots,
    },
    communityPhotos: mockDetail?.communityPhotos ?? [],
  };
}

const childrenOf = (id: string | null) => MOCK_TAXA.filter((t) => t.parentId === id);

function pathTo(taxon: Taxon): Taxon[] {
  const path: Taxon[] = [];
  let current: Taxon | undefined = taxon;
  while (current) {
    path.unshift(current);
    current = MOCK_TAXA.find((t) => t.id === current?.parentId);
  }
  return path;
}

/**
 * Children of a taxon. Levels with a single child are skipped (Animalia shows
 * the classes of Arthropoda directly, Insecta shows Ordo Lepidoptera), matching Figma.
 */
export async function getTaxonPage(taxonId: string | null): Promise<TaxonPage> {
  let taxon = taxonId ? MOCK_TAXA.find((t) => t.id === taxonId) ?? null : null;
  let children = childrenOf(taxon?.id ?? null);

  while (taxon && taxon.rank !== 'genus' && children.length === 1) {
    taxon = children[0];
    children = childrenOf(taxon.id);
  }

  let species: Species[] = [];
  if (taxon?.rank === 'genus') {
    try {
      const response = await apiClient.get<SpeciesListResponse>('/api/species', {
        params: { q: taxon.name },
      });
      const genusNameLower = taxon.name.toLowerCase();
      species = (response.data.data || [])
        .filter((item) => {
          const g = (item.genusName || item.scientificName.split(/\s+/)[0] || '').toLowerCase();
          return g === genusNameLower;
        })
        .map(mapBackendSpeciesToSpecies);
    } catch {
      species = MOCK_SPECIES.filter((s) => s.genusId === taxon?.id);
    }
  }

  return {
    taxon,
    path: taxon ? pathTo(taxon) : [],
    children,
    species,
  };
}

function getMockSpeciesDetail(id: string): SpeciesDetail | null {
  const species = MOCK_SPECIES.find((s) => s.id === id);
  const detail = MOCK_SPECIES_DETAILS[id];
  if (!species || !detail) return null;

  return {
    ...species,
    englishName: detail.englishName,
    gallery: detail.gallery ?? [species.photo],
    taxonomy: detail.taxonomy,
    iucnStatus: detail.iucnStatus,
    populationTrend: detail.populationTrend,
    description: detail.description,
    distribution: { map: MOCK_DISTRIBUTION.map, hotspots: detail.hotspots ?? MOCK_DISTRIBUTION.hotspots },
    communityPhotos: detail.communityPhotos ?? [],
  };
}

/** GET /api/species/:id — detail, distribution and community photos. */
export async function getSpeciesDetail(id: string): Promise<SpeciesDetail> {
  try {
    const response = await apiClient.get<SpeciesDetailResponse>(`/api/species/${encodeURIComponent(id)}`);
    if (response.data?.data) {
      return mapBackendSpeciesToDetail(response.data.data);
    }
  } catch {
    const fallback = getMockSpeciesDetail(id);
    if (fallback) {
      return mockResponse(fallback);
    }
  }

  const fallback = getMockSpeciesDetail(id);
  if (fallback) {
    return fallback;
  }
  throw new Error(`Spesies "${id}" tidak ditemukan`);
}

const matchesAny = <T,>(selected: T[], values: T[]) =>
  selected.length === 0 || selected.some((v) => values.includes(v));

function applySpeciesFilters(list: Species[], filters: SpeciesFilters): Species[] {
  return list.filter(
    (s) =>
      matchesAny(filters.habitat, s.habitat) &&
      matchesAny(filters.diet, s.diet) &&
      matchesAny(filters.traits, s.traits) &&
      matchesAny(filters.status, [s.conservationStatus]),
  );
}

/** Search by name via GET /api/species?q=..., then apply filters: OR within a group, AND across groups. */
export async function searchSpecies(query: string, filters: SpeciesFilters): Promise<Species[]> {
  const trimmed = query.trim();

  try {
    const response = await apiClient.get<SpeciesListResponse>('/api/species', {
      params: trimmed ? { q: trimmed } : undefined,
    });
    const mapped = (response.data.data || []).map(mapBackendSpeciesToSpecies);
    return applySpeciesFilters(mapped, filters);
  } catch {
    const q = trimmed.toLowerCase();
    const fallback = MOCK_SPECIES.filter(
      (s) => !q || s.scientificName.toLowerCase().includes(q) || s.commonName.toLowerCase().includes(q),
    );
    return mockResponse(applySpeciesFilters(fallback, filters));
  }
}
