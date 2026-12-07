const { GoogleGenAI } = require('@google/genai');
const axios = require('axios');
require('dotenv').config();

const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });

// Bisa diganti lewat .env, contoh: GEMINI_MODELS=gemini-3.6-flash,gemini-3.5-flash-lite
const MODELS = (
  process.env.GEMINI_MODELS ||
  'gemini-3.6-flash,gemini-3.5-flash-lite,gemini-3.8-flash,gemini-3.7-flash'
)
  .split(',')
  .map((m) => m.trim())
  .filter(Boolean);

const MODEL_TIMEOUT_MS = 12000;

function withTimeout(promise, ms, label) {
  let timer;
  const timeoutPromise = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(`Timeout (${ms}ms) pada ${label}`)), ms);
  });
  return Promise.race([promise, timeoutPromise]).finally(() => clearTimeout(timer));
}

const PROMPT = `Identifikasi organisme (hewan, serangga, arakhnida, amfibi, burung, tumbuhan, atau jamur) di gambar ini secara akurat.
Jawab HANYA dengan JSON valid sesuai skema berikut, tanpa teks lain:
{
  "is_organism": boolean,
  "common_name": string | null,
  "english_name": string | null,
  "scientific_name": string | null,
  "confidence": number,
  "taxonomy": {
    "kingdom": string | null,
    "phylum": string | null,
    "class": string | null,
    "order": string | null,
    "family": string | null,
    "genus": string | null,
    "species": string | null
  },
  "description": string | null,
  "habitat": string | null,
  "ecological_role": string | null,
  "conservation_status": "LC" | "NT" | "VU" | "EN" | "CR" | "DD" | "NE",
  "population_trend": "Meningkat" | "Stabil" | "Menurun",
  "distribution": {
    "summary": string | null,
    "regions": string[],
    "center": { "lat": number, "lon": number } | null
  }
}
Aturan:
- is_organism = false jika gambar tidak berisi makhluk hidup/organisme.
- common_name dalam bahasa Indonesia (contoh: "Semut Api Merah", "Kupu-kupu Monarch", "Kumbang Tanduk").
- english_name dalam bahasa Inggris (contoh: "Red Imported Fire Ant").
- scientific_name berupa nama ilmiah binomial (Genus species) atau genus saja jika spesies belum pasti.
- confidence antara 0 sampai 1.
- description (2-3 kalimat), habitat, ecological_role, dan distribution.summary dalam bahasa Indonesia.
- distribution.regions berisi 3-6 nama wilayah/negara utama sebarannya.
- Jika tidak yakin pada suatu tingkat taksonomi, isi null. Jangan menebak atau mengarang.`;

const parseJson = (text) => {
  const cleaned = String(text || '')
    .replace(/```json|```/gi, '')
    .trim();
  return JSON.parse(cleaned);
};

// Tahap 1: Identifikasi dengan Gemini, coba model satu per satu
const scanBugWithGemini = async (imageBuffer, mimeType) => {
  const base64Image = imageBuffer.toString('base64');
  let lastError;

  for (const modelName of MODELS) {
    try {
      console.log(`🤖 Mencoba identifikasi menggunakan model: ${modelName}...`);
      const response = await withTimeout(
        ai.models.generateContent({
          model: modelName,
          contents: [
            { text: PROMPT },
            { inlineData: { mimeType, data: base64Image } },
          ],
          config: { responseMimeType: 'application/json' },
        }),
        MODEL_TIMEOUT_MS,
        modelName
      );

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
    const response = await axios.get(url, { timeout: 2000 });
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
