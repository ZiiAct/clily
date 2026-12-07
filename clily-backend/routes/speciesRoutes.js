const express = require('express');
const {
  listSpecies,
  getSpeciesById,
  createSpecies,
  updateSpecies,
} = require('../services/speciesService');

const router = express.Router();

router.get('/', async (req, res) => {
  try {
    const { q, phylum, className, order, family, genus, iucnStatus } = req.query;
    const species = await listSpecies({ q, phylum, className, order, family, genus, iucnStatus });
    return res.status(200).json({
      message: 'Berhasil mengambil data spesies',
      count: species.length,
      data: species,
    });
  } catch (err) {
    return res.status(err.statusCode || 500).json({
      message: err.message || 'Gagal mengambil data spesies',
    });
  }
});

router.get('/:speciesId', async (req, res) => {
  try {
    const species = await getSpeciesById(req.params.speciesId);
    return res.status(200).json({
      message: 'Berhasil mengambil detail spesies',
      data: species,
    });
  } catch (err) {
    return res.status(err.statusCode || 500).json({
      message: err.message || 'Gagal mengambil detail spesies',
    });
  }
});

router.post('/', async (req, res) => {
  try {
    const created = await createSpecies(req.body || {});
    return res.status(201).json({
      message: 'Spesies berhasil ditambahkan',
      data: created,
    });
  } catch (err) {
    return res.status(err.statusCode || 500).json({
      message: err.message || 'Gagal menambahkan spesies',
    });
  }
});

router.put('/:speciesId', async (req, res) => {
  try {
    const updated = await updateSpecies(req.params.speciesId, req.body || {});
    return res.status(200).json({
      message: 'Spesies berhasil diperbarui',
      data: updated,
    });
  } catch (err) {
    return res.status(err.statusCode || 500).json({
      message: err.message || 'Gagal memperbarui spesies',
    });
  }
});

module.exports = router;

