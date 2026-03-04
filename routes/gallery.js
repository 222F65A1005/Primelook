/**
 * routes/gallery.js
 * GET /api/gallery — Fetch all gallery images
 */
const express = require('express');
const router = express.Router();
const { queryAll } = require('../db');

// GET /api/gallery
router.get('/', async (req, res) => {
  try {
    const images = await queryAll('SELECT * FROM gallery ORDER BY order_seq');
    res.json({ success: true, images });
  } catch (err) {
    console.error('❌ Server Error:', err);
    res.status(500).json({ success: false, message: 'Database error' });
  }
});

module.exports = router;
