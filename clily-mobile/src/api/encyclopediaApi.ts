import { MOCK_SPECIES, MOCK_TAXA } from '../mocks/encyclopedia';
import { MOCK_DISTRIBUTION, MOCK_SPECIES_DETAILS } from '../mocks/speciesDetails';
import { useGalleryStore } from '../store/galleryStore';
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
 * with dynamic taxonomy tree merging and safe fallback to local mock data.
 */

type BackendIucnCode = 'LC' | 'NT' | 'VU' | 'EN' | 'CR' | 'DD' | 'NE';

export type BackendSpecies = {
  speciesId: string;
  scientificName: string;
  commonName: string;
  englishName?: string | null;
  kingdomName?: string | null;
  phylumName?: string | null;
  className?: string | null;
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
  /** Species when `taxon` is a genus (or leaf taxon with direct species) */
  species: Species[];
};

type NormalizedSpeciesEntry = {
  species: Species;
  kingdomName: string;
  phylumName: string;
  className: string;
  orderName: string;
  familyName: string;
  genusName: string;
};

const FALLBACK_SPECIES_PHOTO: ImageSource = MOCK_SPECIES[0].photo;
const SPECIES_CACHE_TTL_MS = 60_000;

let cachedBackendSpecies: { fetchedAt: number; items: BackendSpecies[] } | null = null;

const IUCN_LABEL_MAP: Record<BackendIucnCode, IucnStatus> = {
  LC: 'Least Concern',
  NT: 'Near Threatened',
  VU: 'Vulnerable',
  EN: 'Endangered',
  CR: 'Critically Endangered',
  DD: 'Data Deficient',
  NE: 'Not Evaluated',
};

const FAMILY_GROUP_MAP: Record<string, string> = {
  nymphalidae: 'Kupu-Kupu',
  papilionidae: 'Kupu-Kupu',
  lycaenidae: 'Kupu-Kupu',
  pieridae: 'Kupu-Kupu',
  saturniidae: 'Ngengat',
  sphingidae: 'Ngengat',
  noctuidae: 'Ngengat',
  apidae: 'Lebah',
  vespidae: 'Tawon',
  formicidae: 'Semut',
};

function slugifyTaxonId(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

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
  const genus = (item.genusName || item.scientificName.split(/\s+/)[0] || '').trim();
  const slug = slugifyTaxonId(genus);
  return slug || null;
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
    ['Kingdom', item.kingdomName || 'Animalia'],
    ['Filum', item.phylumName || 'Arthropoda'],
    ['Kelas', item.className || 'Insecta'],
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

function getTaxonomyRowValue(taxonomy: [string, string][] | undefined, label: string): string {
  if (!taxonomy) return '';
  const target = label.toLowerCase();
  const row = taxonomy.find(([key]) => key.toLowerCase() === target);
  return row ? row[1].trim() : '';
}

function buildMockSpeciesEntries(): NormalizedSpeciesEntry[] {
  return MOCK_SPECIES.map((species) => {
    const detail = MOCK_SPECIES_DETAILS[species.id];
    const tax = detail?.taxonomy;
    const genusFallback = species.scientificName.split(/\s+/)[0] || '';
    return {
      species: {
        ...species,
        genusId: species.genusId ?? slugifyTaxonId(getTaxonomyRowValue(tax, 'Genus') || genusFallback),
      },
      kingdomName: getTaxonomyRowValue(tax, 'Kingdom') || 'Animalia',
      phylumName: getTaxonomyRowValue(tax, 'Filum') || 'Arthropoda',
      className: getTaxonomyRowValue(tax, 'Kelas') || 'Insecta',
      orderName: getTaxonomyRowValue(tax, 'Ordo') || 'Lepidoptera',
      familyName: getTaxonomyRowValue(tax, 'Famili') || 'Nymphalidae',
      genusName: getTaxonomyRowValue(tax, 'Genus') || genusFallback,
    };
  });
}

async function fetchAllBackendSpecies(): Promise<BackendSpecies[]> {
  if (cachedBackendSpecies && Date.now() - cachedBackendSpecies.fetchedAt < SPECIES_CACHE_TTL_MS) {
    return cachedBackendSpecies.items;
  }

  const response = await apiClient.get<SpeciesListResponse>('/api/species');
  const items = Array.isArray(response.data?.data) ? response.data.data : [];
  cachedBackendSpecies = { fetchedAt: Date.now(), items };
  return items;
}

function buildTaxaAndEntriesFromBackend(
  backendItems: BackendSpecies[],
  includeMocks = true,
): { taxa: Taxon[]; entries: NormalizedSpeciesEntry[] } {
  const entriesById = new Map<string, NormalizedSpeciesEntry>();

  if (includeMocks) {
    for (const mockEntry of buildMockSpeciesEntries()) {
      entriesById.set(mockEntry.species.id, mockEntry);
    }
  }

  for (const item of backendItems) {
    const mapped = mapBackendSpeciesToSpecies(item);
    const genusName = (item.genusName || item.scientificName.split(/\s+/)[0] || '').trim();
    entriesById.set(mapped.id, {
      species: { ...mapped, genusId: slugifyTaxonId(genusName) || mapped.genusId },
      kingdomName: item.kingdomName || 'Animalia',
      phylumName: item.phylumName || 'Arthropoda',
      className: item.className || 'Insecta',
      orderName: item.orderName || '',
      familyName: item.familyName || '',
      genusName,
    });
  }

  const taxaById = new Map<string, Taxon>();
  for (const baseTaxon of MOCK_TAXA) {
    taxaById.set(baseTaxon.id, { ...baseTaxon });
  }

  const ensureTaxon = (taxon: Taxon) => {
    const existing = taxaById.get(taxon.id);
    if (!existing) {
      taxaById.set(taxon.id, taxon);
      return;
    }
    if (!existing.image && taxon.image) {
      taxaById.set(taxon.id, { ...existing, image: taxon.image });
    }
  };

  for (const entry of entriesById.values()) {
    const kingdomId = slugifyTaxonId(entry.kingdomName);
    const phylumId = slugifyTaxonId(entry.phylumName);
    const classId = slugifyTaxonId(entry.className);
    const orderId = slugifyTaxonId(entry.orderName);
    const familyId = slugifyTaxonId(entry.familyName);
    const genusId = slugifyTaxonId(entry.genusName);

    if (kingdomId) {
      ensureTaxon({ id: kingdomId, name: entry.kingdomName, rank: 'kingdom', parentId: null });
    }
    if (phylumId && kingdomId) {
      ensureTaxon({ id: phylumId, name: entry.phylumName, rank: 'phylum', parentId: kingdomId });
    }
    if (classId && phylumId) {
      ensureTaxon({ id: classId, name: entry.className, rank: 'class', parentId: phylumId });
    }
    if (orderId && classId) {
      ensureTaxon({ id: orderId, name: entry.orderName, rank: 'order', parentId: classId });
    }
    if (familyId && orderId) {
      ensureTaxon({
        id: familyId,
        name: entry.familyName,
        rank: 'family',
        parentId: orderId,
        group: FAMILY_GROUP_MAP[familyId] ?? entry.orderName,
      });
    }
    if (genusId && familyId) {
      ensureTaxon({
        id: genusId,
        name: entry.genusName,
        rank: 'genus',
        parentId: familyId,
        image: entry.species.photo,
      });
    }
  }

  return {
    taxa: Array.from(taxaById.values()),
    entries: Array.from(entriesById.values()),
  };
}

async function loadCombinedTaxonomy(): Promise<{
  taxa: Taxon[];
  entries: NormalizedSpeciesEntry[];
  backendItems: BackendSpecies[];
  isBackendOnline: boolean;
}> {
  let backendItems: BackendSpecies[] = [];
  let isBackendOnline = false;

  try {
    backendItems = await fetchAllBackendSpecies();
    isBackendOnline = true;
  } catch {
    isBackendOnline = false;
  }

  const { taxa, entries } = buildTaxaAndEntriesFromBackend(backendItems, true);

  return {
    taxa,
    entries,
    backendItems,
    isBackendOnline,
  };
}

function pathTo(taxon: Taxon, taxa: Taxon[]): Taxon[] {
  const path: Taxon[] = [];
  let current: Taxon | undefined = taxon;
  while (current) {
    path.unshift(current);
    current = taxa.find((t) => t.id === current?.parentId);
  }
  return path;
}

function matchEntriesForTaxon(taxon: Taxon, entries: NormalizedSpeciesEntry[]): Species[] {
  const targetId = taxon.id.toLowerCase();
  return entries
    .filter((entry) => {
      switch (taxon.rank) {
        case 'kingdom':
          return slugifyTaxonId(entry.kingdomName) === targetId;
        case 'phylum':
          return slugifyTaxonId(entry.phylumName) === targetId;
        case 'class':
          return slugifyTaxonId(entry.className) === targetId;
        case 'order':
          return slugifyTaxonId(entry.orderName) === targetId;
        case 'family':
          return slugifyTaxonId(entry.familyName) === targetId;
        case 'genus':
          return slugifyTaxonId(entry.genusName) === targetId;
      }
    })
    .map((entry) => entry.species);
}

/**
 * Children of a taxon built dynamically from backend `/api/species` + Figma taxonomy.
 * Levels with a single child are skipped automatically unless it is already a genus.
 */
export async function getTaxonPage(taxonId: string | null): Promise<TaxonPage> {
  let { taxa, entries, backendItems } = await loadCombinedTaxonomy();
  const getChildrenOf = (list: Taxon[], id: string | null) => list.filter((t) => t.parentId === id);

  let taxon = taxonId ? taxa.find((t) => t.id === taxonId) ?? null : null;
  let children = getChildrenOf(taxa, taxon?.id ?? null);

  while (taxon && taxon.rank !== 'genus' && children.length === 1) {
    taxon = children[0];
    children = getChildrenOf(taxa, taxon.id);
  }

  let species: Species[] = [];

  if (taxon?.rank === 'genus') {
    const localMatches = matchEntriesForTaxon(taxon, entries);
    if (localMatches.length > 0) {
      species = localMatches;
    } else {
      try {
        const response = await apiClient.get<SpeciesListResponse>('/api/species', {
          params: { genus: taxon.name },
        });
        const fetched = response.data.data || [];
        if (fetched.length > 0) {
          cachedBackendSpecies = {
            fetchedAt: Date.now(),
            items: [...backendItems, ...fetched],
          };
        }
        const genusNameLower = taxon.name.toLowerCase();
        species = fetched
          .filter((item) => {
            const g = (item.genusName || item.scientificName.split(/\s+/)[0] || '').toLowerCase();
            return g === genusNameLower;
          })
          .map(mapBackendSpeciesToSpecies);
      } catch {
        species = MOCK_SPECIES.filter((s) => s.genusId === taxon?.id);
      }
    }
  } else if (taxon && children.length === 0) {
    // Dynamically fetch species for any family/order/class/phylum/kingdom that has no local children yet
    // and build its child taxa (e.g. Genus tiles for Saturniidae/Papilionidae/Lycaenidae/etc.) from the API response!
    try {
      const paramKey =
        taxon.rank === 'phylum'
          ? 'phylum'
          : taxon.rank === 'class'
            ? 'className'
            : taxon.rank === 'order'
              ? 'order'
              : taxon.rank === 'family'
                ? 'family'
                : 'q';
      const response = await apiClient.get<SpeciesListResponse>('/api/species', {
        params: { [paramKey]: taxon.name },
      });
      const fetched = response.data.data || [];

      if (fetched.length > 0) {
        const mergedMap = new Map<string, BackendSpecies>();
        for (const item of [...backendItems, ...fetched]) {
          mergedMap.set(item.speciesId, item);
        }
        const mergedBackend = Array.from(mergedMap.values());
        cachedBackendSpecies = { fetchedAt: Date.now(), items: mergedBackend };

        const rebuilt = buildTaxaAndEntriesFromBackend(mergedBackend, true);
        taxa = rebuilt.taxa;
        entries = rebuilt.entries;
        children = getChildrenOf(taxa, taxon.id);

        if (children.length === 0) {
          species = fetched.map(mapBackendSpeciesToSpecies);
        }
      } else {
        species = matchEntriesForTaxon(taxon, entries);
      }
    } catch {
      species = matchEntriesForTaxon(taxon, entries);
    }
  }

  return {
    taxon,
    path: taxon ? pathTo(taxon, taxa) : [],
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
  // Check recently AI-scanned species first if not yet in backend Firestore.
  const scannedMatch = useGalleryStore.getState().findBySpeciesId(id);

  try {
    const response = await apiClient.get<SpeciesDetailResponse>(`/api/species/${encodeURIComponent(id)}`);
    if (response.data?.data) {
      const backendDetail = mapBackendSpeciesToDetail(response.data.data);
      // Enrich backend detail with AI scan photo & dynamic distribution if this species was just scanned.
      if (scannedMatch?.scannedDetail) {
        return {
          ...backendDetail,
          gallery: scannedMatch.scannedDetail.gallery.length > 0 ? scannedMatch.scannedDetail.gallery : backendDetail.gallery,
          distribution: scannedMatch.scannedDetail.distribution.isDynamic
            ? scannedMatch.scannedDetail.distribution
            : backendDetail.distribution,
        };
      }
      return backendDetail;
    }
  } catch {
    if (scannedMatch?.scannedDetail) {
      return scannedMatch.scannedDetail;
    }
    const fallback = getMockSpeciesDetail(id);
    if (fallback) {
      return mockResponse(fallback);
    }
  }

  if (scannedMatch?.scannedDetail) {
    return scannedMatch.scannedDetail;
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

function searchLocalMockSpecies(query: string): Species[] {
  const q = query.toLowerCase();
  if (!q) return MOCK_SPECIES;
  return MOCK_SPECIES.filter((s) => {
    if (s.scientificName.toLowerCase().includes(q) || s.commonName.toLowerCase().includes(q)) {
      return true;
    }
    const detail = MOCK_SPECIES_DETAILS[s.id];
    if (!detail) return false;
    if (detail.englishName.toLowerCase().includes(q)) return true;
    return detail.taxonomy.some(([, val]) => val.toLowerCase().includes(q));
  });
}

/** Search by name or taxonomy rank via GET /api/species?q=..., then apply filters. */
export async function searchSpecies(query: string, filters: SpeciesFilters): Promise<Species[]> {
  const trimmed = query.trim();

  try {
    const response = await apiClient.get<SpeciesListResponse>('/api/species', {
      params: trimmed ? { q: trimmed } : undefined,
    });
    const mapped = (response.data.data || []).map(mapBackendSpeciesToSpecies);
    if (mapped.length > 0 || !trimmed) {
      return applySpeciesFilters(mapped, filters);
    }
    // Also check mock taxonomy entries (e.g. Chordata/Aves/Mammalia) if Firestore has insect-only records.
    const localFallback = searchLocalMockSpecies(trimmed);
    return applySpeciesFilters(localFallback, filters);
  } catch {
    const fallback = searchLocalMockSpecies(trimmed);
    return mockResponse(applySpeciesFilters(fallback, filters));
  }
}
