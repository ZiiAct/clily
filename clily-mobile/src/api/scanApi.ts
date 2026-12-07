import { MOCK_DISTRIBUTION } from '../mocks/speciesDetails';
import type { ImageSource } from '../types/content.types';
import type { ScanResult } from '../types/scan.types';
import type {
  CommunityPhoto,
  ConservationFilter,
  DietFilter,
  DistributionPoint,
  HabitatFilter,
  IucnStatus,
  PopulationTrend,
  SpeciesDetail,
  TraitFilter,
} from '../types/species.types';
import { apiClient } from './apiClient';

type BackendIucnCode = 'LC' | 'NT' | 'VU' | 'EN' | 'CR' | 'DD' | 'NE';

type IdentifyBugApiResponse = {
  status: 'success' | 'partial_success' | 'error';
  message?: string;
  process_time_seconds?: number;
  data?: {
    species_id?: string;
    speciesId?: string;
    species_name?: string | null;
    scientific_name?: string | null;
    commonName?: string | null;
    englishName?: string | null;
    scientificName?: string | null;
    confidence?: number;
    taxonomy?: {
      kingdom?: string | null;
      phylum?: string | null;
      class?: string | null;
      order?: string | null;
      family?: string | null;
      genus?: string | null;
      species?: string | null;
    } | null;
    description?: string | null;
    habitat?: string | null;
    ecologicalRole?: string | null;
    conservationStatus?: BackendIucnCode;
    populationTrend?: string | null;
    distribution?: {
      summary?: string | null;
      regions?: string[];
      center?: { lat: number; lon: number } | null;
      points?: DistributionPoint[];
      totalObservations?: number;
    } | null;
    communityPhotos?: { id: string; photoUrl: string; author: string }[];
  };
};

const IUCN_LABEL_MAP: Record<BackendIucnCode, IucnStatus> = {
  LC: 'Least Concern',
  NT: 'Near Threatened',
  VU: 'Vulnerable',
  EN: 'Endangered',
  CR: 'Critically Endangered',
  DD: 'Data Deficient',
  NE: 'Not Evaluated',
};

function slugifyId(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function mapConservationFilter(code?: BackendIucnCode): ConservationFilter {
  if (code === 'CR' || code === 'EN') return 'terancam';
  if (code === 'VU' || code === 'NT') return 'rentan';
  return 'risiko-rendah';
}

function mapPopulationTrend(value?: string | null): PopulationTrend {
  const lower = (value || '').trim().toLowerCase();
  if (lower === 'meningkat' || lower === 'increasing') return 'Meningkat';
  if (lower === 'menurun' || lower === 'decreasing') return 'Menurun';
  return 'Stabil';
}

function inferHabitats(text: string): HabitatFilter[] {
  const lower = text.toLowerCase();
  const out = new Set<HabitatFilter>();
  if (lower.includes('hutan') || lower.includes('kanopi') || lower.includes('pohon')) out.add('hutan');
  if (lower.includes('laut') || lower.includes('pesisir') || lower.includes('karang')) out.add('laut');
  if (lower.includes('sungai') || lower.includes('danau') || lower.includes('rawa') || lower.includes('air')) out.add('air-tawar');
  if (out.size === 0 || lower.includes('darat') || lower.includes('tanah') || lower.includes('kebun') || lower.includes('rumah') || lower.includes('padang')) {
    out.add('darat');
  }
  return Array.from(out);
}

function inferDiets(text: string): DietFilter[] {
  const lower = text.toLowerCase();
  if (lower.includes('predator') || lower.includes('pemangsa') || lower.includes('karnivora')) return ['karnivora'];
  if (lower.includes('omnivora') || lower.includes('segala') || lower.includes('semut')) return ['omnivora'];
  return ['herbivora'];
}

function inferTraits(text: string): TraitFilter[] {
  const lower = text.toLowerCase();
  const out = new Set<TraitFilter>();
  if (lower.includes('sayap') || lower.includes('terbang') || lower.includes('lepidoptera')) out.add('terbang');
  if (lower.includes('nokturnal') || lower.includes('malam')) out.add('nokturnal');
  if (lower.includes('bisa') || lower.includes('racun') || lower.includes('sengat')) out.add('berbisa');
  return Array.from(out);
}

function guessMimeType(uri: string): { fileName: string; mimeType: string } {
  const cleaned = uri.split('?')[0] || '';
  const ext = cleaned.split('.').pop()?.toLowerCase();
  if (ext === 'png') return { fileName: `scan_${Date.now()}.png`, mimeType: 'image/png' };
  if (ext === 'webp') return { fileName: `scan_${Date.now()}.webp`, mimeType: 'image/webp' };
  return { fileName: `scan_${Date.now()}.jpg`, mimeType: 'image/jpeg' };
}

/**
 * POST /api/identify-bug (multipart/form-data) — terhubung penuh ke Gemini AI backend.
 * Tidak menggunakan fallback mock kupu-kupu hardcoded; error jaringan/AI diteruskan ke UI.
 */
export async function identifySpecies(imageUri: string): Promise<ScanResult> {
  const formData = new FormData();
  const { fileName, mimeType } = guessMimeType(imageUri);

  formData.append('image', {
    uri: imageUri,
    name: fileName,
    type: mimeType,
  } as unknown as Blob);

  const response = await apiClient.post<IdentifyBugApiResponse>('/api/identify-bug', formData, {
    timeout: 60000,
    headers: {
      'Content-Type': 'multipart/form-data',
    },
  });

  const payload = response.data;
  if (!payload || payload.status === 'error' || !payload.data) {
    throw new Error(payload?.message || 'Organisme tidak dapat diidentifikasi.');
  }

  const data = payload.data;
  const commonName = (data.commonName || data.species_name || data.scientificName || data.scientific_name || 'Organisme Tidak Dikenal').trim();
  const englishName = (data.englishName || data.species_name || commonName).trim();
  const scientificName = (data.scientificName || data.scientific_name || commonName).trim();
  const speciesId = data.speciesId || data.species_id || slugifyId(scientificName || commonName) || `scan-${Date.now()}`;
  const confidence = typeof data.confidence === 'number' ? Math.max(0, Math.min(1, data.confidence)) : 0.75;

  const t = data.taxonomy || {};
  const taxonomy: [string, string][] = [];
  if (t.kingdom) taxonomy.push(['Kingdom', t.kingdom]);
  if (t.phylum) taxonomy.push(['Filum', t.phylum]);
  if (t.class) taxonomy.push(['Kelas', t.class]);
  if (t.order) taxonomy.push(['Ordo', t.order]);
  if (t.family) taxonomy.push(['Famili', t.family]);
  if (t.genus) taxonomy.push(['Genus', t.genus]);
  if (t.species || scientificName) {
    const speciesLabel =
      t.species && t.genus && !t.species.toLowerCase().startsWith(t.genus.toLowerCase())
        ? `${t.genus} ${t.species}`
        : t.species || scientificName;
    taxonomy.push(['Spesies', speciesLabel]);
  }
  if (taxonomy.length === 0) {
    taxonomy.push(['Spesies', scientificName]);
  }

  const descriptionParts = [
    data.description || `adalah spesies ${scientificName} yang berhasil diidentifikasi melalui pemindaian AI.`,
    data.habitat ? `Habitat: ${data.habitat}` : '',
    data.ecologicalRole ? `Peran ekologis: ${data.ecologicalRole}` : '',
  ].filter(Boolean);

  const iucnCode: BackendIucnCode = data.conservationStatus || 'NE';
  const combinedText = `${commonName} ${scientificName} ${data.description || ''} ${data.habitat || ''} ${data.ecologicalRole || ''}`;
  const capturedPhoto: ImageSource = { uri: imageUri };

  const communityPhotos: CommunityPhoto[] = (data.communityPhotos || [])
    .filter((p) => Boolean(p.photoUrl))
    .map((p) => ({
      id: p.id,
      photo: { uri: p.photoUrl },
      author: p.author,
    }));

  const dist = data.distribution || {};
  const detail: SpeciesDetail = {
    id: speciesId,
    scientificName,
    commonName,
    englishName,
    genusId: t.genus ? slugifyId(t.genus) : null,
    photo: capturedPhoto,
    gallery: [capturedPhoto, ...communityPhotos.slice(0, 3).map((c) => c.photo)],
    habitat: inferHabitats(combinedText),
    diet: inferDiets(combinedText),
    traits: inferTraits(combinedText),
    conservationStatus: mapConservationFilter(iucnCode),
    taxonomy,
    iucnStatus: IUCN_LABEL_MAP[iucnCode] ?? 'Not Evaluated',
    populationTrend: mapPopulationTrend(data.populationTrend),
    description: descriptionParts.join(' '),
    distribution: {
      map: MOCK_DISTRIBUTION.map,
      hotspots: [],
      summary: dist.summary || undefined,
      regions: Array.isArray(dist.regions) ? dist.regions : [],
      center: dist.center ?? null,
      points: Array.isArray(dist.points) ? dist.points : [],
      totalObservations: dist.totalObservations ?? (dist.points?.length || 0),
      isDynamic: true,
    },
    communityPhotos,
  };

  return {
    id: `scan-${Date.now()}`,
    imageUri,
    speciesId,
    commonName,
    englishName,
    scientificName,
    confidence,
    createdAt: new Date().toISOString(),
    location: dist.regions?.[0] ? `Sebaran: ${dist.regions[0]}` : undefined,
    detail,
  };
}
