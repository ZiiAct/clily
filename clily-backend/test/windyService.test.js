const test = require('node:test');
const assert = require('node:assert/strict');
const {
  buildWindyEmbedUrl,
  getHeatmapConfig,
  kelvinToCelsius,
  windComponentsToKmh,
} = require('../services/windyService');

test('buildWindyEmbedUrl builds valid Windy temperature layer URL', () => {
  const url = buildWindyEmbedUrl({ lat: -2.5, lon: 118, zoom: 5, overlay: 'temp' });
  assert.ok(url.startsWith('https://embed.windy.com/embed.html?'));
  assert.ok(url.includes('overlay=temp'));
  assert.ok(url.includes('lat=-2.5'));
  assert.ok(url.includes('lon=118'));
  assert.ok(url.includes('zoom=5'));
});

test('getHeatmapConfig returns embed mode when WINDY_MAP_API_KEY is unset and map-forecast-api when set', () => {
  const prevMapKey = process.env.WINDY_MAP_API_KEY;
  try {
    delete process.env.WINDY_MAP_API_KEY;
    const embedCfg = getHeatmapConfig({ lat: -6.2, lon: 106.8, zoom: 6 });
    assert.equal(embedCfg.mode, 'embed');
    assert.equal(embedCfg.mapApiKey, null);
    assert.equal(embedCfg.defaults.overlay, 'temp');

    process.env.WINDY_MAP_API_KEY = 'test-windy-key';
    const apiCfg = getHeatmapConfig({ lat: -6.2, lon: 106.8, zoom: 6 });
    assert.equal(apiCfg.mode, 'map-forecast-api');
    assert.equal(apiCfg.mapApiKey, 'test-windy-key');
  } finally {
    if (prevMapKey === undefined) delete process.env.WINDY_MAP_API_KEY;
    else process.env.WINDY_MAP_API_KEY = prevMapKey;
  }
});

test('kelvinToCelsius and windComponentsToKmh convert units accurately', () => {
  assert.equal(kelvinToCelsius(300.15), 27);
  assert.equal(kelvinToCelsius(273.15), 0);
  assert.equal(windComponentsToKmh(3, 4), 18);
});
