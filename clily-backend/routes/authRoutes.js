const express = require('express');
const { registerUser, loginWithUsername } = require('../services/authService');

const router = express.Router();

router.post('/register', async (req, res) => {
  try {
    const { username, email, password } = req.body || {};
    const user = await registerUser({ username, email, password });
    return res.status(201).json({
      message: 'Registrasi berhasil',
      data: user,
    });
  } catch (err) {
    return res.status(err.statusCode || 500).json({
      message: err.message || 'Gagal registrasi',
    });
  }
});

router.post('/login', async (req, res) => {
  try {
    const { username, password } = req.body || {};
    const session = await loginWithUsername({ username, password });
    return res.status(200).json({
      message: 'Login berhasil',
      data: session,
    });
  } catch (err) {
    return res.status(err.statusCode || 500).json({
      message: err.message || 'Gagal login',
    });
  }
});

module.exports = router;