const { db } = require('../config/firebase');
const { searchBugGuideSpecies } = require('./bugGuideService');
const { searchINaturalistSpecies } = require('./iNaturalistService');

const speciesCollection = db.collection('species');

const VALID_IUCN_STATUSES = ['LC', 'NT', 'VU', 'EN', 'CR', 'DD', 'NE'];
const FALLBACK_COOLDOWN_MS = 5 * 60 * 1000;
const FALLBACK_FETCH_LIMIT = 8;
const recentFallbackLookups = new Map();

function createHttpError(message, statusCode) {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
}

function normalizeText(value) {
  return String(value ?? '').trim();
}

function slugifySpeciesId(scientificName) {
  return normalizeText(scientificName)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function normalizeIucnStatus(status, defaultValue = 'NE') {
  if (status === undefined || status === null || String(status).trim() === '') {
    return defaultValue;
  }
  const normalized = String(status).trim().toUpperCase();
  if (!VALID_IUCN_STATUSES.includes(normalized)) {
    throw createHttpError(
      `iucnStatus tidak valid. Pilihan yang diperbolehkan: ${VALID_IUCN_STATUSES.join(', ')}`,
      400
    );
  }
  return normalized;
}

function extractGenusName(scientificName, explicitGenus) {
  const cleanedExplicit = normalizeText(explicitGenus);
  if (cleanedExplicit) return cleanedExplicit;
  const parts = normalizeText(scientificName).split(/\s+/).filter(Boolean);
  return parts[0] || '';
}

function buildSearchFields({
  scientificName,
  commonName,
  kingdomName,
  phylumName,
  className,
  orderName,
  familyName,
  genusName,
}) {
  const scientificNameLower = scientificName.toLowerCase();
  const commonNameLower = commonName.toLowerCase();
  const kingdomNameLower = (kingdomName || 'Animalia').toLowerCase();
  const phylumNameLower = (phylumName || 'Arthropoda').toLowerCase();
  const classNameLower = (className || 'Insecta').toLowerCase();
  const orderNameLower = orderName.toLowerCase();
  const familyNameLower = familyName.toLowerCase();
  const genusNameLower = (genusName || '').toLowerCase();

  const tokens = new Set(
    [
      scientificNameLower,
      commonNameLower,
      kingdomNameLower,
      phylumNameLower,
      classNameLower,
      orderNameLower,
      familyNameLower,
      genusNameLower,
    ]
      .join(' ')
      .split(/[^a-z0-9]+/)
      .filter((t) => t.length >= 2)
  );

  return {
    scientificNameLower,
    commonNameLower,
    kingdomNameLower,
    phylumNameLower,
    classNameLower,
    orderNameLower,
    familyNameLower,
    genusNameLower,
    searchKeywords: Array.from(tokens),
  };
}

function serializeSpecies(docId, data) {
  return {
    speciesId: data.speciesId || docId,
    scientificName: data.scientificName || '',
    commonName: data.commonName || '',
    englishName: data.englishName || null,
    kingdomName: data.kingdomName || 'Animalia',
    phylumName: data.phylumName || 'Arthropoda',
    className: data.className || 'Insecta',
    orderName: data.orderName || '',
    familyName: data.familyName || '',
    genusName: data.genusName || extractGenusName(data.scientificName),
    characteristics: data.characteristics || '',
    habitat: data.habitat || '',
    ecologicalRole: data.ecologicalRole || '',
    iucnStatus: data.iucnStatus || 'NE',
    populationTrend: data.populationTrend ?? null,
    referenceImageUrl: data.referenceImageUrl ?? null,
    bugGuideId: data.bugGuideId ?? null,
    sourceUrl: data.sourceUrl ?? null,
    updatedAt: data.updatedAt || null,
  };
}

function validateAndBuildSpeciesDoc(payload, existingDoc = null) {
  const scientificName =
    payload.scientificName !== undefined
      ? normalizeText(payload.scientificName)
      : existingDoc?.scientificName || '';
  const commonName =
    payload.commonName !== undefined
      ? normalizeText(payload.commonName)
      : existingDoc?.commonName || '';
  const orderName =
    payload.orderName !== undefined
      ? normalizeText(payload.orderName)
      : existingDoc?.orderName || '';
  const familyName =
    payload.familyName !== undefined
      ? normalizeText(payload.familyName)
      : existingDoc?.familyName || '';
  const characteristics =
    payload.characteristics !== undefined
      ? normalizeText(payload.characteristics)
      : existingDoc?.characteristics || '';
  const habitat =
    payload.habitat !== undefined
      ? normalizeText(payload.habitat)
      : existingDoc?.habitat || '';
  const ecologicalRole =
    payload.ecologicalRole !== undefined
      ? normalizeText(payload.ecologicalRole)
      : existingDoc?.ecologicalRole || '';

  const missingFields = [];
  if (!scientificName) missingFields.push('scientificName');
  if (!commonName) missingFields.push('commonName');
  if (!orderName) missingFields.push('orderName');
  if (!familyName) missingFields.push('familyName');
  if (!characteristics) missingFields.push('characteristics');
  if (!habitat) missingFields.push('habitat');
  if (!ecologicalRole) missingFields.push('ecologicalRole');

  if (missingFields.length > 0) {
    throw createHttpError(`Field wajib belum diisi: ${missingFields.join(', ')}`, 400);
  }

  const iucnStatus =
    payload.iucnStatus !== undefined
      ? normalizeIucnStatus(payload.iucnStatus)
      : existingDoc?.iucnStatus || 'NE';

  const speciesId = existingDoc?.speciesId || slugifySpeciesId(payload.speciesId || scientificName);
  if (!speciesId) {
    throw createHttpError('speciesId tidak valid', 400);
  }

  const kingdomName =
    payload.kingdomName !== undefined
      ? normalizeText(payload.kingdomName) || 'Animalia'
      : existingDoc?.kingdomName || 'Animalia';
  const phylumName =
    payload.phylumName !== undefined
      ? normalizeText(payload.phylumName) || 'Arthropoda'
      : existingDoc?.phylumName || 'Arthropoda';
  const className =
    payload.className !== undefined
      ? normalizeText(payload.className) || 'Insecta'
      : existingDoc?.className || 'Insecta';
  const genusName = extractGenusName(
    scientificName,
    payload.genusName !== undefined ? payload.genusName : existingDoc?.genusName
  );
  const englishName =
    payload.englishName !== undefined
      ? normalizeText(payload.englishName) || null
      : existingDoc?.englishName ?? null;
  const populationTrend =
    payload.populationTrend !== undefined
      ? normalizeText(payload.populationTrend) || null
      : existingDoc?.populationTrend ?? null;
  const referenceImageUrl =
    payload.referenceImageUrl !== undefined
      ? normalizeText(payload.referenceImageUrl) || null
      : existingDoc?.referenceImageUrl ?? null;
  const bugGuideId =
    payload.bugGuideId !== undefined
      ? normalizeText(payload.bugGuideId) || null
      : existingDoc?.bugGuideId ?? null;
  const sourceUrl =
    payload.sourceUrl !== undefined
      ? normalizeText(payload.sourceUrl) || null
      : existingDoc?.sourceUrl ?? null;

  const updatedAt = new Date().toISOString();

  return {
    speciesId,
    scientificName,
    commonName,
    englishName,
    kingdomName,
    phylumName,
    className,
    orderName,
    familyName,
    genusName,
    characteristics,
    habitat,
    ecologicalRole,
    iucnStatus,
    populationTrend,
    referenceImageUrl,
    bugGuideId,
    sourceUrl,
    updatedAt,
    ...buildSearchFields({
      scientificName,
      commonName,
      kingdomName,
      phylumName,
      className,
      orderName,
      familyName,
      genusName,
    }),
  };
}

async function listSpecies({ q, phylum, className, order, family, genus, iucnStatus } = {}) {
  let queryRef = speciesCollection;

  const normalizedPhylum = normalizeText(phylum).toLowerCase();
  const normalizedClass = normalizeText(className).toLowerCase();
  const normalizedOrder = normalizeText(order).toLowerCase();
  const normalizedFamily = normalizeText(family).toLowerCase();
  const normalizedGenus = normalizeText(genus).toLowerCase();
  const normalizedIucn = normalizeText(iucnStatus).toUpperCase();
  const normalizedQ = normalizeText(q).toLowerCase();

  if (normalizedIucn) {
    if (!VALID_IUCN_STATUSES.includes(normalizedIucn)) {
      throw createHttpError(
        `iucnStatus tidak valid. Pilihan yang diperbolehkan: ${VALID_IUCN_STATUSES.join(', ')}`,
        400
      );
    }
    queryRef = queryRef.where('iucnStatus', '==', normalizedIucn);
  } else if (normalizedOrder) {
    queryRef = queryRef.where('orderNameLower', '==', normalizedOrder);
  } else if (normalizedFamily) {
    queryRef = queryRef.where('familyNameLower', '==', normalizedFamily);
  }

  const snapshot = await queryRef.get();
  let items = snapshot.docs.map((doc) => ({ id: doc.id, data: doc.data() }));

  if (normalizedPhylum) {
    items = items.filter(({ data }) => {
      const phylumLower = (data.phylumNameLower || data.phylumName || 'arthropoda').toLowerCase();
      return phylumLower === normalizedPhylum;
    });
  }

  if (normalizedClass) {
    items = items.filter(({ data }) => {
      const classLower = (data.classNameLower || data.className || 'insecta').toLowerCase();
      return classLower === normalizedClass;
    });
  }

  if (normalizedOrder) {
    items = items.filter(({ data }) => {
      const orderLower = (data.orderNameLower || data.orderName || '').toLowerCase();
      return orderLower === normalizedOrder;
    });
  }

  if (normalizedFamily) {
    items = items.filter(({ data }) => {
      const familyLower = (data.familyNameLower || data.familyName || '').toLowerCase();
      return familyLower === normalizedFamily;
    });
  }

  if (normalizedGenus) {
    items = items.filter(({ data }) => {
      const genusLower = (
        data.genusNameLower ||
        data.genusName ||
        extractGenusName(data.scientificName)
      ).toLowerCase();
      return genusLower === normalizedGenus;
    });
  }

  if (normalizedIucn) {
    items = items.filter(({ data }) => (data.iucnStatus || 'NE').toUpperCase() === normalizedIucn);
  }

  if (normalizedQ) {
    items = items.filter(({ data }) => {
      const common = (data.commonNameLower || data.commonName || '').toLowerCase();
      const scientific = (data.scientificNameLower || data.scientificName || '').toLowerCase();
      const kingdomVal = (data.kingdomNameLower || data.kingdomName || 'animalia').toLowerCase();
      const phylumVal = (data.phylumNameLower || data.phylumName || 'arthropoda').toLowerCase();
      const classVal = (data.classNameLower || data.className || 'insecta').toLowerCase();
      const orderVal = (data.orderNameLower || data.orderName || '').toLowerCase();
      const familyVal = (data.familyNameLower || data.familyName || '').toLowerCase();
      const genusVal = (
        data.genusNameLower ||
        data.genusName ||
        extractGenusName(data.scientificName)
      ).toLowerCase();
      const englishVal = (data.englishName || '').toLowerCase();
      return (
        common.includes(normalizedQ) ||
        scientific.includes(normalizedQ) ||
        kingdomVal.includes(normalizedQ) ||
        phylumVal.includes(normalizedQ) ||
        classVal.includes(normalizedQ) ||
        orderVal.includes(normalizedQ) ||
        familyVal.includes(normalizedQ) ||
        genusVal.includes(normalizedQ) ||
        englishVal.includes(normalizedQ)
      );
    });
  }

  if (
    items.length === 0 &&
    (normalizedQ || normalizedPhylum || normalizedClass || normalizedOrder || normalizedFamily || normalizedGenus) &&
    (!normalizedIucn || normalizedIucn === 'NE')
  ) {
    const cachedExternal = await fallbackFetchAndCacheExternalSpecies({
      q: normalizeText(q),
      phylum: normalizeText(phylum),
      className: normalizeText(className),
      order: normalizeText(order),
      family: normalizeText(family),
      genus: normalizeText(genus),
    });

    if (cachedExternal.length > 0) {
      return cachedExternal.sort((a, b) => a.scientificName.localeCompare(b.scientificName));
    }
  }

  return items
    .map(({ id, data }) => serializeSpecies(id, data))
    .sort((a, b) => a.scientificName.localeCompare(b.scientificName));
}

async function fallbackFetchAndCacheExternalSpecies({ q, phylum, className, order, family, genus }) {
  const lookupKey = [q, phylum, className, order, family, genus]
    .map((v) => (v || '').toLowerCase())
    .join('|');
  const lastAttempt = recentFallbackLookups.get(lookupKey);
  if (lastAttempt && Date.now() - lastAttempt < FALLBACK_COOLDOWN_MS) {
    return [];
  }
  recentFallbackLookups.set(lookupKey, Date.now());

  // Prioritaskan iNaturalist API (cepat, global, foto & taksonomi lengkap semua famili)
  let externalRecords = await searchINaturalistSpecies({
    q: q || undefined,
    phylum: phylum || undefined,
    className: className || undefined,
    order: order || undefined,
    family: family || undefined,
    genus: genus || undefined,
    limit: FALLBACK_FETCH_LIMIT,
  });

  // Fallback ke BugGuide API jika iNaturalist tidak mengembalikan hasil
  if (externalRecords.length === 0 && (q || order || family || genus)) {
    externalRecords = await searchBugGuideSpecies({
      q: q || undefined,
      order: order || undefined,
      family: family || undefined,
      genus: genus || undefined,
      limit: FALLBACK_FETCH_LIMIT,
    });
  }

  if (externalRecords.length === 0) {
    // Allow retry sooner if external lookup yielded nothing due to transient error
    recentFallbackLookups.delete(lookupKey);
    return [];
  }

  const saved = [];
  for (const record of externalRecords) {
    const docData = validateAndBuildSpeciesDoc(record);
    const docRef = speciesCollection.doc(docData.speciesId);
    const existing = await docRef.get();

    if (existing.exists) {
      saved.push(serializeSpecies(existing.id, existing.data()));
      continue;
    }

    await docRef.set(docData, { merge: true });
    saved.push(serializeSpecies(docData.speciesId, docData));
  }

  return saved;
}

async function getSpeciesById(speciesId) {
  const id = normalizeText(speciesId).toLowerCase();
  if (!id) {
    throw createHttpError('speciesId wajib diisi', 400);
  }

  const doc = await speciesCollection.doc(id).get();
  if (!doc.exists) {
    throw createHttpError(`Spesies "${id}" tidak ditemukan`, 404);
  }

  return serializeSpecies(doc.id, doc.data());
}

async function createSpecies(payload = {}) {
  const docData = validateAndBuildSpeciesDoc(payload);

  const existingById = await speciesCollection.doc(docData.speciesId).get();
  if (existingById.exists) {
    throw createHttpError(`Spesies dengan ID "${docData.speciesId}" sudah terdaftar`, 409);
  }

  const existingByName = await speciesCollection
    .where('scientificNameLower', '==', docData.scientificNameLower)
    .limit(1)
    .get();
  if (!existingByName.empty) {
    throw createHttpError(`Spesies "${docData.scientificName}" sudah terdaftar`, 409);
  }

  await speciesCollection.doc(docData.speciesId).set(docData);
  return serializeSpecies(docData.speciesId, docData);
}

async function updateSpecies(speciesId, payload = {}) {
  const id = normalizeText(speciesId).toLowerCase();
  if (!id) {
    throw createHttpError('speciesId wajib diisi', 400);
  }

  const docRef = speciesCollection.doc(id);
  const existingSnapshot = await docRef.get();
  if (!existingSnapshot.exists) {
    throw createHttpError(`Spesies "${id}" tidak ditemukan`, 404);
  }

  const existingDoc = existingSnapshot.data();
  const nextDoc = validateAndBuildSpeciesDoc(payload, { ...existingDoc, speciesId: id });

  if (nextDoc.scientificNameLower !== existingDoc.scientificNameLower) {
    const duplicate = await speciesCollection
      .where('scientificNameLower', '==', nextDoc.scientificNameLower)
      .limit(1)
      .get();
    if (!duplicate.empty && duplicate.docs[0].id !== id) {
      throw createHttpError(`Spesies "${nextDoc.scientificName}" sudah digunakan oleh entri lain`, 409);
    }
  }

  await docRef.set(nextDoc, { merge: true });
  return serializeSpecies(id, nextDoc);
}

module.exports = {
  VALID_IUCN_STATUSES,
  slugifySpeciesId,
  validateAndBuildSpeciesDoc,
  serializeSpecies,
  listSpecies,
  getSpeciesById,
  createSpecies,
  updateSpecies,
};

