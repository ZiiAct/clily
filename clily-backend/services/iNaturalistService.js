const axios = require('axios');
const { buildDefaultConservation } = require('./bugGuideService');

const INAT_API_BASE = 'https://api.inaturalist.org/v1';
const DEFAULT_TIMEOUT_MS = 7000;
const DEFAULT_LIMIT = 10;

function normalizeText(value) {
  return String(value ?? '').trim();
}

function slugifySpeciesId(scientificName) {
  return normalizeText(scientificName)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function mapInatConservationStatus(statusObj) {
  const code = normalizeText(statusObj?.status).toUpperCase();
  const valid = ['LC', 'NT', 'VU', 'EN', 'CR', 'DD', 'NE'];
  return valid.includes(code) ? code : 'NE';
}

function extractAncestorByRank(ancestors, rank) {
  if (!Array.isArray(ancestors)) return '';
  const match = ancestors.find((a) => normalizeText(a?.rank).toLowerCase() === rank);
  return normalizeText(match?.name);
}

/**
 * Resolve a taxon (phylum/class/order/family/genus/query) via iNaturalist API
 * and return normalized species records ready to cache into Firestore.
 */
async function searchINaturalistSpecies({
  q,
  phylum,
  className,
  order,
  family,
  genus,
  limit = DEFAULT_LIMIT,
  timeout = DEFAULT_TIMEOUT_MS,
} = {}) {
  const lookup =
    (genus && { query: genus, rank: 'genus' }) ||
    (family && { query: family, rank: 'family' }) ||
    (order && { query: order, rank: 'order' }) ||
    (className && { query: className, rank: 'class' }) ||
    (phylum && { query: phylum, rank: 'phylum' }) ||
    (q && { query: q, rank: undefined });

  if (!lookup || !normalizeText(lookup.query)) {
    return [];
  }

  try {
    // 1. Find the target taxon id
    const searchParams = {
      q: normalizeText(lookup.query),
      per_page: 5,
      locale: 'id',
    };
    if (lookup.rank) searchParams.rank = lookup.rank;

    const taxonRes = await axios.get(`${INAT_API_BASE}/taxa`, {
      params: searchParams,
      timeout,
      headers: { Accept: 'application/json' },
    });

    const candidates = Array.isArray(taxonRes.data?.results) ? taxonRes.data.results : [];
    if (candidates.length === 0) return [];

    const exact =
      candidates.find((c) => normalizeText(c.name).toLowerCase() === normalizeText(lookup.query).toLowerCase()) ||
      candidates[0];

    let speciesResults = [];
    if (exact.rank === 'species') {
      speciesResults = [exact];
    } else {
      const speciesRes = await axios.get(`${INAT_API_BASE}/taxa`, {
        params: {
          taxon_id: exact.id,
          rank: 'species',
          per_page: Math.min(20, limit * 2),
          order_by: 'observations_count',
          locale: 'id',
        },
        timeout,
        headers: { Accept: 'application/json' },
      });
      speciesResults = Array.isArray(speciesRes.data?.results) ? speciesRes.data.results : [];
    }

    // Fetch ancestor detail for the parent taxon once so kingdom/phylum/class/order/family are accurate.
    let parentAncestors = [];
    try {
      const detailRes = await axios.get(`${INAT_API_BASE}/taxa/${exact.id}`, {
        params: { locale: 'id' },
        timeout: 4000,
      });
      const detailObj = detailRes.data?.results?.[0];
      if (detailObj) {
        parentAncestors = [
          ...(Array.isArray(detailObj.ancestors) ? detailObj.ancestors : []),
          { rank: detailObj.rank, name: detailObj.name },
        ];
      }
    } catch {
      parentAncestors = [{ rank: exact.rank, name: exact.name }];
    }

    const baseKingdom = extractAncestorByRank(parentAncestors, 'kingdom') || 'Animalia';
    const basePhylum = extractAncestorByRank(parentAncestors, 'phylum') || normalizeText(phylum) || 'Arthropoda';
    const baseClass = extractAncestorByRank(parentAncestors, 'class') || normalizeText(className) || 'Insecta';
    const baseOrder = extractAncestorByRank(parentAncestors, 'order') || normalizeText(order) || '';
    const baseFamily = extractAncestorByRank(parentAncestors, 'family') || normalizeText(family) || '';

    const deduped = new Map();
    for (const raw of speciesResults) {
      if (deduped.size >= limit) break;
      const scientificName = normalizeText(raw?.name);
      if (!scientificName || scientificName.split(/\s+/).length < 2) continue;

      const speciesId = slugifySpeciesId(scientificName);
      if (!speciesId || deduped.has(speciesId)) continue;

      const genusName = scientificName.split(/\s+/)[0] || normalizeText(genus) || '';
      const orderName = baseOrder || normalizeText(order) || 'Unknown';
      const familyName = baseFamily || normalizeText(family) || genusName || 'Unknown';
      const englishName = normalizeText(raw?.english_common_name || raw?.preferred_common_name) || null;
      const commonName = normalizeText(raw?.preferred_common_name) || englishName || scientificName;
      const referenceImageUrl = normalizeText(raw?.default_photo?.medium_url || raw?.default_photo?.square_url) || null;
      const sourceUrl = normalizeText(raw?.wikipedia_url) || `https://www.inaturalist.org/taxa/${raw.id}`;
      const defaults = buildDefaultConservation(orderName, familyName);
      const iucnStatus = mapInatConservationStatus(raw?.conservation_status);

      deduped.set(speciesId, {
        speciesId,
        scientificName,
        commonName,
        englishName,
        kingdomName: baseKingdom,
        phylumName: basePhylum,
        className: baseClass,
        orderName,
        familyName,
        genusName,
        characteristics:
          normalizeText(raw?.wikipedia_summary)?.replace(/<[^>]+>/g, '') || defaults.characteristics,
        habitat: defaults.habitat,
        ecologicalRole: defaults.ecologicalRole,
        iucnStatus,
        populationTrend: defaults.populationTrend,
        referenceImageUrl,
        bugGuideId: null,
        sourceUrl,
      });
    }

    return Array.from(deduped.values());
  } catch (error) {
    console.warn(`⚠️ Gagal mengakses iNaturalist API (${JSON.stringify(lookup)}): ${error.message}`);
    return [];
  }
}

/**
 * Ambil data titik observasi/sebaran real-time dari iNaturalist untuk sebuah spesies.
 */
async function getINaturalistDistribution(scientificName, { limit = 12, timeout = 5000 } = {}) {
  const cleanName = normalizeText(scientificName);
  if (!cleanName) return null;

  try {
    const res = await axios.get(`${INAT_API_BASE}/observations`, {
      params: {
        taxon_name: cleanName,
        has: ['geo'],
        per_page: limit,
        order_by: 'votes',
      },
      timeout,
      headers: { Accept: 'application/json' },
    });

    const results = Array.isArray(res.data?.results) ? res.data.results : [];
    const points = [];
    const regions = new Set();
    const communityPhotos = [];

    for (const obs of results) {
      const coords = obs?.geojson?.coordinates;
      if (Array.isArray(coords) && coords.length === 2) {
        const [lon, lat] = coords;
        if (typeof lat === 'number' && typeof lon === 'number') {
          points.push({
            lat: Number(lat.toFixed(4)),
            lon: Number(lon.toFixed(4)),
            place: normalizeText(obs.place_guess) || 'Lokasi pengamatan',
          });
        }
      }
      if (obs.place_guess) {
        const parts = String(obs.place_guess).split(',').map((p) => p.trim()).filter(Boolean);
        const region = parts.slice(-2).join(', ');
        if (region) regions.add(region);
      }
      const photoUrl = obs?.photos?.[0]?.url?.replace('square', 'medium');
      if (photoUrl && communityPhotos.length < 6) {
        communityPhotos.push({
          id: `inat-${obs.id}`,
          photoUrl,
          author: normalizeText(obs?.user?.name || obs?.user?.login) || 'Pengamat iNaturalist',
        });
      }
    }

    return {
      totalObservations: Number(res.data?.total_results) || points.length,
      regions: Array.from(regions).slice(0, 6),
      points,
      communityPhotos,
    };
  } catch (error) {
    console.warn(`⚠️ Gagal mengambil sebaran iNaturalist untuk '${cleanName}': ${error.message}`);
    return null;
  }
}

module.exports = {
  INAT_API_BASE,
  searchINaturalistSpecies,
  getINaturalistDistribution,
};
