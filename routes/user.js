/**
 * routes/user.js — Customer Login & Dashboard
 */
const express = require('express');
const router = express.Router();
const { queryOne, queryAll, execute } = require('../db');
const { requireUser } = require('../middleware/auth');

function normalizePhone(value) {
  return String(value || '').replace(/\D/g, '');
}

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatInr(value) {
  const n = Number(value || 0);
  return `Rs ${n.toLocaleString('en-IN')}`;
}

router.get('/', (req, res) => {
  if (!req.session.user) return res.redirect('/user/login');
  return res.redirect('/user/dashboard');
});

router.get('/login', (req, res) => {
  if (req.session.user) return res.redirect('/user/dashboard');
  res.send(loginPage());
});

router.post('/login', async (req, res) => {
  try {
    const bookingId = String(req.body.bookingId || '').trim();
    const phone = String(req.body.phone || '').trim();
    if (!bookingId || !phone) return res.send(loginPage('Booking ID and phone are required.'));
    if (!/^\d+$/.test(bookingId) || bookingId.length > 12 || phone.length > 24) {
      return res.send(loginPage('Invalid Booking ID or phone number.'));
    }

    const booking = await queryOne('SELECT * FROM bookings WHERE id = ?', [bookingId]);
    if (!booking || normalizePhone(booking.phone) !== normalizePhone(phone)) {
      return res.send(loginPage('Invalid Booking ID or phone number.'));
    }

    req.session.regenerate((regenErr) => {
      if (regenErr) return res.send(loginPage('Server error. Please try again.'));
      req.session.user = {
        bookingId: booking.id,
        phone: normalizePhone(booking.phone),
        name: booking.name
      };
      return res.redirect('/user/dashboard');
    });
  } catch (err) {
    console.error('❌ User login error:', err);
    res.send(loginPage('Server error. Please try again.'));
  }
});

router.get('/logout', (req, res) => {
  req.session.user = null;
  req.session.destroy(() => res.redirect('/user/login'));
});

router.get('/dashboard', requireUser, async (req, res) => {
  try {
    const seedBooking = await queryOne('SELECT * FROM bookings WHERE id = ?', [req.session.user.bookingId]);
    if (!seedBooking || normalizePhone(seedBooking.phone) !== req.session.user.phone) {
      req.session.destroy(() => {});
      return res.redirect('/user/login');
    }

    const allRows = await queryAll(
      'SELECT * FROM bookings WHERE phone = ? ORDER BY created_at DESC',
      [seedBooking.phone]
    );
    const serviceRows = await queryAll('SELECT name, price FROM services');
    const servicePriceMap = new Map(serviceRows.map((s) => [String(s.name || '').trim(), Number(s.price || 0)]));
    const bookings = allRows.map((row) => {
      const amount = servicePriceMap.get(String(row.service || '').trim()) || 0;
      const paidAmount = Number(row.payment_amount || 0);
      return {
        ...row,
        amount,
        paid_amount: paidAmount,
        payment_method: row.payment_method || null,
        payment_status: row.payment_status || 'pending'
      };
    });

    const summary = {
      totalAppointments: bookings.length,
      pendingAppointments: bookings.filter((b) => b.status === 'pending').length,
      confirmedAppointments: bookings.filter((b) => b.status === 'confirmed').length,
      totalAmount: bookings.reduce((acc, b) => acc + Number(b.amount || 0), 0),
      totalPaid: bookings.reduce((acc, b) => acc + Number(b.paid_amount || 0), 0)
    };

    res.send(dashboardPage(seedBooking, bookings, summary));
  } catch (err) {
    console.error('❌ User dashboard error:', err);
    res.status(500).send('<h1>Unable to load dashboard</h1>');
  }
});

router.post('/payment', requireUser, async (req, res) => {
  try {
    const bookingId = String(req.body.bookingId || '').trim();
    const paymentMethod = String(req.body.paymentMethod || '').trim().toLowerCase();
    const allowed = new Set(['upi', 'card']);

    if (!bookingId || !allowed.has(paymentMethod)) {
      return res.status(400).send('<h1>Invalid booking ID or payment method</h1><a href="/user/dashboard">Back</a>');
    }

    const booking = await queryOne('SELECT id, phone, status, payment_status, service FROM bookings WHERE id = ?', [bookingId]);
    if (!booking || normalizePhone(booking.phone) !== req.session.user.phone) {
      return res.status(403).send('<h1>You are not allowed to update this booking.</h1><a href="/user/dashboard">Back</a>');
    }
    if (booking.status !== 'confirmed') {
      return res.status(400).send('<h1>Payment can be updated only for confirmed appointments.</h1><a href="/user/dashboard">Back</a>');
    }
    const payStatus = String(booking.payment_status || '').toLowerCase();
    if (payStatus === 'paid' || payStatus === 'submitted') {
      return res.status(400).send('<h1>Payment already submitted. Editing is locked.</h1><a href="/user/dashboard">Back</a>');
    }
    const service = await queryOne('SELECT price FROM services WHERE name = ?', [booking.service]);
    const amount = Number(service?.price || 0);

    await execute(
      `UPDATE bookings
       SET payment_method = ?, payment_status = ?, payment_amount = ?, updated_at = datetime('now','localtime')
       WHERE id = ?`,
      [paymentMethod, 'submitted', amount, bookingId]
    );

    res.redirect('/user/dashboard');
  } catch (err) {
    console.error('❌ User payment update error:', err);
    res.status(500).send('<h1>Unable to update payment method</h1><a href="/user/dashboard">Back</a>');
  }
});

function loginPage(error = '') {
  return `<!DOCTYPE html>
<html>
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>User Login — Prime Look</title>
  <style>
    body{margin:0;font-family:Segoe UI,Arial,sans-serif;background:#0f0f0f;color:#eee}
    .wrap{min-height:100vh;display:flex;align-items:center;justify-content:center;padding:20px}
    .card{width:100%;max-width:420px;background:#171717;border:1px solid #333;border-top:3px solid #c9a84c;padding:28px}
    h1{margin:0 0 6px;color:#c9a84c;letter-spacing:.08em;font-weight:500}
    p{margin:0 0 18px;color:#aaa;font-size:.92rem}
    .fg{margin-bottom:12px}
    label{display:block;margin-bottom:5px;color:#bbb;font-size:.85rem}
    input{width:100%;padding:11px;border:1px solid #444;background:#0e0e0e;color:#eee;outline:none}
    input:focus{border-color:#c9a84c}
    button{width:100%;padding:12px;border:none;background:#c9a84c;color:#111;font-weight:700;cursor:pointer;margin-top:8px}
    .error{margin-bottom:12px;background:#471d1d;color:#ffb4b4;padding:10px;border:1px solid #7a2f2f}
    .tip{margin-top:12px;color:#8f8f8f;font-size:.82rem}
    .login-footer{margin-top:18px;padding-top:12px;border-top:1px solid #2e2e2e;text-align:center}
    .back-link{display:inline-block;color:#c9a84c;font-size:.84rem}
    .back-link:hover{text-decoration:underline}
  </style>
</head>
<body>
  <div class="wrap">
    <div class="card">
      <h1>Prime Look</h1>
      <p>Customer appointment login</p>
      ${error ? `<div class="error">${escapeHtml(error)}</div>` : ''}
      <form method="POST" action="/user/login">
        <div class="fg">
          <label>Booking ID</label>
          <input name="bookingId" placeholder="Ex: 1" required />
        </div>
        <div class="fg">
          <label>Phone Number</label>
          <input name="phone" placeholder="+91 98765 43210" required />
        </div>
        <button type="submit">Login</button>
      </form>
      <div class="tip">Use your numeric Booking ID (for example: 1) and the same phone number used while booking.</div>
      <div class="login-footer">
        <a class="back-link" href="/">← Back to Website</a>
      </div>
    </div>
  </div>
</body>
</html>`;
}

function dashboardPage(primaryBooking, bookings, summary) {
  const confirmedBookings = bookings.filter((b) => b.status === 'confirmed');

  const confirmedPaymentRows = confirmedBookings.map((b) => `
    <tr>
      <td>${escapeHtml(b.id)}</td>
      <td>${escapeHtml(b.service || '-')}</td>
      <td>${escapeHtml(formatInr(b.amount || 0))}</td>
      <td>
        ${(String(b.payment_status || '').toLowerCase() === 'paid' || String(b.payment_status || '').toLowerCase() === 'submitted') ? `
        <div style="display:grid;grid-template-columns:1fr 1fr 1fr auto;gap:10px;align-items:end">
          <div style="padding:10px;border:1px solid #3a3a3a;background:#101010;color:#ececec">${escapeHtml((b.payment_method || '-').toUpperCase())}</div>
          <div style="padding:10px;border:1px solid #3a3a3a;background:#101010;color:#ececec">${escapeHtml(formatInr(b.amount || 0))}</div>
          <div style="padding:10px;border:1px solid #3a3a3a;background:#101010;color:${String(b.payment_status || '').toLowerCase() === 'paid' ? '#7fd19e' : '#ffd27f'};font-weight:700">${escapeHtml((b.payment_status || 'submitted').toUpperCase())}</div>
          <button type="button" disabled style="padding:10px;border:none;background:#2f2f2f;color:#888;cursor:not-allowed">Locked</button>
        </div>` : `
        <form class="pm-form" method="POST" action="/user/payment" style="grid-template-columns:1fr 1fr 1fr auto">
          <input type="hidden" name="bookingId" value="${escapeHtml(b.id)}" />
          <select name="paymentMethod" required>
            <option value="upi"${b.payment_method==='upi' ? ' selected' : ''}>UPI</option>
            <option value="card"${b.payment_method==='card' ? ' selected' : ''}>Card</option>
          </select>
          <div style="padding:10px;border:1px solid #3a3a3a;background:#101010;color:#ececec">${escapeHtml(formatInr(b.amount || 0))}</div>
          <div style="padding:10px;border:1px solid #3a3a3a;background:#101010;color:#ececec">${escapeHtml((b.payment_status || 'pending').toUpperCase())}</div>
          <button type="submit">Pay</button>
        </form>`}
      </td>
    </tr>
  `).join('');

  const rows = bookings.map((b) => `
    <tr>
      <td>${escapeHtml(b.id)}</td>
      <td>${escapeHtml(b.service || '-')}</td>
      <td>${escapeHtml(b.branch || '-')}</td>
      <td>${escapeHtml(b.date || '-')}</td>
      <td>${escapeHtml(b.time || '-')}</td>
      <td>${escapeHtml(formatInr(b.amount || 0))}</td>
      <td>${escapeHtml(formatInr(b.paid_amount || 0))}</td>
      <td>${escapeHtml((b.status || '-').toUpperCase())}</td>
      <td>${escapeHtml((b.payment_method || '-').toUpperCase())}</td>
      <td>${escapeHtml((b.payment_status || '-').toUpperCase())}</td>
    </tr>
  `).join('');

  return `<!DOCTYPE html>
<html>
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>My Appointments — Prime Look</title>
  <style>
    body{margin:0;font-family:Segoe UI,Arial,sans-serif;background:#101010;color:#ececec}
    .top{padding:18px 22px;background:#0b0b0b;border-bottom:1px solid #333;display:flex;justify-content:space-between;gap:12px;align-items:center}
    .title{font-size:1.05rem;color:#c9a84c}
    .btn{padding:9px 12px;background:#212121;border:1px solid #444;color:#ddd;text-decoration:none}
    .wrap{padding:22px;display:grid;gap:18px}
    .card{background:#171717;border:1px solid #333;padding:16px}
    .stats{display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:10px}
    .stat{background:#121212;border:1px solid #2f2f2f;padding:12px}
    .stat .n{font-size:1.2rem;font-weight:700;color:#c9a84c}
    .stat .l{font-size:.76rem;color:#9f9f9f;text-transform:uppercase;letter-spacing:.05em}
    .grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:10px}
    .k{color:#9f9f9f;font-size:.8rem;text-transform:uppercase;letter-spacing:.06em}
    .v{font-size:.95rem;color:#f2f2f2;margin-top:2px}
    .pm-form{display:grid;grid-template-columns:1.2fr 1fr 1fr auto;gap:10px;align-items:end}
    .pm-form select,.pm-form button{padding:10px;border:1px solid #3a3a3a;background:#101010;color:#ececec}
    .pm-form button{background:#c9a84c;color:#111;border:none;font-weight:700;cursor:pointer}
    table{width:100%;border-collapse:collapse}
    th,td{padding:10px;border-bottom:1px solid #2b2b2b;text-align:left;font-size:.88rem}
    th{color:#b1b1b1;background:#121212}
    @media (max-width:680px){.top{flex-direction:column;align-items:flex-start}.pm-form{grid-template-columns:1fr}}
  </style>
</head>
<body>
  <div class="top">
    <div>
      <div class="title">My Appointment Details</div>
      <div style="font-size:.85rem;color:#9e9e9e">Logged in as ${escapeHtml(primaryBooking.name || 'Customer')}</div>
    </div>
    <a class="btn" href="/user/logout">Logout</a>
  </div>

  <div class="wrap">
    <div class="card">
      <div class="stats">
        <div class="stat"><div class="n">${summary.totalAppointments}</div><div class="l">Total Appointments</div></div>
        <div class="stat"><div class="n">${summary.pendingAppointments}</div><div class="l">Pending</div></div>
        <div class="stat"><div class="n">${summary.confirmedAppointments}</div><div class="l">Confirmed</div></div>
        <div class="stat"><div class="n">${escapeHtml(formatInr(summary.totalAmount))}</div><div class="l">Total Amount</div></div>
        <div class="stat"><div class="n">${escapeHtml(formatInr(summary.totalPaid))}</div><div class="l">Total Paid</div></div>
      </div>
    </div>

    <div class="card">
      <div class="grid">
        <div><div class="k">Name</div><div class="v">${escapeHtml(primaryBooking.name || '-')}</div></div>
        <div><div class="k">Phone</div><div class="v">${escapeHtml(primaryBooking.phone || '-')}</div></div>
        <div><div class="k">Email</div><div class="v">${escapeHtml(primaryBooking.email || '-')}</div></div>
        <div><div class="k">Primary Booking ID</div><div class="v">${escapeHtml(primaryBooking.id || '-')}</div></div>
      </div>
    </div>

    <div class="card">
      <div style="margin-bottom:10px;color:#c9a84c">Confirmed Appointments Payment</div>
      ${confirmedBookings.length ? `
      <table>
        <thead>
          <tr>
            <th>Booking ID</th>
            <th>Service</th>
            <th>Total Amount</th>
            <th>Payment Update</th>
          </tr>
        </thead>
        <tbody>
          ${confirmedPaymentRows}
        </tbody>
      </table>
      ` : `<div style="color:#9f9f9f;font-size:.88rem">No confirmed appointments available for payment update.</div>`}
    </div>

    <div class="card">
      <div style="margin-bottom:10px;color:#c9a84c">All Appointments (${bookings.length})</div>
      <table>
        <thead>
          <tr>
            <th>Booking ID</th>
            <th>Service</th>
            <th>Branch</th>
            <th>Date</th>
            <th>Time</th>
            <th>Total Amount</th>
            <th>Paid Amount</th>
            <th>Status</th>
            <th>Payment Method</th>
            <th>Payment Status</th>
          </tr>
        </thead>
        <tbody>
          ${rows || '<tr><td colspan="10">No appointments found.</td></tr>'}
        </tbody>
      </table>
    </div>
  </div>
</body>
</html>`;
}

module.exports = router;
