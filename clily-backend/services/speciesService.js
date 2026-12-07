const { db } = require('../config/firebase');
const { searchBugGuideSpecies } = require('./bugGuideService');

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

function buildSearchFields({ scientificName, commonName, orderName, familyName, genusName }) {
  const scientificNameLower = scientificName.toLowerCase();
  const commonNameLower = commonName.toLowerCase();
  const orderNameLower = orderName.toLowerCase();
  const familyNameLower = familyName.toLowerCase();
  const genusNameLower = (genusName || '').toLowerCase();

  const tokens = new Set(
    [scientificNameLower, commonNameLower, orderNameLower, familyNameLower, genusNameLower]
      .join(' ')
      .split(/[^a-z0-9]+/)
      .filter((t) => t.length >= 2)
  );

  return {
    scientificNameLower,
    commonNameLower,
    orderNameLower,
    familyNameLower,
    searchKeywords: Array.from(tokens),
  };
}

function serializeSpecies(docId, data) {
  return {
    speciesId: data.speciesId || docId,
    scientificName: data.scientificName || '',
    commonName: data.commonName || '',
    englishName: data.englishName || null,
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
      orderName,
      familyName,
      genusName,
    }),
  };
}

async function listSpecies({ q, order, iucnStatus } = {}) {
  let queryRef = speciesCollection;

  const normalizedOrder = normalizeText(order).toLowerCase();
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
  }

  const snapshot = await queryRef.get();
  let items = snapshot.docs.map((doc) => ({ id: doc.id, data: doc.data() }));

  if (normalizedOrder) {
    items = items.filter(({ data }) => {
      const orderLower = (data.orderNameLower || data.orderName || '').toLowerCase();
      return orderLower === normalizedOrder;
    });
  }

  if (normalizedIucn) {
    items = items.filter(({ data }) => (data.iucnStatus || 'NE').toUpperCase() === normalizedIucn);
  }

  if (normalizedQ) {
    items = items.filter(({ data }) => {
      const common = (data.commonNameLower || data.commonName || '').toLowerCase();
      const scientific = (data.scientificNameLower || data.scientificName || '').toLowerCase();
      const orderVal = (data.orderNameLower || data.orderName || '').toLowerCase();
      const familyVal = (data.familyNameLower || data.familyName || '').toLowerCase();
      const englishVal = (data.englishName || '').toLowerCase();
      return (
        common.includes(normalizedQ) ||
        scientific.includes(normalizedQ) ||
        orderVal.includes(normalizedQ) ||
        familyVal.includes(normalizedQ) ||
        englishVal.includes(normalizedQ)
      );
    });
  }

  if (
    items.length === 0 &&
    (normalizedQ || normalizedOrder) &&
    (!normalizedIucn || normalizedIucn === 'NE')
  ) {
    const cachedFromBugGuide = await fallbackFetchAndCacheFromBugGuide({
      q: normalizeText(q),
      order: normalizeText(order),
    });

    if (cachedFromBugGuide.length > 0) {
      return cachedFromBugGuide.sort((a, b) => a.scientificName.localeCompare(b.scientificName));
    }
  }

  return items
    .map(({ id, data }) => serializeSpecies(id, data))
    .sort((a, b) => a.scientificName.localeCompare(b.scientificName));
}

async function fallbackFetchAndCacheFromBugGuide({ q, order }) {
  const lookupKey = `${(q || '').toLowerCase()}|${(order || '').toLowerCase()}`;
  const lastAttempt = recentFallbackLookups.get(lookupKey);
  if (lastAttempt && Date.now() - lastAttempt < FALLBACK_COOLDOWN_MS) {
    return [];
  }
  recentFallbackLookups.set(lookupKey, Date.now());

  const externalRecords = await searchBugGuideSpecies({
    q: q || undefined,
    order: order || undefined,
    limit: FALLBACK_FETCH_LIMIT,
  });

  if (externalRecords.length === 0) {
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

