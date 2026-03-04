/**
 * routes/contacts.js
 */
const express = require('express');
const router  = express.Router();
const { queryAll, execute } = require('../db');
const { requireAdmin } = require('../middleware/auth');
const { encryptText, decryptText } = require('../utils/crypto');

function genId() { return 'MSG-' + Date.now().toString(36).toUpperCase(); }

// POST /api/contact
router.post('/', async (req, res) => {
  try {
    const { name, email, phone, subject, message } = req.body;
    if (!name || !message) return res.status(400).json({ success: false, message: 'Name and message are required.' });

    const id = genId();
    await execute(
      'INSERT INTO contacts (id, name, email, phone, subject, message) VALUES (?, ?, ?, ?, ?, ?)',
      [id, name.trim(), email?.trim() || null, phone?.trim() || null, subject?.trim() || null, encryptText(message.trim())]
    );

    console.log(`📩 Contact [${id}]: ${name}`);
    res.json({ success: true, message: "Message received! We'll get back to you soon." });
  } catch (err) {
    console.error('❌ Server Error:', err);
    res.status(500).json({ success: false, message: 'Database error' });
  }
});

// GET /api/contact (admin)
router.get('/', requireAdmin, async (req, res) => {
  try {
    const { status } = req.query;
    let sql = 'SELECT * FROM contacts';
    const params = [];
    if (status) { sql += ' WHERE status = ?'; params.push(status); }
    sql += ' ORDER BY created_at DESC';
    
    const contacts = (await queryAll(sql, params)).map((c) => ({
      ...c,
      message: decryptText(c.message)
    }));
    res.json({ success: true, total: contacts.length, contacts });
  } catch (err) {
    console.error('❌ Server Error:', err);
    res.status(500).json({ success: false, message: 'Database error' });
  }
});

// PATCH /api/contact/:id — mark read/replied
router.patch('/:id', requireAdmin, async (req, res) => {
  try {
    const { status } = req.body;
    await execute('UPDATE contacts SET status = ? WHERE id = ?', [status, req.params.id]);
    res.json({ success: true, message: 'Contact updated.' });
  } catch (err) {
    console.error('❌ Server Error:', err);
    res.status(500).json({ success: false, message: 'Database error' });
  }
});

module.exports = router;
