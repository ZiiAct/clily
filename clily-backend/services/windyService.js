const axios = require('axios');

const WINDY_POINT_FORECAST_URL = 'https://api.windy.com/api/point-forecast/v2';
const WINDY_MAP_BOOT_SCRIPT = 'https://api.windy.com/assets/map-forecast/libBoot.js';
const WINDY_EMBED_BASE = 'https://embed.windy.com/embed.html';

const ALLOWED_OVERLAYS = ['temp', 'wind', 'rain', 'clouds', 'rh', 'pressure'];
const ALLOWED_MODELS = ['gfs', 'iconEu', 'gfsWave', 'namConus', 'namHawaii', 'namAlaska', 'geos5'];

function createHttpError(message, statusCode) {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
}

function parseCoordinate(value, min, max, name, fallback) {
  if (value === undefined || value === null || String(value).trim() === '') {
    if (fallback !== undefined) return fallback;
    throw createHttpError(`Parameter ${name} wajib diisi`, 400);
  }
  const num = Number(value);
  if (!Number.isFinite(num) || num < min || num > max) {
    throw createHttpError(`Parameter ${name} harus berupa angka antara ${min} dan ${max}`, 400);
  }
  return Number(num.toFixed(4));
}

function normalizeOverlay(overlay) {
  const value = String(overlay || 'temp').trim().toLowerCase();
  return ALLOWED_OVERLAYS.includes(value) ? value : 'temp';
}

function buildWindyEmbedUrl({ lat = -2.5, lon = 118.0, zoom = 5, overlay = 'temp' } = {}) {
  const params = new URLSearchParams({
    type: 'map',
    location: 'coordinates',
    metricRain: 'mm',
    metricTemp: '°C',
    metricWind: 'km/h',
    zoom: String(zoom),
    overlay: normalizeOverlay(overlay),
    product: 'ecmwf',
    level: 'surface',
    lat: String(lat),
    lon: String(lon),
    detailLat: String(lat),
    detailLon: String(lon),
    message: 'true',
  });
  return `${WINDY_EMBED_BASE}?${params.toString()}`;
}

function getHeatmapConfig({ lat, lon, zoom, overlay } = {}) {
  const safeLat = parseCoordinate(lat, -85, 85, 'lat', -2.5);
  const safeLon = parseCoordinate(lon, -180, 180, 'lon', 118.0);
  const safeZoom = Math.max(2, Math.min(12, Math.round(Number(zoom) || 5)));
  const safeOverlay = normalizeOverlay(overlay);

  const mapApiKey = (process.env.WINDY_MAP_API_KEY || '').trim() || null;
  const pointApiKey = (process.env.WINDY_POINT_API_KEY || '').trim() || null;

  return {
    provider: 'windy',
    mode: mapApiKey ? 'map-forecast-api' : 'embed',
    mapApiKey,
    mapBootScript: WINDY_MAP_BOOT_SCRIPT,
    pointForecastEnabled: Boolean(pointApiKey),
    embedUrl: buildWindyEmbedUrl({
      lat: safeLat,
      lon: safeLon,
      zoom: safeZoom,
      overlay: safeOverlay,
    }),
    defaults: {
      lat: safeLat,
      lon: safeLon,
      zoom: safeZoom,
      overlay: safeOverlay,
    },
  };
}

function kelvinToCelsius(kelvin) {
  if (typeof kelvin !== 'number' || !Number.isFinite(kelvin)) return null;
  return Number((kelvin - 273.15).toFixed(1));
}

function windComponentsToKmh(u, v) {
  if (typeof u !== 'number' || typeof v !== 'number') return null;
  const speedMs = Math.sqrt(u * u + v * v);
  return Number((speedMs * 3.6).toFixed(1));
}

/**
 * Mengambil data prakiraan suhu/angin/kelembapan real-time dari Windy Point Forecast API v2
 * (POST https://api.windy.com/api/point-forecast/v2).
 */
async function getPointForecast({
  lat,
  lon,
  model = 'gfs',
  parameters = ['temp', 'wind', 'rh'],
  levels = ['surface'],
} = {}) {
  const apiKey = (process.env.WINDY_POINT_API_KEY || '').trim();
  if (!apiKey) {
    throw createHttpError(
      'WINDY_POINT_API_KEY belum diatur di .env backend. Dapatkan API key di https://api.windy.com/',
      503
    );
  }

  const safeLat = parseCoordinate(lat, -90, 90, 'lat');
  const safeLon = parseCoordinate(lon, -180, 180, 'lon');
  const safeModel = ALLOWED_MODELS.includes(model) ? model : 'gfs';

  try {
    const response = await axios.post(
      WINDY_POINT_FORECAST_URL,
      {
        lat: safeLat,
        lon: safeLon,
        model: safeModel,
        parameters,
        levels,
        key: apiKey,
      },
      {
        timeout: 10000,
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
      }
    );

    const payload = response.data || {};
    const timestamps = Array.isArray(payload.ts) ? payload.ts : [];
    const tempsK = Array.isArray(payload['temp-surface']) ? payload['temp-surface'] : [];
    const windU = Array.isArray(payload['wind_u-surface']) ? payload['wind_u-surface'] : [];
    const windV = Array.isArray(payload['wind_v-surface']) ? payload['wind_v-surface'] : [];
    const humidity = Array.isArray(payload['rh-surface']) ? payload['rh-surface'] : [];

    const series = timestamps.slice(0, 12).map((ts, index) => ({
      timestamp: ts,
      isoTime: new Date(ts).toISOString(),
      temperatureC: kelvinToCelsius(tempsK[index]),
      windSpeedKmh: windComponentsToKmh(windU[index], windV[index]),
      humidityPercent:
        typeof humidity[index] === 'number' ? Math.round(humidity[index]) : null,
    }));

    return {
      provider: 'windy-point-forecast-v2',
      coordinates: { lat: safeLat, lon: safeLon },
      model: safeModel,
      units: payload.units || {},
      current: series[0] || null,
      series,
    };
  } catch (error) {
    if (error.response) {
      const status = error.response.status;
      const detail =
        error.response.data?.message ||
        error.response.data?.error ||
        `HTTP ${status}`;
      throw createHttpError(`Windy API mengembalikan error: ${detail}`, status >= 400 && status < 500 ? status : 502);
    }
    throw createHttpError(`Gagal terhubung ke Windy API: ${error.message}`, 502);
  }
}

module.exports = {
  WINDY_POINT_FORECAST_URL,
  WINDY_MAP_BOOT_SCRIPT,
  WINDY_EMBED_BASE,
  buildWindyEmbedUrl,
  getHeatmapConfig,
  getPointForecast,
  kelvinToCelsius,
  windComponentsToKmh,
};
