const aiService = require('../services/aiService');
const iNaturalistService = require('../services/iNaturalistService');

const VALID_IUCN = new Set(['LC', 'NT', 'VU', 'EN', 'CR', 'DD', 'NE']);

function normalizeIucn(code) {
  const value = String(code || '').trim().toUpperCase();
  return VALID_IUCN.has(value) ? value : 'NE';
}

function normalizeTrend(value) {
  const lower = String(value || '').trim().toLowerCase();
  if (lower === 'meningkat' || lower === 'increasing') return 'Meningkat';
  if (lower === 'menurun' || lower === 'decreasing') return 'Menurun';
  return 'Stabil';
}

function slugifyId(name) {
  return String(name || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

const identifyBug = async (req, res) => {
  const startTime = Date.now();

  if (!req.file) {
    return res.status(400).json({ status: 'error', message: 'Gambar tidak ditemukan' });
  }

  try {
    // 1. Identifikasi dengan Gemini (multi-spesies: nama, taksonomi, deskripsi, sebaran)
    const ai = await aiService.scanBugWithGemini(req.file.buffer, req.file.mimetype);

    if (!ai || !ai.is_organism) {
      return res.status(422).json({
        status: 'error',
        message: 'Tidak ada hewan atau serangga yang terdeteksi di gambar.',
      });
    }

    // 2. Lengkapi dengan BugGuide & data sebaran iNaturalist secara paralel (keduanya opsional, boleh gagal)
    const searchName = ai.scientific_name || ai.english_name || ai.common_name;
    const [bugGuide, inatDist] = await Promise.all([
      aiService.getTaxonomyFromBugGuide(searchName).catch(() => null),
      process.env.NODE_ENV === 'test'
        ? Promise.resolve(null)
        : iNaturalistService.getINaturalistDistribution(searchName, { limit: 10, timeout: 3500 }).catch(() => null),
    ]);

    const t = ai.taxonomy || {};
    const taxonomy = {
      kingdom: t.kingdom ?? null,
      phylum: t.phylum ?? null,
      class: t.class ?? null,
      order: bugGuide?.order || t.order || null,
      family: bugGuide?.family || t.family || null,
      genus: bugGuide?.genus || t.genus || null,
      species: bugGuide?.species || t.species || null,
    };
    const hasTaxonomy = Object.values(taxonomy).some(Boolean);

    const commonName = ai.common_name || bugGuide?.common_name || ai.english_name || ai.scientific_name || 'Organisme Tidak Dikenal';
    const englishName = ai.english_name || bugGuide?.common_name || commonName;
    const scientificName = ai.scientific_name || (taxonomy.genus && taxonomy.species ? `${taxonomy.genus} ${taxonomy.species}` : taxonomy.genus) || commonName;
    const speciesId = slugifyId(scientificName || commonName) || `scan-species-${Date.now()}`;

    const aiDist = ai.distribution || {};
    const mergedRegions = Array.from(
      new Set([
        ...(Array.isArray(aiDist.regions) ? aiDist.regions : []),
        ...(Array.isArray(inatDist?.regions) ? inatDist.regions : []),
      ].filter(Boolean))
    ).slice(0, 6);

    const points = Array.isArray(inatDist?.points) ? inatDist.points : [];
    const center =
      (aiDist.center && typeof aiDist.center.lat === 'number' && typeof aiDist.center.lon === 'number'
        ? aiDist.center
        : null) ||
      (points.length > 0 ? { lat: points[0].lat, lon: points[0].lon } : null);

    res.status(200).json({
      status: hasTaxonomy ? 'success' : 'partial_success',
      process_time_seconds: (Date.now() - startTime) / 1000,
      message: hasTaxonomy ? undefined : 'Organisme dikenali, namun data taksonomi tidak tersedia.',
      data: {
        // Backward-compatible fields
        species_id: speciesId,
        species_name: bugGuide?.common_name || ai.common_name,
        scientific_name: ai.scientific_name,
        confidence: typeof ai.confidence === 'number' ? ai.confidence : 0.75,
        taxonomy: hasTaxonomy ? taxonomy : null,
        taxonomy_source: bugGuide ? 'bugguide' : 'gemini',
        reference_url: bugGuide?.bugguide_url || null,

        // Rich multi-species fields for mobile ScanResult, SpeciesDetail, & Distribution
        speciesId,
        commonName,
        englishName,
        scientificName,
        description: ai.description || null,
        habitat: ai.habitat || null,
        ecologicalRole: ai.ecological_role || null,
        conservationStatus: normalizeIucn(ai.conservation_status),
        populationTrend: normalizeTrend(ai.population_trend),
        distribution: {
          summary: aiDist.summary || (mergedRegions.length > 0 ? `Tersebar di wilayah ${mergedRegions.join(', ')}.` : null),
          regions: mergedRegions,
          center,
          points,
          totalObservations: inatDist?.totalObservations ?? points.length,
        },
        communityPhotos: inatDist?.communityPhotos ?? [],
      },
    });
  } catch (error) {
    console.error(error);
    if (error.code === 'AI_UNAVAILABLE') {
      return res.status(503).json({ status: 'error', message: 'Layanan AI sedang tidak tersedia, coba lagi nanti.' });
    }
    res.status(500).json({ status: 'error', message: 'Gagal memproses gambar' });
  }
};

module.exports = { identifyBug };
