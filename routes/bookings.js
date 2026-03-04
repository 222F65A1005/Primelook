/**
 * routes/bookings.js
 * POST /api/bookings      — Create booking
 * GET  /api/bookings      — List bookings (admin)
 * GET  /api/bookings/:id  — Single booking
 * PATCH /api/bookings/:id — Update status
 * GET  /api/bookings/availability — Check available slots
 */

const express = require('express');
const router  = express.Router();
const { queryAll, queryOne, execute } = require('../db');
const { sendBookingConfirmation, sendAdminNotification } = require('../mailer');
const { sendAppointmentEmail } = require('../notifications/appointment');
const { sendBookingSMS } = require('../notifications/sms');
const { requireAdmin } = require('../middleware/auth');
const { encryptText, decryptText } = require('../utils/crypto');

// ── Helpers ─────────────────────────────────
function validateBooking(data) {
  const errors = [];
  if (!data.name || data.name.trim().length < 2) errors.push('Valid name is required.');
  if (!data.phone || !/^[\+]?[\d\s\-\(\)]{7,15}$/.test(data.phone)) errors.push('Valid phone number is required.');
  if (!data.email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(data.email).trim())) errors.push('Valid email is required.');
  if (!data.service) errors.push('Please select a service.');
  if (!data.branch)  errors.push('Please select a branch.');
  if (!data.date) errors.push('Please select appointment date.');
  if (!data.time) errors.push('Please select appointment time.');
  return errors;
}

// ── POST /api/bookings — Create appointment ──
router.post('/', async (req, res) => {
  try {
    const { name, phone, email, service, branch, date, time, message } = req.body;

    const errors = validateBooking(req.body);
    if (errors.length) return res.status(400).json({ success: false, message: errors.join(' ') });

    // Check slot conflict (date/time/branch are mandatory)
    const conflict = await queryOne(
      `SELECT id FROM bookings WHERE date = ? AND time = ? AND branch = ? AND status NOT IN ('cancelled','rejected')`,
      [date, time, branch]
    );
    if (conflict) {
      return res.status(409).json({
        success: false,
        message: `That slot (${date} at ${time}) at ${branch} is already booked. Please choose another time.`
      });
    }

    const result = await execute(
      `INSERT INTO bookings (name, phone, email, service, branch, date, time, message, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending')`,
      [name.trim(), phone.trim(), email?.trim() || null, service, branch,
       date || null, time || null, encryptText(message?.trim() || null)]
    );

    const booking = await queryOne('SELECT * FROM bookings WHERE id = ?', [result.lastId]);
    const bookingForNotification = {
      ...booking,
      message: decryptText(booking.message)
    };

    // Send emails (non-blocking)
    sendBookingConfirmation(bookingForNotification).catch(e => console.error('Email error:', e));
    sendAppointmentEmail(bookingForNotification).catch(e => console.error('Appointment email error:', e));
    sendAdminNotification(bookingForNotification).catch(e => console.error('Admin email error:', e));
    sendBookingSMS(bookingForNotification).catch(e => console.error('SMS error:', e.message || e));

    console.log(`✅ Booking [${booking.id}]: ${name} | ${service} | ${branch}`);

    res.status(201).json({
      success: true,
      message: 'Appointment confirmed! We will contact you within 2 hours.',
      bookingId: booking.id,
      booking: { id: booking.id, name: booking.name, service, branch, date, time, status: 'pending' }
    });
  } catch (err) {
    console.error('Booking error:', err);
    res.status(500).json({ success: false, message: 'Server error. Please call us directly.' });
  }
});

// ── GET /api/bookings/availability ──────────
router.get('/availability', async (req, res) => {
  try {
    const { date, branch } = req.query;
    if (!date) return res.status(400).json({ success: false, message: 'Date is required.' });

    const allSlots = ['10:00 AM','11:00 AM','12:00 PM','1:00 PM','2:00 PM','3:00 PM','4:00 PM','5:00 PM','6:00 PM','7:00 PM'];

    let query = `SELECT time FROM bookings WHERE date = ? AND status NOT IN ('cancelled','rejected')`;
    const params = [date];
    if (branch) { query += ' AND branch = ?'; params.push(branch); }

    const booked = await queryAll(query, params);
    const bookedTimes = booked.map(r => r.time);
    const available = allSlots.filter(s => !bookedTimes.includes(s));

    res.json({ success: true, date, branch: branch || 'all', available, booked: bookedTimes });
  } catch (err) {
    console.error('❌ Server Error:', err);
    res.status(500).json({ success: false, message: 'Database error' });
  }
});

// ── GET /api/bookings — List all (admin) ────
router.get('/', requireAdmin, async (req, res) => {
  try {
    const { status, branch, service, date, search, page = 1, limit = 20 } = req.query;

    let where = 'WHERE 1=1';
    const params = [];

    if (status)  { where += ' AND status = ?';              params.push(status); }
    if (branch)  { where += ' AND branch = ?';              params.push(branch); }
    if (service) { where += ' AND service LIKE ?';           params.push(`%${service}%`); }
    if (date)    { where += ' AND date = ?';                 params.push(date); }
    if (search)  { where += ' AND (name LIKE ? OR phone LIKE ?)'; params.push(`%${search}%`, `%${search}%`); }

    const offset = (parseInt(page) - 1) * parseInt(limit);
    const totalResult = await queryOne(`SELECT COUNT(*) as c FROM bookings ${where}`, params);
    const total = totalResult.c;
    const rows = await queryAll(
      `SELECT * FROM bookings ${where} ORDER BY created_at DESC LIMIT ? OFFSET ?`,
      [...params, parseInt(limit), offset]
    );
    const bookings = rows.map((r) => ({ ...r, message: decryptText(r.message) }));

    res.json({ success: true, total, page: parseInt(page), pages: Math.ceil(total / limit), bookings });
  } catch (err) {
    console.error('❌ Server Error:', err);
    res.status(500).json({ success: false, message: 'Database error' });
  }
});

// ── GET /api/bookings/stats ──────────────────
router.get('/stats', requireAdmin, async (req, res) => {
  try {
    const today = new Date().toISOString().split('T')[0];

    const [
      totalResult,
      pendingResult,
      confirmedResult,
      todayResult,
      messagesResult,
      byService,
      byBranch,
      recent
    ] = await Promise.all([
      queryOne("SELECT COUNT(*) as c FROM bookings"),
      queryOne("SELECT COUNT(*) as c FROM bookings WHERE status='pending'"),
      queryOne("SELECT COUNT(*) as c FROM bookings WHERE status='confirmed'"),
      queryOne("SELECT COUNT(*) as c FROM bookings WHERE date=?", [today]),
      queryOne("SELECT COUNT(*) as c FROM contacts WHERE status='unread'"),
      queryAll("SELECT service, COUNT(*) as count FROM bookings GROUP BY service ORDER BY count DESC"),
      queryAll("SELECT branch, COUNT(*) as count FROM bookings GROUP BY branch ORDER BY count DESC"),
      queryAll("SELECT * FROM bookings ORDER BY created_at DESC LIMIT 5")
    ]);

    const stats = {
      total: totalResult.c,
      pending: pendingResult.c,
      confirmed: confirmedResult.c,
      today: todayResult.c,
      messages: messagesResult.c,
      byService: byService,
      byBranch: byBranch,
      recent: recent.map((r) => ({ ...r, message: decryptText(r.message) })),
    };

    res.json({ success: true, stats });
  } catch (err) {
    console.error('❌ Server Error:', err);
    res.status(500).json({ success: false, message: 'Database error' });
  }
});

// ── GET /api/bookings/:id ────────────────────
router.get('/:id', requireAdmin, async (req, res) => {
  try {
    const booking = await queryOne('SELECT * FROM bookings WHERE id = ?', [req.params.id]);
    if (!booking) return res.status(404).json({ success: false, message: 'Booking not found.' });
    res.json({ success: true, booking: { ...booking, message: decryptText(booking.message) } });
  } catch (err) {
    console.error('❌ Server Error:', err);
    res.status(500).json({ success: false, message: 'Database error' });
  }
});

// ── PATCH /api/bookings/:id — Update status ──
router.patch('/:id', requireAdmin, async (req, res) => {
  try {
    const allowedStatus = new Set(['pending', 'confirmed', 'completed', 'cancelled', 'rejected']);
    const status = req.body.status ? String(req.body.status).trim().toLowerCase() : null;
    const notes = req.body.notes;

    const booking = await queryOne('SELECT * FROM bookings WHERE id = ?', [req.params.id]);
    if (!booking) return res.status(404).json({ success: false, message: 'Booking not found.' });
    if (status && !allowedStatus.has(status)) {
      return res.status(400).json({ success: false, message: 'Invalid status.' });
    }

    await execute(
      `UPDATE bookings SET status = ?, notes = ?, updated_at = datetime('now','localtime') WHERE id = ?`,
      [status || booking.status, notes || booking.notes, req.params.id]
    );

    res.json({ success: true, message: `Booking ${status || 'updated'}.` });
  } catch (err) {
    console.error('❌ Server Error:', err);
    res.status(500).json({ success: false, message: 'Database error' });
  }
});

// ── DELETE /api/bookings/:id ─────────────────
router.delete('/:id', requireAdmin, async (req, res) => {
  try {
    const result = await execute('DELETE FROM bookings WHERE id = ?', [req.params.id]);
    if (result.changes === 0) return res.status(404).json({ success: false, message: 'Booking not found.' });
    res.json({ success: true, message: 'Booking deleted.' });
  } catch (err) {
    console.error('❌ Server Error:', err);
    res.status(500).json({ success: false, message: 'Database error' });
  }
});

module.exports = router;
