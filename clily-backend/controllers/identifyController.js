const aiService = require('../services/aiService');

const identifyBug = async (req, res) => {
    const startTime = Date.now();

    if (!req.file) {
        return res.status(400).json({ status: 'error', message: 'Gambar tidak ditemukan' });
    }

    try {
        // 1. Identifikasi dengan Gemini (nama + taksonomi + confidence)
        const ai = await aiService.scanBugWithGemini(req.file.buffer, req.file.mimetype);

        if (!ai.is_organism) {
            return res.status(422).json({
                status: 'error',
                message: 'Tidak ada hewan atau serangga yang terdeteksi di gambar.',
            });
        }

        // 2. Lengkapi dengan BugGuide (boleh gagal)
        const searchName = ai.scientific_name || ai.common_name;
        const bugGuide = await aiService.getTaxonomyFromBugGuide(searchName);

        // BugGuide diutamakan jika ada, sisanya dari Gemini
        const t = ai.taxonomy || {};
        const taxonomy = {
            kingdom: t.kingdom ?? null,
            order: bugGuide?.order || t.order || null,
            family: bugGuide?.family || t.family || null,
            genus: bugGuide?.genus || t.genus || null,
            species: bugGuide?.species || t.species || null,
        };
        const hasTaxonomy = Object.values(taxonomy).some(Boolean);

        res.status(200).json({
            status: hasTaxonomy ? 'success' : 'partial_success',
            process_time_seconds: (Date.now() - startTime) / 1000,
            message: hasTaxonomy ? undefined : 'Organisme dikenali, namun data taksonomi tidak tersedia.',
            data: {
                species_name: bugGuide?.common_name || ai.common_name,
                scientific_name: ai.scientific_name,
                confidence: ai.confidence,
                taxonomy: hasTaxonomy ? taxonomy : null,
                taxonomy_source: bugGuide ? 'bugguide' : 'gemini',
                reference_url: bugGuide?.bugguide_url,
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