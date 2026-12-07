const { test, beforeEach } = require('node:test');
const assert = require('node:assert');

const aiService = require('../services/aiService');
const iNaturalistService = require('../services/iNaturalistService');
const { identifyBug } = require('../controllers/identifyController');

// Response palsu ala Express untuk menangkap status & body
const mockRes = () => {
    const res = {};
    res.status = (code) => { res.statusCode = code; return res; };
    res.json = (body) => { res.body = body; return res; };
    return res;
};
const reqWithImage = { file: { buffer: Buffer.from('x'), mimetype: 'image/jpeg' } };

const geminiResult = {
    is_organism: true,
    common_name: 'Common Palmfly',
    scientific_name: 'Elymnias hypermnestra',
    confidence: 0.9,
    taxonomy: { kingdom: 'Animalia', order: 'Lepidoptera', family: 'Nymphalidae', genus: 'Elymnias', species: 'hypermnestra' },
};

beforeEach(() => {
    aiService.scanBugWithGemini = async () => geminiResult;
    aiService.getTaxonomyFromBugGuide = async () => null;
    iNaturalistService.getINaturalistDistribution = async () => null;
});

test('400 jika tidak ada gambar', async () => {
    const res = mockRes();
    await identifyBug({}, res);
    assert.strictEqual(res.statusCode, 400);
});

test('BugGuide gagal: tetap pakai taksonomi Gemini, bukan data palsu', async () => {
    const res = mockRes();
    await identifyBug(reqWithImage, res);
    assert.strictEqual(res.statusCode, 200);
    assert.strictEqual(res.body.status, 'success');
    assert.strictEqual(res.body.data.taxonomy.family, 'Nymphalidae');
    assert.strictEqual(res.body.data.taxonomy_source, 'gemini');
    assert.doesNotMatch(JSON.stringify(res.body), /Rhinoceros/);
});

test('partial_success jika tidak ada taksonomi sama sekali', async () => {
    aiService.scanBugWithGemini = async () => ({ ...geminiResult, taxonomy: null });
    const res = mockRes();
    await identifyBug(reqWithImage, res);
    assert.strictEqual(res.body.status, 'partial_success');
    assert.strictEqual(res.body.data.taxonomy, null);
});

test('422 jika gambar bukan organisme', async () => {
    aiService.scanBugWithGemini = async () => ({ is_organism: false });
    const res = mockRes();
    await identifyBug(reqWithImage, res);
    assert.strictEqual(res.statusCode, 422);
});

test('503 jika semua model Gemini gagal', async () => {
    aiService.scanBugWithGemini = async () => {
        const e = new Error('down'); e.code = 'AI_UNAVAILABLE'; throw e;
    };
    const res = mockRes();
    await identifyBug(reqWithImage, res);
    assert.strictEqual(res.statusCode, 503);
});

test('multi-spesies (semut) mengembalikan taksonomi lengkap, deskripsi, dan sebaran dinamis', async () => {
    aiService.scanBugWithGemini = async () => ({
        is_organism: true,
        common_name: 'Semut Api Merah',
        english_name: 'Red Imported Fire Ant',
        scientific_name: 'Solenopsis invicta',
        confidence: 0.94,
        taxonomy: {
            kingdom: 'Animalia',
            phylum: 'Arthropoda',
            class: 'Insecta',
            order: 'Hymenoptera',
            family: 'Formicidae',
            genus: 'Solenopsis',
            species: 'invicta',
        },
        description: 'Semut sosial agresif berwarna cokelat kemerahan yang membangun gundukan tanah.',
        habitat: 'Tanah terbuka, kebun, dan tepi jalan.',
        ecological_role: 'Predator serangga kecil dan pengurai.',
        conservation_status: 'LC',
        population_trend: 'Meningkat',
        distribution: {
            summary: 'Berasal dari Amerika Selatan dan tersebar luas di wilayah tropis hingga subtropis.',
            regions: ['Amerika Selatan', 'Asia Tenggara', 'Australia'],
            center: { lat: -15.79, lon: -47.88 },
        },
    });
    const res = mockRes();
    await identifyBug(reqWithImage, res);
    assert.strictEqual(res.statusCode, 200);
    assert.strictEqual(res.body.data.commonName, 'Semut Api Merah');
    assert.strictEqual(res.body.data.scientificName, 'Solenopsis invicta');
    assert.strictEqual(res.body.data.taxonomy.family, 'Formicidae');
    assert.strictEqual(res.body.data.taxonomy.phylum, 'Arthropoda');
    assert.deepStrictEqual(res.body.data.distribution.regions, ['Amerika Selatan', 'Asia Tenggara', 'Australia']);
});