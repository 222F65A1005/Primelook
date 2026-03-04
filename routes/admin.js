/**
 * routes/admin.js — Full Admin Dashboard (Server-Side Rendered HTML)
 */
const express = require('express');
const router  = express.Router();
const { queryAll, queryOne, execute } = require('../db');
const { requireAdmin } = require('../middleware/auth');
const { decryptText } = require('../utils/crypto');

// ── Login Page ───────────────────────────────
router.get('/login', (req, res) => {
  if (req.session.admin) return res.redirect('/admin');
  res.send(loginPage());
});

router.post('/login', async (req, res) => {
  try {
    const bcrypt = require('bcryptjs');
    const username = String(req.body.username || '').trim();
    const password = String(req.body.password || '');
    if (!username || !password || username.length > 64 || password.length > 256) {
      return res.send(loginPage('Invalid username or password.'));
    }
    const user = await queryOne('SELECT * FROM admin_users WHERE username = ?', [username]);
    if (user && bcrypt.compareSync(password, user.password)) {
      return req.session.regenerate((regenErr) => {
        if (regenErr) return res.send(loginPage('Server error. Please try again.'));
        req.session.admin = { id: user.id, username: user.username, name: user.name, role: user.role };
        return res.redirect('/admin');
      });
    }
    res.send(loginPage('Invalid username or password.'));
  } catch (err) {
    console.error('❌ Login error:', err);
    res.send(loginPage('Server error. Please try again.'));
  }
});

router.get('/logout', (req, res) => {
  req.session.destroy();
  res.redirect('/admin/login');
});

// ── Dashboard Home ───────────────────────────
router.get('/', requireAdmin, async (req, res) => {
  try {
    const today = new Date().toISOString().split('T')[0];

    const [
      totalResult,
      pendingResult,
      confirmedResult,
      todayResult,
      messagesResult,
      recent,
      byBranch
    ] = await Promise.all([
      queryOne("SELECT COUNT(*) as c FROM bookings"),
      queryOne("SELECT COUNT(*) as c FROM bookings WHERE status='pending'"),
      queryOne("SELECT COUNT(*) as c FROM bookings WHERE status='confirmed'"),
      queryOne("SELECT COUNT(*) as c FROM bookings WHERE date=?", [today]),
      queryOne("SELECT COUNT(*) as c FROM contacts WHERE status='unread'"),
      queryAll("SELECT * FROM bookings ORDER BY created_at DESC LIMIT 8"),
      queryAll("SELECT branch, COUNT(*) as count FROM bookings GROUP BY branch ORDER BY count DESC")
    ]);

    const stats = {
      total: totalResult.c,
      pending: pendingResult.c,
      confirmed: confirmedResult.c,
      today: todayResult.c,
      messages: messagesResult.c,
    };

    res.send(dashboardPage(req.session.admin, stats, recent, byBranch));
  } catch (err) {
    console.error('❌ Dashboard error:', err);
    res.status(500).send('<h1>Error loading dashboard</h1>');
  }
});

// ── Bookings Page ────────────────────────────
router.get('/bookings', requireAdmin, async(req, res) => {
  try {
    const { status = '', search = '', branch = '' } = req.query;

    let where = 'WHERE 1=1';
    const params = [];
    if (status) { where += ' AND status=?'; params.push(status); }
    if (branch) { where += ' AND branch=?'; params.push(branch); }
    if (search) { where += ' AND (name LIKE ? OR phone LIKE ? OR id LIKE ?)'; params.push(`%${search}%`,`%${search}%`,`%${search}%`); }

    const bookings = await queryAll(`SELECT * FROM bookings ${where} ORDER BY created_at DESC LIMIT 100`, params);
    const branchesResult = await queryAll('SELECT DISTINCT branch FROM bookings ORDER BY branch');
    const branches = branchesResult.map(r => r.branch);

    res.send(bookingsPage(req.session.admin, bookings, branches, { status, search, branch }));
  } catch (err) {
    console.error('❌ Bookings error:', err);
    res.status(500).send('<h1>Error loading bookings</h1>');
  }
});

// ── Payments Page (confirmed only) ───────────
router.get('/payments', requireAdmin, async (req, res) => {
  try {
    const bookings = await queryAll(
      "SELECT * FROM bookings WHERE status IN ('confirmed','completed') ORDER BY created_at DESC LIMIT 200"
    );
    const services = await queryAll('SELECT name, price FROM services');
    const servicePriceMap = new Map(services.map(s => [String(s.name || '').trim(), Number(s.price || 0)]));
    const enriched = bookings.map(b => ({
      ...b,
      total_amount: servicePriceMap.get(String(b.service || '').trim()) || 0
    }));
    res.send(paymentsPage(req.session.admin, enriched));
  } catch (err) {
    console.error('❌ Payments error:', err);
    res.status(500).send('<h1>Error loading payments</h1>');
  }
});

// ── Update Booking Status ────────────────────
router.post('/bookings/:id/status', requireAdmin, async (req, res) => {
  try {
    const allowedStatus = new Set(['pending', 'confirmed', 'completed', 'cancelled', 'rejected']);
    const status = String(req.body.status || '').trim().toLowerCase();
    if (!allowedStatus.has(status)) {
      return res.redirect(req.get('Referer') || '/admin/bookings');
    }

    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.redirect(req.get('Referer') || '/admin/bookings');
    }

    const result = await execute(
      "UPDATE bookings SET status=?,updated_at=datetime('now','localtime') WHERE id=?",
      [status, id]
    );
    if (!result.changes) {
      return res.redirect(req.get('Referer') || '/admin/bookings');
    }
    return res.redirect(req.get('Referer') || '/admin/bookings');
  } catch (err) {
    console.error('❌ Update status error:', err);
    res.redirect(req.get('Referer') || '/admin/bookings');
  }
});

// ── Update Booking Payment ───────────────────
router.post('/bookings/:id/payment', requireAdmin, async (req, res) => {
  try {
    const paymentMethod = String(req.body.payment_method || '').trim().toLowerCase();
    const allowedMethod = new Set(['', 'upi', 'card']);
    if (!allowedMethod.has(paymentMethod)) {
      return res.redirect(req.get('Referer') || '/admin/bookings');
    }

    const booking = await queryOne('SELECT status, payment_status FROM bookings WHERE id=?', [req.params.id]);
    if (!booking || !['confirmed','completed'].includes(booking.status)) {
      return res.redirect(req.get('Referer') || '/admin/bookings');
    }
    if ((booking.payment_status || '').toLowerCase() === 'paid') {
      return res.redirect(req.get('Referer') || '/admin/bookings');
    }

    await execute(
      "UPDATE bookings SET payment_method=?, updated_at=datetime('now','localtime') WHERE id=?",
      [paymentMethod || null, req.params.id]
    );
    res.redirect(req.get('Referer') || '/admin/bookings');
  } catch (err) {
    console.error('❌ Update payment error:', err);
    res.redirect(req.get('Referer') || '/admin/bookings');
  }
});

// ── Mark Payment Received (auto amount) ─────
router.post('/bookings/:id/receive', requireAdmin, async (req, res) => {
  try {
    const booking = await queryOne('SELECT id, status, service, payment_method, payment_status FROM bookings WHERE id=?', [req.params.id]);
    if (!booking || !['confirmed', 'completed'].includes(booking.status) || !booking.payment_method || booking.payment_status === 'paid') {
      return res.redirect(req.get('Referer') || '/admin/payments');
    }

    const service = await queryOne('SELECT price FROM services WHERE name=?', [booking.service]);
    const amount = Number(service?.price || 0);

    await execute(
      "UPDATE bookings SET payment_amount=?, payment_status='paid', updated_at=datetime('now','localtime') WHERE id=?",
      [amount, req.params.id]
    );
    res.redirect(req.get('Referer') || '/admin/bookings');
  } catch (err) {
    console.error('❌ Mark payment received error:', err);
    res.redirect(req.get('Referer') || '/admin/payments');
  }
});

// ── Messages Page ────────────────────────────
router.get('/messages', requireAdmin, async (req, res) => {
  try {
    const contacts = (await queryAll("SELECT * FROM contacts ORDER BY created_at DESC")).map((c) => ({
      ...c,
      message: decryptText(c.message)
    }));
    res.send(messagesPage(req.session.admin, contacts));
  } catch (err) {
    console.error('❌ Messages error:', err);
    res.status(500).send('<h1>Error loading messages</h1>');
  }
});

router.post('/messages/:id/read', requireAdmin, async (req, res) => {
  try {
    await execute("UPDATE contacts SET status='read' WHERE id=?", [req.params.id]);
    res.redirect('/admin/messages');
  } catch (err) {
    console.error('❌ Mark read error:', err);
    res.redirect('/admin/messages');
  }
});

// ── Services Page ────────────────────────────
router.get('/services', requireAdmin, async (req, res) => {
  try {
    const services = await queryAll('SELECT * FROM services ORDER BY COALESCE(order_seq, 9999), id');
    res.send(servicesPage(req.session.admin, services));
  } catch (err) {
    console.error('❌ Services error:', err);
    res.status(500).send('<h1>Error loading services</h1>');
  }
});

router.post('/services', requireAdmin, async (req, res) => {
  try {
    const { name, slug, description, price, duration, category, emoji, order_seq } = req.body;
    if (!name) return res.status(400).send('Service name is required.');

    await execute(
      'INSERT INTO services (name, slug, description, price, duration, category, emoji, order_seq) VALUES (?,?,?,?,?,?,?,?)',
      [
        name.trim(),
        (slug || name).toLowerCase().trim().replace(/\s+/g, '-'),
        description || null,
        price ? Number(price) : null,
        duration || null,
        category || null,
        emoji || null,
        order_seq ? Number(order_seq) : null
      ]
    );
    res.redirect('/admin/services');
  } catch (err) {
    console.error('❌ Add service error:', err);
    res.status(400).send(`<h1>Unable to add service</h1><pre>${err.message}</pre><a href="/admin/services">Back</a>`);
  }
});

router.post('/services/:id', requireAdmin, async (req, res) => {
  try {
    const { name, slug, description, price, duration, category, emoji, order_seq } = req.body;
    if (!name) return res.status(400).send('Service name is required.');

    await execute(
      'UPDATE services SET name=?, slug=?, description=?, price=?, duration=?, category=?, emoji=?, order_seq=? WHERE id=?',
      [
        name.trim(),
        (slug || name).toLowerCase().trim().replace(/\s+/g, '-'),
        description || null,
        price ? Number(price) : null,
        duration || null,
        category || null,
        emoji || null,
        order_seq ? Number(order_seq) : null,
        req.params.id
      ]
    );
    res.redirect('/admin/services');
  } catch (err) {
    console.error('❌ Update service error:', err);
    res.status(400).send(`<h1>Unable to update service</h1><pre>${err.message}</pre><a href="/admin/services">Back</a>`);
  }
});

router.post('/services/:id/delete', requireAdmin, async (req, res) => {
  try {
    await execute('DELETE FROM services WHERE id=?', [req.params.id]);
    res.redirect('/admin/services');
  } catch (err) {
    console.error('❌ Delete service error:', err);
    res.status(400).send(`<h1>Unable to delete service</h1><pre>${err.message}</pre><a href="/admin/services">Back</a>`);
  }
});

router.post('/services/:id/toggle', requireAdmin, async (req, res) => {
  try {
    const row = await queryOne('SELECT COALESCE(is_active,1) as is_active FROM services WHERE id=?', [req.params.id]);
    if (!row) return res.redirect('/admin/services');
    const next = row.is_active ? 0 : 1;
    await execute('UPDATE services SET is_active=? WHERE id=?', [next, req.params.id]);
    res.redirect('/admin/services');
  } catch (err) {
    console.error('❌ Toggle service error:', err);
    res.redirect('/admin/services');
  }
});

// ── Branches Page ────────────────────────────
router.get('/branches', requireAdmin, async (req, res) => {
  try {
    const branches = await queryAll('SELECT * FROM branches ORDER BY id');
    res.send(branchesPage(req.session.admin, branches));
  } catch (err) {
    console.error('❌ Branches error:', err);
    res.status(500).send('<h1>Error loading branches</h1>');
  }
});

router.post('/branches', requireAdmin, async (req, res) => {
  try {
    const { name, city, address, phone, email, hours } = req.body;
    if (!name || !city) return res.status(400).send('Branch name and city are required.');

    await execute(
      'INSERT INTO branches (name, city, address, phone, email, hours) VALUES (?,?,?,?,?,?)',
      [name.trim(), city.trim(), address || null, phone || null, email || null, hours || null]
    );
    res.redirect('/admin/branches');
  } catch (err) {
    console.error('❌ Add branch error:', err);
    res.status(400).send(`<h1>Unable to add branch</h1><pre>${err.message}</pre><a href="/admin/branches">Back</a>`);
  }
});

router.post('/branches/:id', requireAdmin, async (req, res) => {
  try {
    const { name, city, address, phone, email, hours } = req.body;
    if (!name || !city) return res.status(400).send('Branch name and city are required.');

    await execute(
      'UPDATE branches SET name=?, city=?, address=?, phone=?, email=?, hours=? WHERE id=?',
      [name.trim(), city.trim(), address || null, phone || null, email || null, hours || null, req.params.id]
    );
    res.redirect('/admin/branches');
  } catch (err) {
    console.error('❌ Update branch error:', err);
    res.status(400).send(`<h1>Unable to update branch</h1><pre>${err.message}</pre><a href="/admin/branches">Back</a>`);
  }
});

router.post('/branches/:id/delete', requireAdmin, async (req, res) => {
  try {
    await execute('DELETE FROM branches WHERE id=?', [req.params.id]);
    res.redirect('/admin/branches');
  } catch (err) {
    console.error('❌ Delete branch error:', err);
    res.status(400).send(`<h1>Unable to delete branch</h1><pre>${err.message}</pre><a href="/admin/branches">Back</a>`);
  }
});

router.post('/branches/:id/toggle', requireAdmin, async (req, res) => {
  try {
    const row = await queryOne('SELECT COALESCE(is_active,1) as is_active FROM branches WHERE id=?', [req.params.id]);
    if (!row) return res.redirect('/admin/branches');
    const next = row.is_active ? 0 : 1;
    await execute('UPDATE branches SET is_active=? WHERE id=?', [next, req.params.id]);
    res.redirect('/admin/branches');
  } catch (err) {
    console.error('❌ Toggle branch error:', err);
    res.redirect('/admin/branches');
  }
});

// ─────────────────────────────────────────────
//  HTML TEMPLATES
// ─────────────────────────────────────────────
const BASE_CSS = `
  *,*::before,*::after{margin:0;padding:0;box-sizing:border-box}
  body{font-family:'Segoe UI',Arial,sans-serif;background:#0f0f0f;color:#e0e0e0;min-height:100vh}
  a{text-decoration:none;color:inherit}
  :root{--gold:#C9A84C;--gold2:#E8C96A;--dark:#111;--dark2:#1a1a1a;--border:rgba(201,168,76,0.2);--muted:#888}

  /* SIDEBAR */
  .sidebar{position:fixed;top:0;left:0;bottom:0;width:240px;background:#0a0a0a;border-right:1px solid var(--border);z-index:100;display:flex;flex-direction:column}
  .sidebar-logo{padding:28px 24px;border-bottom:1px solid var(--border)}
  .sidebar-logo h1{font-size:1.4rem;color:var(--gold);letter-spacing:3px;font-weight:300}
  .sidebar-logo span{font-size:.7rem;color:var(--muted);letter-spacing:2px;text-transform:uppercase}
  .sidebar-nav{flex:1;padding:16px 0;overflow-y:auto}
  .nav-section{font-size:.65rem;letter-spacing:.2em;text-transform:uppercase;color:var(--muted);padding:16px 24px 6px}
  .sidebar-nav a{display:flex;align-items:center;gap:10px;padding:11px 24px;font-size:.83rem;color:#aaa;transition:all .2s}
  .sidebar-nav a:hover{background:rgba(201,168,76,.06);color:var(--gold)}
  .sidebar-nav a.active{background:rgba(201,168,76,.1);color:var(--gold);border-right:2px solid var(--gold)}
  .sidebar-nav a .ico{width:16px;text-align:center}
  .sidebar-foot{padding:20px 24px;border-top:1px solid var(--border);font-size:.75rem;color:var(--muted)}

  /* MAIN */
  .main{margin-left:240px;min-height:100vh}
  .topbar{background:#0a0a0a;border-bottom:1px solid var(--border);padding:0 30px;display:flex;align-items:center;justify-content:space-between;height:60px}
  .topbar h2{font-size:1rem;font-weight:500;color:#ddd}
  .topbar-right{display:flex;align-items:center;gap:16px;font-size:.8rem;color:var(--muted)}
  .topbar-right span{color:var(--gold)}
  .content{padding:30px}

  /* STAT CARDS */
  .stats-row{display:grid;grid-template-columns:repeat(5,1fr);gap:16px;margin-bottom:28px}
  .stat-card{background:var(--dark2);border:1px solid var(--border);padding:22px 20px;position:relative;overflow:hidden}
  .stat-card::before{content:'';position:absolute;top:0;left:0;right:0;height:2px;background:var(--gold)}
  .stat-num{font-size:2.2rem;font-weight:300;color:var(--gold);line-height:1;margin-bottom:6px}
  .stat-lbl{font-size:.72rem;color:var(--muted);letter-spacing:.08em;text-transform:uppercase}
  .stat-card.alert::before{background:#e87070}
  .stat-card.alert .stat-num{color:#e87070}

  /* TABLES */
  .card{background:var(--dark2);border:1px solid var(--border);margin-bottom:24px}
  .card-head{padding:18px 22px;border-bottom:1px solid var(--border);display:flex;align-items:center;justify-content:space-between}
  .card-head h3{font-size:.9rem;font-weight:500;color:#ddd}
  .card-head a{font-size:.75rem;color:var(--gold)}
  table{width:100%;border-collapse:collapse}
  th{padding:10px 16px;font-size:.72rem;letter-spacing:.08em;text-transform:uppercase;color:var(--muted);background:rgba(0,0,0,.3);text-align:left}
  td{padding:11px 16px;font-size:.82rem;border-bottom:1px solid rgba(255,255,255,.04);vertical-align:middle}
  tr:hover td{background:rgba(255,255,255,.02)}
  tr:last-child td{border-bottom:none}

  /* BADGES */
  .badge{display:inline-block;padding:3px 10px;border-radius:20px;font-size:.68rem;font-weight:500;letter-spacing:.05em}
  .badge-pending{background:rgba(255,200,60,.12);color:#FFC83C}
  .badge-confirmed{background:rgba(80,200,120,.12);color:#50C878}
  .badge-completed{background:rgba(90,180,240,.15);color:#5AB4F0}
  .badge-cancelled{background:rgba(232,112,112,.12);color:#e87070}
  .badge-rejected{background:rgba(200,100,80,.12);color:#C86450}
  .badge-unread{background:rgba(100,150,255,.12);color:#6496FF}
  .badge-read{background:rgba(120,120,120,.12);color:#888}

  /* FORMS */
  .filter-bar{display:flex;gap:12px;padding:14px 22px;border-bottom:1px solid var(--border);flex-wrap:wrap}
  .filter-bar input,.filter-bar select{background:#0f0f0f;border:1px solid var(--border);color:#ccc;padding:8px 12px;font-size:.8rem;outline:none;min-width:140px}
  .filter-bar input:focus,.filter-bar select:focus{border-color:var(--gold)}
  .btn-sm{padding:7px 16px;font-size:.75rem;font-weight:500;cursor:pointer;border:none;letter-spacing:.05em}
  .btn-gold{background:var(--gold);color:#000}
  .btn-outline{background:transparent;border:1px solid var(--border);color:#aaa}
  .btn-danger{background:rgba(232,112,112,.1);border:1px solid rgba(232,112,112,.3);color:#e87070}
  .btn-success{background:rgba(80,200,120,.1);border:1px solid rgba(80,200,120,.3);color:#50C878}
  .action-form{display:inline}
  .action-form button{padding:4px 10px;font-size:.72rem;border:none;cursor:pointer;letter-spacing:.04em;border-radius:2px}

  /* LOGIN */
  .login-wrap{min-height:100vh;display:flex;align-items:center;justify-content:center;background:#090909}
  .login-box{background:#111;border:1px solid var(--border);border-top:3px solid var(--gold);padding:48px 44px;width:380px;text-align:center}
  .login-box h1{font-size:1.8rem;color:var(--gold);letter-spacing:4px;font-weight:300;margin-bottom:4px}
  .login-box p{font-size:.75rem;color:var(--muted);letter-spacing:2px;text-transform:uppercase;margin-bottom:32px}
  .login-box .fg{text-align:left;margin-bottom:16px}
  .login-box label{display:block;font-size:.7rem;letter-spacing:.12em;text-transform:uppercase;color:var(--muted);margin-bottom:6px}
  .login-box input{width:100%;background:#0a0a0a;border:1px solid var(--border);color:#ddd;padding:12px 14px;font-size:.9rem;outline:none;transition:border-color .3s}
  .login-box input:focus{border-color:var(--gold)}
  .login-box .error{background:rgba(232,112,112,.1);border:1px solid rgba(232,112,112,.3);color:#e87070;padding:10px;font-size:.8rem;margin-bottom:16px;text-align:left}
  .login-box .submit-btn{width:100%;background:var(--gold);color:#000;border:none;padding:14px;font-size:.85rem;font-weight:600;letter-spacing:.1em;text-transform:uppercase;cursor:pointer;margin-top:8px;transition:background .3s}
  .login-box .submit-btn:hover{background:var(--gold2)}
  
  .two-col{display:grid;grid-template-columns:1fr 1fr;gap:20px}
  .msg-body{font-size:.83rem;color:#bbb;line-height:1.7;padding:12px 16px;background:rgba(0,0,0,.2);margin-top:8px;border-left:2px solid var(--border)}
  .manage-grid{display:grid;grid-template-columns:360px 1fr;gap:20px;align-items:start}
  .form-stack{display:grid;gap:10px}
  .form-stack input,.form-stack textarea{background:#0f0f0f;border:1px solid var(--border);color:#ccc;padding:10px 12px;font-size:.8rem;outline:none}
  .form-stack textarea{min-height:84px;resize:vertical}
  .form-stack input:focus,.form-stack textarea:focus{border-color:var(--gold)}
  .inline-form{display:grid;grid-template-columns:repeat(4,1fr);gap:8px;padding:10px;border-top:1px solid rgba(255,255,255,.04)}
  .inline-form textarea{grid-column:span 4;min-height:70px;resize:vertical;background:#0f0f0f;border:1px solid var(--border);color:#ccc;padding:8px}
  .inline-form button{justify-self:start}
  .mono{font-family:ui-monospace,SFMono-Regular,Consolas,'Liberation Mono',Menlo,monospace;font-size:.75rem;color:var(--muted)}
  @media (max-width: 1080px){
    .manage-grid{grid-template-columns:1fr}
    .inline-form{grid-template-columns:1fr 1fr}
    .inline-form textarea{grid-column:span 2}
  }
`;

function sidebar(admin, active) {
  return `
  <aside class="sidebar">
    <div class="sidebar-logo">
      <h1>PRIME LOOK</h1>
      <span>Admin Panel</span>
    </div>
    <nav class="sidebar-nav">
      <div class="nav-section">Main</div>
      <a href="/admin" class="${active==='dashboard'?'active':''}"><span class="ico">◈</span> Dashboard</a>
      <a href="/admin/bookings" class="${active==='bookings'?'active':''}"><span class="ico">📋</span> Bookings</a>
      <a href="/admin/payments" class="${active==='payments'?'active':''}"><span class="ico">₹</span> Payments</a>
      <a href="/admin/messages" class="${active==='messages'?'active':''}"><span class="ico">✉</span> Messages</a>
      <div class="nav-section">Data</div>
      <a href="/admin/services" class="${active==='services'?'active':''}"><span class="ico">✂</span> Services</a>
      <a href="/admin/branches" class="${active==='branches'?'active':''}"><span class="ico">📍</span> Branches</a>
      <a href="/api/bookings/stats" target="_blank"><span class="ico">📊</span> Stats API</a>
      <div class="nav-section">Account</div>
      <a href="/admin/logout"><span class="ico">⬡</span> Logout</a>
    </nav>
    <div class="sidebar-foot">Logged in as <strong style="color:var(--gold)">${admin.name}</strong></div>
  </aside>`;
}

function topbar(title) {
  return `
  <div class="topbar">
    <h2>${title}</h2>
    <div class="topbar-right">
      <span>${new Date().toLocaleDateString('en-IN',{weekday:'short',day:'numeric',month:'short',year:'numeric'})}</span>
      <a href="/" target="_blank" style="color:var(--muted);font-size:.75rem">↗ View Website</a>
    </div>
  </div>`;
}

function statusBadge(s) {
  return `<span class="badge badge-${s}">${s.toUpperCase()}</span>`;
}

function money(n) {
  return `Rs ${Number(n || 0).toLocaleString('en-IN')}`;
}

// ── LOGIN PAGE ───────────────────────────────
function loginPage(error = '') {
  return `<!DOCTYPE html><html><head><meta charset="UTF-8"/><title>Admin Login — Prime Look</title>
  <style>${BASE_CSS}</style></head><body>
  <div class="login-wrap">
    <div class="login-box">
      <h1>PRIME LOOK</h1>
      <p>Admin Dashboard</p>
      ${error ? `<div class="error">⚠ ${error}</div>` : ''}
      <form method="POST" action="/admin/login">
        <div class="fg"><label>Username</label><input name="username" type="text" placeholder="admin" required autofocus/></div>
        <div class="fg"><label>Password</label><input name="password" type="password" placeholder="••••••••" required/></div>
        <button class="submit-btn" type="submit">Sign In →</button>
      </form>
    </div>
  </div>
  </body></html>`;
}

// ── DASHBOARD PAGE ───────────────────────────
function dashboardPage(admin, stats, recent, byBranch) {
  const rows = recent.map(b => `
    <tr>
      <td style="font-size:.72rem;color:var(--muted)">${b.id}</td>
      <td><strong style="color:#ddd">${b.name}</strong></td>
      <td>${b.phone}</td>
      <td>${b.service}</td>
      <td>${b.branch}</td>
      <td>${b.date || '—'}</td>
      <td>${statusBadge(b.status)}</td>
      <td style="font-size:.75rem;color:var(--muted)">${b.created_at?.slice(0,16)}</td>
    </tr>`).join('');

  const branchRows = byBranch.map(b => `
    <tr><td>${b.branch}</td><td><strong style="color:var(--gold)">${b.count}</strong></td></tr>`).join('');

  return `<!DOCTYPE html><html><head><meta charset="UTF-8"/><title>Dashboard — Prime Look Admin</title>
  <style>${BASE_CSS}</style></head><body>
  ${sidebar(admin,'dashboard')}
  <div class="main">
    ${topbar('Dashboard')}
    <div class="content">
      <div class="stats-row">
        <div class="stat-card"><div class="stat-num">${stats.total}</div><div class="stat-lbl">Total Bookings</div></div>
        <div class="stat-card alert"><div class="stat-num">${stats.pending}</div><div class="stat-lbl">Pending</div></div>
        <div class="stat-card"><div class="stat-num">${stats.confirmed}</div><div class="stat-lbl">Confirmed</div></div>
        <div class="stat-card"><div class="stat-num">${stats.today}</div><div class="stat-lbl">Today</div></div>
        <div class="stat-card alert"><div class="stat-num">${stats.messages}</div><div class="stat-lbl">Unread Msgs</div></div>
      </div>
      <div class="two-col">
        <div class="card">
          <div class="card-head"><h3>Recent Bookings</h3><a href="/admin/bookings">View All →</a></div>
          <table><thead><tr><th>ID</th><th>Name</th><th>Phone</th><th>Service</th><th>Branch</th><th>Date</th><th>Status</th><th>Created</th></tr></thead>
          <tbody>${rows || '<tr><td colspan="8" style="text-align:center;color:var(--muted);padding:30px">No bookings yet</td></tr>'}</tbody></table>
        </div>
        <div class="card" style="height:fit-content">
          <div class="card-head"><h3>Bookings by Branch</h3></div>
          <table><thead><tr><th>Branch</th><th>Count</th></tr></thead>
          <tbody>${branchRows || '<tr><td colspan="2" style="text-align:center;color:var(--muted);padding:20px">No data</td></tr>'}</tbody></table>
        </div>
      </div>
      <div class="card" style="padding:22px;font-size:.8rem;color:var(--muted)">
        <strong style="color:var(--gold)">API Endpoints</strong> &nbsp;|&nbsp;
        <a href="/api/health" target="_blank" style="color:#6496FF">Health</a> &nbsp;|&nbsp;
        <a href="/api/services" target="_blank" style="color:#6496FF">Services</a> &nbsp;|&nbsp;
        <a href="/api/branches" target="_blank" style="color:#6496FF">Branches</a> &nbsp;|&nbsp;
        <a href="/api/bookings/stats" target="_blank" style="color:#6496FF">Stats</a>
      </div>

      <div class="manage-grid">
        <div class="card">
          <div class="card-head"><h3>Quick Add Service</h3><a href="/admin/services">Manage All →</a></div>
          <div style="padding:16px 18px">
            <form class="form-stack" method="POST" action="/admin/services">
              <input name="name" placeholder="Service name" required />
              <input name="slug" placeholder="service-slug (optional)" />
              <input name="price" placeholder="Price" type="number" min="0" />
              <input name="duration" placeholder="Duration" />
              <input name="category" placeholder="Category" />
              <input name="emoji" placeholder="Emoji" />
              <input name="order_seq" placeholder="Display order" type="number" />
              <textarea name="description" placeholder="Description"></textarea>
              <button type="submit" class="btn-sm btn-gold">Add Service</button>
            </form>
          </div>
        </div>
        <div class="card">
          <div class="card-head"><h3>Quick Add Branch</h3><a href="/admin/branches">Manage All →</a></div>
          <div style="padding:16px 18px">
            <form class="form-stack" method="POST" action="/admin/branches">
              <input name="name" placeholder="Branch name" required />
              <input name="city" placeholder="City" required />
              <input name="phone" placeholder="Phone" />
              <input name="email" placeholder="Email" />
              <input name="hours" placeholder="Opening hours" />
              <textarea name="address" placeholder="Address"></textarea>
              <button type="submit" class="btn-sm btn-gold">Add Branch</button>
            </form>
          </div>
        </div>
      </div>
    </div>
  </div></body></html>`;
}

// ── BOOKINGS PAGE ────────────────────────────
function bookingsPage(admin, bookings, branches, filters) {
  const rows = bookings.map(b => `
    <tr>
      <td style="font-size:.72rem;color:var(--muted)">${b.id}</td>
      <td><strong style="color:#ddd">${b.name}</strong><br/><span style="font-size:.72rem;color:var(--muted)">${b.phone}</span></td>
      <td>${b.email || '<span style="color:var(--muted)">—</span>'}</td>
      <td>${b.service}</td>
      <td>${b.branch}</td>
      <td>${b.date || '—'}<br/><span style="font-size:.72rem;color:var(--muted)">${b.time || ''}</span></td>
      <td>${statusBadge(b.status)}</td>
      <td>${money(b.payment_amount)}</td>
      <td>${(b.payment_method || '—').toUpperCase()}</td>
      <td>${(b.payment_status || 'pending').toUpperCase()}</td>
      <td style="font-size:.72rem;color:var(--muted)">${b.created_at?.slice(0,16)}</td>
      <td>
        <form class="action-form" method="POST" action="/admin/bookings/${b.id}/status">
          <select name="status" onchange="this.form.submit()" style="background:#0a0a0a;border:1px solid var(--border);color:#aaa;padding:4px 8px;font-size:.72rem;outline:none">
            ${['pending','confirmed','completed','cancelled','rejected'].map(s => `<option value="${s}"${b.status===s?' selected':''}>${s}</option>`).join('')}
          </select>
        </form>
        ${['confirmed','completed'].includes(b.status) && b.payment_status !== 'paid' ? `
        <form class="action-form" method="POST" action="/admin/bookings/${b.id}/payment" style="margin-left:6px">
          <select name="payment_method" style="background:#0a0a0a;border:1px solid var(--border);color:#aaa;padding:4px 6px;font-size:.72rem;outline:none">
            <option value=""${!b.payment_method ? ' selected' : ''}>-method-</option>
            <option value="upi"${b.payment_method==='upi' ? ' selected' : ''}>UPI</option>
            <option value="card"${b.payment_method==='card' ? ' selected' : ''}>Card</option>
          </select>
          <button type="submit" class="btn-sm btn-outline" style="padding:4px 8px;font-size:.7rem">Save</button>
        </form>` : `<span style="color:var(--muted);font-size:.72rem;margin-left:6px">${b.payment_status === 'paid' ? 'Payment locked' : 'Confirm booking first'}</span>`}
      </td>
    </tr>`).join('');

  const branchOpts = branches.map(b => `<option value="${b}"${filters.branch===b?'selected':''}>${b}</option>`).join('');
  const statusOpts = ['','pending','confirmed','completed','cancelled','rejected'].map(s => `<option value="${s}"${filters.status===s?'selected':''}>${s||'All Status'}</option>`).join('');

  return `<!DOCTYPE html><html><head><meta charset="UTF-8"/><title>Bookings — Prime Look Admin</title>
  <style>${BASE_CSS}</style></head><body>
  ${sidebar(admin,'bookings')}
  <div class="main">
    ${topbar(`Bookings (${bookings.length})`)}
    <div class="content">
      <div class="card">
        <form class="filter-bar" method="GET">
          <input name="search" placeholder="Search name / phone / ID" value="${filters.search}"/>
          <select name="status">${statusOpts}</select>
          <select name="branch"><option value="">All Branches</option>${branchOpts}</select>
          <button type="submit" class="btn-sm btn-gold">Filter</button>
          <a href="/admin/bookings" class="btn-sm btn-outline" style="padding:7px 16px;font-size:.75rem">Clear</a>
        </form>
        <table>
          <thead><tr><th>ID</th><th>Client</th><th>Email</th><th>Service</th><th>Branch</th><th>Date / Time</th><th>Status</th><th>Paid Amt</th><th>Method</th><th>Pay Status</th><th>Created</th><th>Action</th></tr></thead>
          <tbody>${rows || '<tr><td colspan="12" style="text-align:center;color:var(--muted);padding:40px">No bookings found</td></tr>'}</tbody>
        </table>
      </div>
    </div>
  </div></body></html>`;
}

// ── PAYMENTS PAGE ────────────────────────────
function paymentsPage(admin, bookings) {
  const rows = bookings.map(b => `
    <tr>
      <td style="font-size:.72rem;color:var(--muted)">${b.id}</td>
      <td><strong style="color:#ddd">${b.name}</strong><br/><span style="font-size:.72rem;color:var(--muted)">${b.phone}</span></td>
      <td>${b.service}</td>
      <td>${b.branch}</td>
      <td>${b.date || '—'} ${b.time || ''}</td>
      <td>${statusBadge(b.status)}</td>
      <td>${money(b.total_amount)}</td>
      <td>${money(b.payment_amount)}</td>
      <td>${(b.payment_method || '—').toUpperCase()}</td>
      <td>${(b.payment_status || 'pending').toUpperCase()}</td>
      <td>
        ${b.payment_status !== 'paid' ? `
        <form class="action-form" method="POST" action="/admin/bookings/${b.id}/payment">
          <select name="payment_method" style="background:#0a0a0a;border:1px solid var(--border);color:#aaa;padding:4px 6px;font-size:.72rem;outline:none">
            <option value=""${!b.payment_method ? ' selected' : ''}>-method-</option>
            <option value="upi"${b.payment_method==='upi' ? ' selected' : ''}>UPI</option>
            <option value="card"${b.payment_method==='card' ? ' selected' : ''}>Card</option>
          </select>
          <button type="submit" class="btn-sm btn-outline" style="padding:4px 8px;font-size:.7rem">Set Method</button>
        </form>` : `<span style="color:#7fd19e;font-size:.75rem">PAID (Locked)</span>`}
        ${b.status === 'completed' && b.payment_method && b.payment_status !== 'paid' ? `
        <form class="action-form" method="POST" action="/admin/bookings/${b.id}/receive" style="margin-left:6px">
          <button type="submit" class="btn-sm btn-success" style="padding:4px 8px;font-size:.7rem">Mark Received</button>
        </form>` : ''}
      </td>
    </tr>
  `).join('');

  return `<!DOCTYPE html><html><head><meta charset="UTF-8"/><title>Payments — Prime Look Admin</title>
  <style>${BASE_CSS}</style></head><body>
  ${sidebar(admin,'payments')}
  <div class="main">
    ${topbar(`Payments (${bookings.length} bookings)`)}
    <div class="content">
      <div class="card">
        <table>
          <thead><tr><th>ID</th><th>Client</th><th>Service</th><th>Branch</th><th>Date/Time</th><th>Work Status</th><th>Total Amt</th><th>Paid Amt</th><th>Method</th><th>Pay Status</th><th>Update</th></tr></thead>
          <tbody>${rows || '<tr><td colspan="11" style="text-align:center;color:var(--muted);padding:40px">No confirmed/completed bookings found</td></tr>'}</tbody>
        </table>
      </div>
    </div>
  </div></body></html>`;
}

// ── MESSAGES PAGE ────────────────────────────
function messagesPage(admin, contacts) {
  const rows = contacts.map(c => `
    <tr>
      <td style="font-size:.72rem;color:var(--muted)">${c.id}</td>
      <td><strong style="color:#ddd">${c.name}</strong></td>
      <td>${c.phone || '—'}</td>
      <td>${c.email || '—'}</td>
      <td>${c.subject || '—'}</td>
      <td>${statusBadge(c.status)}</td>
      <td style="font-size:.72rem;color:var(--muted)">${c.created_at?.slice(0,16)}</td>
      <td>
        ${c.status === 'unread' ? `
          <form class="action-form" method="POST" action="/admin/messages/${c.id}/read">
            <button type="submit" class="btn-sm btn-success">Mark Read</button>
          </form>` : '<span style="color:var(--muted);font-size:.75rem">Read</span>'}
      </td>
    </tr>
    <tr><td colspan="8" style="padding:0"><div class="msg-body">${c.message}</div></td></tr>
  `).join('');

  return `<!DOCTYPE html><html><head><meta charset="UTF-8"/><title>Messages — Prime Look Admin</title>
  <style>${BASE_CSS}</style></head><body>
  ${sidebar(admin,'messages')}
  <div class="main">
    ${topbar(`Messages (${contacts.length})`)}
    <div class="content">
      <div class="card">
        <table>
          <thead><tr><th>ID</th><th>Name</th><th>Phone</th><th>Email</th><th>Subject</th><th>Status</th><th>Date</th><th>Action</th></tr></thead>
          <tbody>${rows || '<tr><td colspan="8" style="text-align:center;color:var(--muted);padding:40px">No messages</td></tr>'}</tbody>
        </table>
      </div>
    </div>
  </div></body></html>`;
}

// ── SERVICES PAGE ────────────────────────────
function servicesPage(admin, services) {
  const rows = services.map(s => `
    <tr>
      <td class="mono">${s.id}</td>
      <td>
        <form class="inline-form" method="POST" action="/admin/services/${s.id}">
          <input name="name" value="${s.name || ''}" placeholder="Name" required />
          <input name="slug" value="${s.slug || ''}" placeholder="Slug" required />
          <input name="price" value="${s.price ?? ''}" placeholder="Price" type="number" min="0" />
          <input name="duration" value="${s.duration || ''}" placeholder="Duration" />
          <input name="category" value="${s.category || ''}" placeholder="Category" />
          <input name="emoji" value="${s.emoji || ''}" placeholder="Emoji" />
          <input name="order_seq" value="${s.order_seq ?? ''}" placeholder="Order" type="number" />
          <button type="submit" class="btn-sm btn-gold">Save</button>
          <button type="submit" formaction="/admin/services/${s.id}/toggle" formmethod="POST" class="btn-sm btn-outline">${Number(s.is_active ?? 1) ? 'Disable' : 'Enable'}</button>
          <button type="submit" formaction="/admin/services/${s.id}/delete" formmethod="POST" class="btn-sm btn-danger" onclick="return confirm('Delete this service?')">Remove</button>
          <textarea name="description" placeholder="Description">${s.description || ''}</textarea>
        </form>
        <div style="padding:0 10px 8px;font-size:.73rem;color:var(--muted)">
          ${Number(s.is_active ?? 1) ? 'Active (shown on website)' : 'Disabled (hidden from website)'}
        </div>
      </td>
    </tr>
  `).join('');

  return `<!DOCTYPE html><html><head><meta charset="UTF-8"/><title>Services — Prime Look Admin</title>
  <style>${BASE_CSS}</style></head><body>
  ${sidebar(admin,'services')}
  <div class="main">
    ${topbar(`Services (${services.length})`)}
    <div class="content">
      <div class="manage-grid">
        <div class="card">
          <div class="card-head"><h3>Add Service</h3></div>
          <div style="padding:16px 18px">
            <form class="form-stack" method="POST" action="/admin/services">
              <input name="name" placeholder="Service name" required />
              <input name="slug" placeholder="service-slug (optional)" />
              <input name="price" placeholder="Price" type="number" min="0" />
              <input name="duration" placeholder="Duration (e.g., 2-3 hrs)" />
              <input name="category" placeholder="Category" />
              <input name="emoji" placeholder="Emoji" />
              <input name="order_seq" placeholder="Display order" type="number" />
              <textarea name="description" placeholder="Service description"></textarea>
              <button type="submit" class="btn-sm btn-gold">Add Service</button>
            </form>
          </div>
        </div>
        <div class="card">
          <div class="card-head"><h3>Edit Existing Services</h3></div>
          <table>
            <thead><tr><th>ID</th><th>Service Details</th></tr></thead>
            <tbody>${rows || '<tr><td colspan="2" style="text-align:center;color:var(--muted);padding:30px">No services found</td></tr>'}</tbody>
          </table>
        </div>
      </div>
    </div>
  </div></body></html>`;
}

// ── BRANCHES PAGE ────────────────────────────
function branchesPage(admin, branches) {
  const rows = branches.map(b => `
    <tr>
      <td class="mono">${b.id}</td>
      <td>
        <form class="inline-form" method="POST" action="/admin/branches/${b.id}">
          <input name="name" value="${b.name || ''}" placeholder="Branch name" required />
          <input name="city" value="${b.city || ''}" placeholder="City" required />
          <input name="phone" value="${b.phone || ''}" placeholder="Phone" />
          <input name="email" value="${b.email || ''}" placeholder="Email" />
          <input name="hours" value="${b.hours || ''}" placeholder="Hours" />
          <button type="submit" class="btn-sm btn-gold">Save</button>
          <button type="submit" formaction="/admin/branches/${b.id}/toggle" formmethod="POST" class="btn-sm btn-outline">${Number(b.is_active ?? 1) ? 'Disable' : 'Enable'}</button>
          <button type="submit" formaction="/admin/branches/${b.id}/delete" formmethod="POST" class="btn-sm btn-danger" onclick="return confirm('Delete this branch?')">Remove</button>
          <textarea name="address" placeholder="Address">${b.address || ''}</textarea>
        </form>
        <div style="padding:0 10px 8px;font-size:.73rem;color:var(--muted)">
          ${Number(b.is_active ?? 1) ? 'Active (shown on website)' : 'Disabled (hidden from website)'}
        </div>
      </td>
    </tr>
  `).join('');

  return `<!DOCTYPE html><html><head><meta charset="UTF-8"/><title>Branches — Prime Look Admin</title>
  <style>${BASE_CSS}</style></head><body>
  ${sidebar(admin,'branches')}
  <div class="main">
    ${topbar(`Branches (${branches.length})`)}
    <div class="content">
      <div class="manage-grid">
        <div class="card">
          <div class="card-head"><h3>Add Branch</h3></div>
          <div style="padding:16px 18px">
            <form class="form-stack" method="POST" action="/admin/branches">
              <input name="name" placeholder="Branch name" required />
              <input name="city" placeholder="City" required />
              <input name="phone" placeholder="Phone" />
              <input name="email" placeholder="Email" />
              <input name="hours" placeholder="Opening hours" />
              <textarea name="address" placeholder="Address"></textarea>
              <button type="submit" class="btn-sm btn-gold">Add Branch</button>
            </form>
          </div>
        </div>
        <div class="card">
          <div class="card-head"><h3>Edit Existing Branches</h3></div>
          <table>
            <thead><tr><th>ID</th><th>Branch Details</th></tr></thead>
            <tbody>${rows || '<tr><td colspan="2" style="text-align:center;color:var(--muted);padding:30px">No branches found</td></tr>'}</tbody>
          </table>
        </div>
      </div>
    </div>
  </div></body></html>`;
}

module.exports = router;
