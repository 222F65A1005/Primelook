/**
 * routes/services.js
 */
const express = require('express');
const router  = express.Router();
const { queryAll, execute } = require('../db');
const { requireAdmin } = require('../middleware/auth');

// GET /api/services
router.get('/', async (req, res) => {
  try {
    const services = await queryAll('SELECT * FROM services WHERE COALESCE(is_active,1)=1 ORDER BY order_seq');
    res.json({ success: true, services });
  } catch (err) {
    console.error('❌ Server Error:', err);
    res.status(500).json({ success: false, message: 'Database error' });
  }
});

// POST /api/services (admin)
router.post('/', requireAdmin, async (req, res) => {
  try {
    const { name, slug, description, price, duration, category, emoji } = req.body;
    if (!name) return res.status(400).json({ success: false, message: 'Name is required.' });
    
    const result = await execute(
      'INSERT INTO services (name,slug,description,price,duration,category,emoji) VALUES (?,?,?,?,?,?,?)',
      [name, slug || name.toLowerCase().replace(/\s+/g,'-'), description, price, duration, category, emoji]
    );
    res.status(201).json({ success: true, id: result.lastId, message: 'Service added successfully.' });
  } catch (err) {
    console.error('❌ Server Error:', err);
    if (err.code === 'SQLITE_CONSTRAINT') {
      return res.status(409).json({ success: false, message: 'A service with this slug already exists.' });
    }
    res.status(500).json({ success: false, message: 'Database error' });
  }
});

// PUT /api/services/:id (admin)
router.put('/:id', requireAdmin, async (req, res) => {
  try {
    const { name, description, price, duration } = req.body;
    if (!name) return res.status(400).json({ success: false, message: 'Name is required.' });

    await execute(
      'UPDATE services SET name=?,description=?,price=?,duration=? WHERE id=?',
      [name, description, price, duration, req.params.id]
    );
    res.json({ success: true, message: 'Service updated.' });
  } catch (err) {
    console.error('❌ Server Error:', err);
    res.status(500).json({ success: false, message: 'Database error' });
  }
});

// DELETE /api/services/:id (admin)
router.delete('/:id', requireAdmin, async (req, res) => {
  try {
    const result = await execute('DELETE FROM services WHERE id=?', [req.params.id]);
    if (result.changes === 0) return res.status(404).json({ success: false, message: 'Service not found.' });
    res.json({ success: true, message: 'Service deleted.' });
  } catch (err) {
    console.error('❌ Server Error:', err);
    res.status(500).json({ success: false, message: 'Database error' });
  }
});

module.exports = router;
