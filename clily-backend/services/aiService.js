const { GoogleGenAI } = require('@google/genai');
const axios = require('axios');
require('dotenv').config();

const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });

// Bisa diganti lewat .env, contoh: GEMINI_MODELS=gemini-3.8-flash,gemini-3.7-flash
const MODELS = (process.env.GEMINI_MODELS || 'gemini-3.8-flash,gemini-3.7-flash,gemini-3.6-flash')
    .split(',')
    .map((m) => m.trim())
    .filter(Boolean);

const PROMPT = `Identifikasi organisme di gambar ini.
Jawab HANYA dengan JSON dengan format berikut, tanpa teks lain:
{
  "is_organism": boolean,          // false jika gambar tidak berisi hewan/serangga
  "common_name": string | null,    // nama umum dalam bahasa Inggris
  "scientific_name": string | null,// nama ilmiah (Genus species) jika yakin, atau genus saja
  "confidence": number,            // 0 sampai 1
  "taxonomy": {
    "kingdom": string | null,
    "order": string | null,
    "family": string | null,
    "genus": string | null,
    "species": string | null
  }
}
Jika tidak yakin pada suatu tingkat taksonomi, isi null. Jangan menebak.`;

// Ambil JSON dari jawaban model (kadang dibungkus ```json ... ```)
const parseJson = (text) => {
    const cleaned = text.replace(/```json|```/g, '').trim();
    return JSON.parse(cleaned);
};

// Tahap 1: Identifikasi dengan Gemini, coba model satu per satu
const scanBugWithGemini = async (imageBuffer, mimeType) => {
    const base64Image = imageBuffer.toString('base64');
    let lastError;

    for (const modelName of MODELS) {
        try {
            console.log(`🤖 Mencoba identifikasi menggunakan model: ${modelName}...`);
            const response = await ai.models.generateContent({
                model: modelName,
                contents: [
                    { text: PROMPT },
                    { inlineData: { mimeType, data: base64Image } },
                ],
                config: { responseMimeType: 'application/json' },
            });

            const result = parseJson(response.text);
            console.log(`✅ ${modelName} -> ${result.common_name} (${result.scientific_name})`);
            return result;
        } catch (error) {
            lastError = error;
            console.warn(`⚠️ Model ${modelName} gagal (${error.message}), mencoba berikutnya...`);
        }
    }

    const error = new Error(`Semua model Gemini gagal dipanggil: ${lastError?.message}`);
    error.code = 'AI_UNAVAILABLE';
    throw error;
};

// Tahap 2 (opsional): Lengkapi dengan data BugGuide.
// Kalau gagal atau tidak ketemu, kembalikan null. JANGAN mengembalikan data palsu.
const getTaxonomyFromBugGuide = async (bugName) => {
    if (!bugName) return null;
    const url = `https://bugs.verfasor.com/api?q=${encodeURIComponent(bugName)}`;

    try {
        const response = await axios.get(url, { timeout: 4000 });
        const data = response.data;

        if (Array.isArray(data) && data.length > 0) {
            const bug = data[0];
            return {
                common_name: bug.CommonName,
                genus: bug.Genus,
                species: bug.Species,
                family: bug.Family,
                order: bug.Order,
                bugguide_url: bug.URL,
            };
        }
        console.warn(`⚠️ '${bugName}' tidak ditemukan di BugGuide.`);
        return null;
    } catch (error) {
        console.warn(`⚠️ API BugGuide gagal diakses (${error.message}).`);
        return null;
    }
};

module.exports = {
    scanBugWithGemini,
    getTaxonomyFromBugGuide,
};