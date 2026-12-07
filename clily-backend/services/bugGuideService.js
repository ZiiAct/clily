const axios = require('axios');

const BUGGUIDE_API_BASE = 'https://bugs.verfasor.com/api';
const DEFAULT_TIMEOUT_MS = 6000;
const DEFAULT_LIMIT = 8;

function normalizeText(value) {
  return String(value ?? '').trim();
}

function slugifySpeciesId(scientificName) {
  return normalizeText(scientificName)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function parseBugGuideScientificName(raw) {
  const genus = normalizeText(raw?.Genus);
  const species = normalizeText(raw?.Species);

  if (!genus || !species) return null;
  if (/^(sp\.?|spp\.?|unknown|unidentified)$/i.test(species)) return null;

  const fullName = species.toLowerCase().startsWith(genus.toLowerCase())
    ? species
    : `${genus} ${species}`;

  if (fullName.split(/\s+/).length < 2) return null;
  return fullName;
}

function buildDefaultConservation(orderName, familyName) {
  const orderLower = normalizeText(orderName).toLowerCase();
  const familyLabel = normalizeText(familyName) || normalizeText(orderName) || 'Insecta';

  if (orderLower === 'lepidoptera') {
    return {
      characteristics: `Serangga bersayap sisik dari famili ${familyLabel} yang mengalami metamorfosis sempurna dan aktif mencari nektar.`,
      habitat: 'Tepi hutan, padang rumput berbunga, semak belukar, dan kebun alami.',
      ecologicalRole: 'Membantu penyerbukan tumbuhan berbunga serta menjadi indikator keanekaragaman hayati lokal.',
      iucnStatus: 'NE',
      populationTrend: null,
    };
  }

  if (orderLower === 'hymenoptera') {
    return {
      characteristics: `Serangga bersayap membran dari famili ${familyLabel} dengan struktur tubuh tersegmen dan antena aktif.`,
      habitat: 'Area vegetasi berbunga, hutan sekunder, kebun, dan lahan pertanian.',
      ecologicalRole: 'Berperan sebagai penyerbuk alami atau pengendali populasi serangga lain dalam ekosistem.',
      iucnStatus: 'NE',
      populationTrend: null,
    };
  }

  if (orderLower === 'coleoptera') {
    return {
      characteristics: `Serangga dari ordo Coleoptera (famili ${familyLabel}) yang memiliki sayap depan mengeras (elitra) sebagai pelindung tubuh.`,
      habitat: 'Lahan terbuka, dedaunan, kulit kayu, kebun, dan hutan sekunder.',
      ecologicalRole: 'Berperan sebagai pengurai bahan organik, penyerbuk, atau predator alami hama tanaman.',
      iucnStatus: 'NE',
      populationTrend: null,
    };
  }

  return {
    characteristics: `Serangga dari ordo ${normalizeText(orderName) || 'Insecta'} famili ${familyLabel} berdasarkan referensi taksonomi BugGuide.`,
    habitat: 'Vegetasi alami, kebun, lahan terbuka, atau tepi hutan sesuai sebaran familinya.',
    ecologicalRole: 'Bagian dari jejaring makanan ekosistem darat dan indikator keanekaragaman serangga.',
    iucnStatus: 'NE',
    populationTrend: null,
  };
}

function mapBugGuideRecordToSpeciesPayload(raw) {
  const scientificName = parseBugGuideScientificName(raw);
  const orderName = normalizeText(raw?.Order);
  const familyName = normalizeText(raw?.Family);

  if (!scientificName || !orderName || !familyName) {
    return null;
  }

  const speciesId = slugifySpeciesId(scientificName);
  if (!speciesId) return null;

  const commonRaw = normalizeText(raw?.CommonName);
  const genusName = normalizeText(raw?.Genus) || scientificName.split(/\s+/)[0] || '';
  const bugGuideId = normalizeText(raw?.BugGuideID) || null;
  const sourceUrl = normalizeText(raw?.URL) || null;
  const defaults = buildDefaultConservation(orderName, familyName);

  return {
    speciesId,
    scientificName,
    commonName: commonRaw || scientificName,
    englishName: commonRaw || null,
    orderName,
    familyName,
    genusName,
    bugGuideId,
    sourceUrl,
    ...defaults,
    referenceImageUrl: null,
  };
}

/**
 * Memanggil https://bugs.verfasor.com/api dengan parameter yang didukung README_insect.md
 * (q, Genus, Species, Family, Order, BugGuideID).
 * Menolak query tanpa filter agar tidak menarik seluruh 40.511 entri sekaligus.
 */
async function fetchBugGuideInsects(params = {}, options = {}) {
  const allowedKeys = ['q', 'Genus', 'Species', 'Family', 'Order', 'BugGuideID'];
  const cleanParams = {};

  for (const key of allowedKeys) {
    const val = normalizeText(params[key]);
    if (val) cleanParams[key] = val;
  }

  if (Object.keys(cleanParams).length === 0) {
    return [];
  }

  const timeout = options.timeout ?? DEFAULT_TIMEOUT_MS;

  try {
    const response = await axios.get(BUGGUIDE_API_BASE, {
      params: cleanParams,
      timeout,
      headers: { Accept: 'application/json' },
    });

    if (!Array.isArray(response.data)) {
      console.warn('⚠️ Respons BugGuide API bukan array, diabaikan.');
      return [];
    }

    return response.data;
  } catch (error) {
    console.warn(`⚠️ Gagal mengakses BugGuide API (${JSON.stringify(cleanParams)}): ${error.message}`);
    return [];
  }
}

async function searchBugGuideSpecies({
  q,
  order,
  family,
  genus,
  species,
  bugGuideId,
  limit = DEFAULT_LIMIT,
  timeout = DEFAULT_TIMEOUT_MS,
} = {}) {
  const rawList = await fetchBugGuideInsects(
    {
      q,
      Order: order,
      Family: family,
      Genus: genus,
      Species: species,
      BugGuideID: bugGuideId,
    },
    { timeout }
  );

  if (rawList.length === 0) return [];

  const deduped = new Map();
  for (const raw of rawList) {
    if (deduped.size >= limit) break;
    const mapped = mapBugGuideRecordToSpeciesPayload(raw);
    if (!mapped || deduped.has(mapped.speciesId)) continue;
    deduped.set(mapped.speciesId, mapped);
  }

  return Array.from(deduped.values());
}

module.exports = {
  BUGGUIDE_API_BASE,
  parseBugGuideScientificName,
  buildDefaultConservation,
  mapBugGuideRecordToSpeciesPayload,
  fetchBugGuideInsects,
  searchBugGuideSpecies,
};
