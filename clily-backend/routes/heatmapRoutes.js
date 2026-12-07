const express = require('express');
const { getHeatmapConfig, getPointForecast } = require('../services/windyService');

const router = express.Router();

router.get('/config', (req, res) => {
  try {
    const { lat, lon, zoom, overlay } = req.query;
    const config = getHeatmapConfig({ lat, lon, zoom, overlay });
    return res.status(200).json({
      message: 'Berhasil mengambil konfigurasi peta suhu Windy',
      data: config,
    });
  } catch (err) {
    return res.status(err.statusCode || 500).json({
      message: err.message || 'Gagal mengambil konfigurasi heatmap',
    });
  }
});

async function handlePointForecast(req, res) {
  try {
    const source = req.method === 'POST' ? req.body || {} : req.query;
    const { lat, lon, model } = source;
    const forecast = await getPointForecast({ lat, lon, model });
    return res.status(200).json({
      message: 'Berhasil mengambil data prakiraan suhu Windy',
      data: forecast,
    });
  } catch (err) {
    return res.status(err.statusCode || 500).json({
      message: err.message || 'Gagal mengambil data prakiraan suhu Windy',
    });
  }
}

router.get('/point-forecast', handlePointForecast);
router.post('/point-forecast', handlePointForecast);

module.exports = router;
