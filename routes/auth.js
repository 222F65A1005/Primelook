/**
 * routes/auth.js — Admin Login / Logout
 */
const express = require('express');
const router  = express.Router();
const bcrypt  = require('bcryptjs');
const { queryOne, execute } = require('../db');

// POST /auth/login
router.post('/login', async (req, res) => {
  try {
    const username = String(req.body.username || '').trim();
    const password = String(req.body.password || '');
    if (!username || !password) return res.status(400).json({ success: false, message: 'Username and password required.' });
    if (username.length > 64 || password.length > 256) {
      return res.status(400).json({ success: false, message: 'Invalid credentials format.' });
    }

    const user = await queryOne('SELECT * FROM admin_users WHERE username = ?', [username]);
    if (!user || !bcrypt.compareSync(password, user.password)) {
      return res.status(401).json({ success: false, message: 'Invalid credentials.' });
    }

    req.session.regenerate((regenErr) => {
      if (regenErr) return res.status(500).json({ success: false, message: 'Server error' });
      req.session.admin = { id: user.id, username: user.username, name: user.name, role: user.role };
      res.json({ success: true, message: 'Logged in.', admin: req.session.admin });
    });
  } catch (err) {
    console.error('❌ Server Error:', err);
    res.status(500).json({ success: false, message: 'Server error' });
  }
});

// POST /auth/logout
router.post('/logout', (req, res) => {
  req.session.destroy();
  res.json({ success: true, message: 'Logged out.' });
});

// GET /auth/me
router.get('/me', (req, res) => {
  if (!req.session.admin) return res.status(401).json({ success: false });
  res.json({ success: true, admin: req.session.admin });
});

module.exports = router;
