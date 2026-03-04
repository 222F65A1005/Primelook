/**
 * ============================================================
 *  PRIME LOOK STUDIO — Full Backend Server
 *  Node.js + Express + SQLite + Nodemailer
 * ============================================================
 *  npm install
 *  npm start          → http://localhost:3000
 *  npm run dev        → nodemon (auto-reload)
 *  Admin Panel        → http://localhost:3000/admin
 * ============================================================
 */

require('dotenv').config();
const express      = require('express');
const cors         = require('cors');
const path         = require('path');
const helmet       = require('helmet');
const morgan       = require('morgan');
const rateLimit    = require('express-rate-limit');
const session      = require('express-session');

const db           = require('./db');
const bookingRoutes = require('./routes/bookings');
const contactRoutes = require('./routes/contacts');
const serviceRoutes = require('./routes/services');
const branchRoutes  = require('./routes/branches');
const galleryRoutes = require('./routes/gallery');
const adminRoutes   = require('./routes/admin');
const authRoutes    = require('./routes/auth');
const userRoutes    = require('./routes/user');

const app  = express();
const PORT = process.env.PORT || 3000;
const isProd = process.env.NODE_ENV === 'production';
const allowedOrigins = (process.env.CORS_ORIGIN || 'http://localhost:3000')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);
const allowAllOrigins = allowedOrigins.includes('*');

app.disable('x-powered-by');
if (isProd) app.set('trust proxy', 1);

// ─────────────────────────────────────────────
//  SECURITY & MIDDLEWARE
// ─────────────────────────────────────────────
app.use(helmet({
  contentSecurityPolicy: {
    useDefaults: true,
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'", "'unsafe-inline'", "https://cdnjs.cloudflare.com"],
      styleSrc: ["'self'", "'unsafe-inline'", "https://fonts.googleapis.com", "https://cdnjs.cloudflare.com"],
      fontSrc: ["'self'", "https://fonts.gstatic.com", "https://cdnjs.cloudflare.com"],
      imgSrc: ["'self'", "data:", "https://images.unsplash.com", "https://plus.unsplash.com"],
      connectSrc: ["'self'"],
      objectSrc: ["'none'"],
      baseUri: ["'self'"],
      frameAncestors: ["'none'"],
      formAction: ["'self'"]
    }
  }
}));
app.use(cors({
  origin(origin, cb) {
    if (!origin) return cb(null, true); // server-to-server / curl / same-origin
    if (allowAllOrigins) return cb(null, true);
    return cb(null, allowedOrigins.includes(origin));
  },
  credentials: true,
  methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS']
}));
app.use(express.json({ limit: '100kb' }));
app.use(express.urlencoded({ extended: true, limit: '100kb' }));
app.use(morgan('dev'));

// Session (for admin auth)
app.use(session({
  name: 'primelook.sid',
  secret: process.env.SESSION_SECRET || 'primelook-secret-2025',
  resave: false,
  saveUninitialized: false,
  cookie: {
    secure: process.env.SESSION_COOKIE_SECURE === 'true' ? true : 'auto',
    httpOnly: true,
    sameSite: 'lax',
    maxAge: 8 * 60 * 60 * 1000 // 8 hours
  }
}));

// Rate limiting
const apiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 min
  max: 100,
  message: { success: false, message: 'Too many requests. Please try again later.' }
});
const bookingLimiter = rateLimit({
  windowMs: 60 * 60 * 1000, // 1 hour
  max: 10,
  message: { success: false, message: 'Booking limit reached. Please call us directly.' }
});
const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 min
  max: 8,
  standardHeaders: true,
  legacyHeaders: false,
  skipSuccessfulRequests: true,
  message: { success: false, message: 'Too many login attempts. Please try again later.' }
});

app.use('/api/', apiLimiter);
app.use('/api/bookings', bookingLimiter);
app.use('/auth/login', loginLimiter);
app.use('/admin/login', loginLimiter);
app.use('/user/login', loginLimiter);

app.use(express.static(path.join(__dirname, 'public')));
app.use('/uploads', express.static(path.join(__dirname, 'uploads')));

// ─────────────────────────────────────────────
//  API ROUTES
// ─────────────────────────────────────────────
app.use('/api/bookings', bookingRoutes);
app.use('/api/contact',  contactRoutes);
app.use('/api/services', serviceRoutes);
app.use('/api/branches', branchRoutes);
app.use('/api/gallery',  galleryRoutes);
app.use('/admin',        adminRoutes);
app.use('/auth',         authRoutes);
app.use('/user',         userRoutes);

// Health check
app.get('/api/health', (req, res) => {
  res.json({
    status: 'ok',
    studio: 'Prime Look Studio',
    version: '1.0.0',
    timestamp: new Date().toISOString(),
    uptime: Math.floor(process.uptime()) + 's'
  });
});

// ─────────────────────────────────────────────
//  SERVE FRONTEND (catch-all)
// ─────────────────────────────────────────────
app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

// ─────────────────────────────────────────────
//  GLOBAL ERROR HANDLER
// ─────────────────────────────────────────────
app.use((err, req, res, next) => {
  console.error('❌ Server Error:', err);
  res.status(err.status || 500).json({
    success: false,
    message: err.message || 'Internal server error'
  });
});

// ─────────────────────────────────────────────
//  START SERVER
// ─────────────────────────────────────────────
db.initDatabase().then(() => {
  app.listen(PORT, () => {
    console.log('\n✦ ════════════════════════════════════════════ ✦');
    console.log('  PRIME LOOK STUDIO — Server Started');
    console.log(`  Website:  http://localhost:${PORT}`);
    console.log(`  Admin:    http://localhost:${PORT}/admin`);
    console.log(`  API:      http://localhost:${PORT}/api/health`);
    console.log('✦ ════════════════════════════════════════════ ✦\n');
  });
}).catch(err => {
  console.error('Failed to initialize database:', err);
  process.exit(1);
});

module.exports = app;
