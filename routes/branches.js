/**
 * routes/branches.js
 */
const express = require('express');
const router  = express.Router();
const { queryAll, execute } = require('../db');
const { requireAdmin } = require('../middleware/auth');

router.get('/', async (req, res) => {
  try {
    const branches = await queryAll('SELECT * FROM branches WHERE COALESCE(is_active,1)=1 ORDER BY id');
    res.json({ success: true, branches });
  } catch (err) {
    console.error('❌ Server Error:', err);
    res.status(500).json({ success: false, message: 'Database error' });
  }
});

router.post('/', requireAdmin, async (req, res) => {
  try {
    const { name, city, address, phone, email, hours } = req.body;
    if (!name || !city) return res.status(400).json({ success: false, message: 'Name and city are required.' });
    
    const result = await execute(
      'INSERT INTO branches (name,city,address,phone,email,hours) VALUES (?,?,?,?,?,?)',
      [name, city, address, phone, email, hours]
    );
    res.status(201).json({ success: true, id: result.lastId, message: 'Branch added successfully.' });
  } catch (err) {
    console.error('❌ Server Error:', err);
    res.status(500).json({ success: false, message: 'Database error' });
  }
});

router.put('/:id', requireAdmin, async (req, res) => {
  try {
    const { name, city, address, phone, email, hours } = req.body;
    if (!name || !city) return res.status(400).json({ success: false, message: 'Name and city are required.' });

    await execute(
      'UPDATE branches SET name=?,city=?,address=?,phone=?,email=?,hours=? WHERE id=?',
      [name, city, address, phone, email, hours, req.params.id]
    );
    res.json({ success: true });
  } catch (err) {
    console.error('❌ Server Error:', err);
    res.status(500).json({ success: false, message: 'Database error' });
  }
});

router.delete('/:id', requireAdmin, async (req, res) => {
  try {
    const result = await execute('DELETE FROM branches WHERE id=?', [req.params.id]);
    if (result.changes === 0) return res.status(404).json({ success: false, message: 'Branch not found.' });
    res.json({ success: true, message: 'Branch deleted.' });
  } catch (err) {
    console.error('❌ Server Error:', err);
    res.status(500).json({ success: false, message: 'Database error' });
  }
});

module.exports = router;
