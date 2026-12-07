import { ENV } from '../config/env';
import { apiClient } from './apiClient';

export type WindyOverlay = 'temp' | 'wind' | 'rain' | 'clouds' | 'rh' | 'pressure';

export type HeatmapConfig = {
  provider: 'windy';
  mode: 'map-forecast-api' | 'embed';
  mapApiKey: string | null;
  mapBootScript: string;
  pointForecastEnabled: boolean;
  embedUrl: string;
  defaults: {
    lat: number;
    lon: number;
    zoom: number;
    overlay: WindyOverlay;
  };
};

export type PointForecastReading = {
  timestamp: number;
  isoTime: string;
  temperatureC: number | null;
  windSpeedKmh: number | null;
  humidityPercent: number | null;
};

export type PointForecastData = {
  provider: string;
  coordinates: { lat: number; lon: number };
  model: string;
  current: PointForecastReading | null;
  series: PointForecastReading[];
};

const WINDY_MAP_BOOT_SCRIPT = 'https://api.windy.com/assets/map-forecast/libBoot.js';
const WINDY_EMBED_BASE = 'https://embed.windy.com/embed.html';

export const DEFAULT_HEATMAP_COORDS = {
  lat: -2.5,
  lon: 118.0,
  zoom: 4,
  zoomedIn: 7,
  overlay: 'temp' as WindyOverlay,
};

export function buildWindyEmbedUrl({
  lat = DEFAULT_HEATMAP_COORDS.lat,
  lon = DEFAULT_HEATMAP_COORDS.lon,
  zoom = DEFAULT_HEATMAP_COORDS.zoom,
  overlay = DEFAULT_HEATMAP_COORDS.overlay,
}: {
  lat?: number;
  lon?: number;
  zoom?: number;
  overlay?: WindyOverlay;
} = {}): string {
  const params = new URLSearchParams({
    type: 'map',
    location: 'coordinates',
    metricRain: 'mm',
    metricTemp: '°C',
    metricWind: 'km/h',
    zoom: String(zoom),
    overlay,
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

/**
 * Generates HTML page that loads the official Windy Map Forecast API
 * (https://api.windy.com/assets/map-forecast/libBoot.js) with temperature overlay.
 */
export function buildWindyMapForecastHtml({
  apiKey,
  lat = DEFAULT_HEATMAP_COORDS.lat,
  lon = DEFAULT_HEATMAP_COORDS.lon,
  zoom = DEFAULT_HEATMAP_COORDS.zoom,
  overlay = DEFAULT_HEATMAP_COORDS.overlay,
  bootScript = WINDY_MAP_BOOT_SCRIPT,
}: {
  apiKey: string;
  lat?: number;
  lon?: number;
  zoom?: number;
  overlay?: WindyOverlay;
  bootScript?: string;
}): string {
  const safeKey = JSON.stringify(apiKey);
  const safeOverlay = JSON.stringify(overlay);

  return `<!DOCTYPE html>
<html lang="id">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no" />
  <script src="https://unpkg.com/leaflet@1.4.0/dist/leaflet.js"></script>
  <script src="${bootScript}"></script>
  <style>
    html, body, #windy {
      margin: 0;
      padding: 0;
      width: 100%;
      height: 100%;
      overflow: hidden;
      background: #143642;
    }
    #windy #bottom, #windy #mobile-ovr-select, #windy #embed-zoom {
      display: none !important;
    }
  </style>
</head>
<body>
  <div id="windy"></div>
  <script>
    window.__windyMap = null;
    window.__windyStore = null;

    var options = {
      key: ${safeKey},
      lat: ${Number(lat)},
      lon: ${Number(lon)},
      zoom: ${Number(zoom)},
      overlay: ${safeOverlay},
      verbose: false
    };

    try {
      windyInit(options, function (windyAPI) {
        window.__windyMap = windyAPI.map;
        window.__windyStore = windyAPI.store;
        windyAPI.store.set('overlay', ${safeOverlay});
        if (window.ReactNativeWebView) {
          window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'ready' }));
        }
      });
    } catch (err) {
      if (window.ReactNativeWebView) {
        window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'error', message: String(err) }));
      }
    }

    window.setWindyZoom = function (targetZoom) {
      if (window.__windyMap) {
        window.__windyMap.setZoom(targetZoom);
      }
    };
  </script>
</body>
</html>`;
}

export async function getHeatmapConfig({
  lat = DEFAULT_HEATMAP_COORDS.lat,
  lon = DEFAULT_HEATMAP_COORDS.lon,
  zoom = DEFAULT_HEATMAP_COORDS.zoom,
  overlay = DEFAULT_HEATMAP_COORDS.overlay,
}: {
  lat?: number;
  lon?: number;
  zoom?: number;
  overlay?: WindyOverlay;
} = {}): Promise<HeatmapConfig> {
  try {
    const response = await apiClient.get<{ data: HeatmapConfig }>('/api/heatmap/config', {
      params: { lat, lon, zoom, overlay },
    });
    if (response.data?.data) {
      const serverConfig = response.data.data;
      const mergedKey = serverConfig.mapApiKey || ENV.WINDY_MAP_API_KEY;
      return {
        ...serverConfig,
        mapApiKey: mergedKey,
        mode: mergedKey ? 'map-forecast-api' : 'embed',
      };
    }
  } catch {
    // Fallback to client-side Windy configuration when backend is unreachable.
  }

  const localKey = ENV.WINDY_MAP_API_KEY;
  return {
    provider: 'windy',
    mode: localKey ? 'map-forecast-api' : 'embed',
    mapApiKey: localKey,
    mapBootScript: WINDY_MAP_BOOT_SCRIPT,
    pointForecastEnabled: false,
    embedUrl: buildWindyEmbedUrl({ lat, lon, zoom, overlay }),
    defaults: { lat, lon, zoom, overlay },
  };
}

export async function getPointForecast(lat: number, lon: number): Promise<PointForecastData | null> {
  try {
    const response = await apiClient.get<{ data: PointForecastData }>('/api/heatmap/point-forecast', {
      params: { lat, lon },
    });
    return response.data?.data ?? null;
  } catch {
    return null;
  }
}
