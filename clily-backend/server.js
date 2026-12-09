const express = require('express');
const multer = require('multer');
const cors = require('cors');
const dns = require('dns'); // 1. Panggil modul DNS bawaan
require('dotenv').config();

// 2. Paksa Node.js untuk memprioritaskan jalur IPv4 yang sudah terbukti jalan di CMD kamu
dns.setDefaultResultOrder('ipv4first');

const { identifyBug } = require('./controllers/identifyController');
const authRoutes = require('./routes/authRoutes');
const speciesRoutes = require('./routes/speciesRoutes');
const heatmapRoutes = require('./routes/heatmapRoutes');

const app = express();
const port = process.env.PORT || 3000;

app.use(cors());
app.use(express.json());

const upload = multer({ storage: multer.memoryStorage() });

app.get('/', (_req, res) => {
    res.status(200).json({ status: 'ok', service: 'clily-backend' });
});
app.get('/health', (_req, res) => {
    res.status(200).json({ status: 'ok', uptime: process.uptime() });
});

app.use('/api/auth', authRoutes);
app.use('/api/species', speciesRoutes);
app.use('/api/heatmap', heatmapRoutes);
app.post('/api/identify-bug', upload.single('image'), identifyBug);

app.listen(port, '0.0.0.0', () => {
    console.log(`🚀 Clily Backend berjalan di http://0.0.0.0:${port}`);
});