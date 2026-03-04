/**
 * db.js — SQLite Database Layer
 * Uses sqlite3 with callback-based async DB operations
 */

const sqlite3 = require('sqlite3').verbose();
const path    = require('path');
const fs      = require('fs');

const DB_PATH = process.env.DB_PATH || path.join(__dirname, 'data', 'primelook.db');

// Ensure data directory exists
fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });

let db = null;

// Initialize database connection
function getDB() {
  return new Promise((resolve, reject) => {
    if (db) return resolve(db);
    
    db = new sqlite3.Database(DB_PATH, (err) => {
      if (err) {
        db = null;
        return reject(err);
      }
      
      // Enable WAL mode and foreign keys
      db.run('PRAGMA journal_mode = WAL', (err) => {
        if (err) return reject(err);
        db.run('PRAGMA foreign_keys = ON', (err) => {
          if (err) return reject(err);
          resolve(db);
        });
      });
    });
  });
}

// Create schema
async function initDatabase() {
  const database = await getDB();
  
  const createTables = () => new Promise((resolve, reject) => {
    database.serialize(() => {
      // Create all tables
      database.run(`
        CREATE TABLE IF NOT EXISTS bookings (
          id          INTEGER PRIMARY KEY AUTOINCREMENT,
          name        TEXT NOT NULL,
          phone       TEXT NOT NULL,
          email       TEXT,
          service     TEXT NOT NULL,
          branch      TEXT NOT NULL,
          date        TEXT,
          time        TEXT,
          message     TEXT,
          status      TEXT DEFAULT 'pending',
          payment_method TEXT,
          payment_status TEXT DEFAULT 'pending',
          payment_amount REAL DEFAULT 0,
          source      TEXT DEFAULT 'website',
          notes       TEXT,
          created_at  TEXT DEFAULT (datetime('now','localtime')),
          updated_at  TEXT DEFAULT (datetime('now','localtime'))
        )
      `);

      database.run(`
        CREATE TABLE IF NOT EXISTS contacts (
          id          TEXT PRIMARY KEY,
          name        TEXT NOT NULL,
          email       TEXT,
          phone       TEXT,
          subject     TEXT,
          message     TEXT NOT NULL,
          status      TEXT DEFAULT 'unread',
          created_at  TEXT DEFAULT (datetime('now','localtime'))
        )
      `);

      database.run(`
        CREATE TABLE IF NOT EXISTS services (
          id          INTEGER PRIMARY KEY AUTOINCREMENT,
          name        TEXT NOT NULL,
          slug        TEXT UNIQUE NOT NULL,
          description TEXT,
          price       INTEGER,
          duration    TEXT,
          category    TEXT,
          emoji       TEXT,
          order_seq   INTEGER,
          is_active   INTEGER DEFAULT 1
        )
      `);

      database.run(`
        CREATE TABLE IF NOT EXISTS branches (
          id          INTEGER PRIMARY KEY AUTOINCREMENT,
          name        TEXT NOT NULL,
          city        TEXT NOT NULL,
          address     TEXT,
          phone       TEXT,
          email       TEXT,
          hours       TEXT,
          is_active   INTEGER DEFAULT 1
        )
      `);

      database.run(`
        CREATE TABLE IF NOT EXISTS admin_users (
          id          INTEGER PRIMARY KEY AUTOINCREMENT,
          username    TEXT UNIQUE NOT NULL,
          password    TEXT NOT NULL,
          name        TEXT,
          role        TEXT DEFAULT 'admin',
          created_at  TEXT DEFAULT (datetime('now','localtime'))
        )
      `);

      database.run(`
        CREATE TABLE IF NOT EXISTS testimonials (
          id           INTEGER PRIMARY KEY AUTOINCREMENT,
          client_name  TEXT NOT NULL,
          city         TEXT,
          rating       INTEGER,
          review       TEXT,
          service      TEXT,
          created_at   TEXT DEFAULT (datetime('now','localtime'))
        )
      `, (err) => {
        if (err) return reject(err);
        resolve();
      });
    });
  });

  try {
    await createTables();
    await ensureBookingIdAutoIncrement(database);
    await ensureBookingColumns(database);
    await ensureServiceBranchColumns(database);
    await seedServices(database);
    await seedBranches(database);
    await seedAdmin(database);
    await seedTestimonials(database);
    console.log('✅ Database initialized');
  } catch (err) {
    console.error('Failed to initialize database:', err);
    throw err;
  }
}

function tableColumns(db, tableName) {
  return new Promise((resolve, reject) => {
    db.all(`PRAGMA table_info(${tableName})`, (err, rows) => {
      if (err) return reject(err);
      resolve((rows || []).map(r => r.name));
    });
  });
}

function runSql(db, sql) {
  return new Promise((resolve, reject) => {
    db.run(sql, (err) => {
      if (err) return reject(err);
      resolve();
    });
  });
}

async function ensureBookingColumns(db) {
  const cols = await tableColumns(db, 'bookings');
  if (!cols.includes('payment_method')) {
    await runSql(db, `ALTER TABLE bookings ADD COLUMN payment_method TEXT`);
    console.log('✅ Added bookings.payment_method column');
  }
  if (!cols.includes('payment_status')) {
    await runSql(db, `ALTER TABLE bookings ADD COLUMN payment_status TEXT DEFAULT 'pending'`);
    console.log('✅ Added bookings.payment_status column');
  }
  if (!cols.includes('payment_amount')) {
    await runSql(db, `ALTER TABLE bookings ADD COLUMN payment_amount REAL DEFAULT 0`);
    console.log('✅ Added bookings.payment_amount column');
  }
}

async function ensureBookingIdAutoIncrement(db) {
  const cols = await tableColumns(db, 'bookings');
  if (!cols.includes('id')) return;

  const idInfo = await new Promise((resolve, reject) => {
    db.all(`PRAGMA table_info(bookings)`, (err, rows) => {
      if (err) return reject(err);
      resolve((rows || []).find((r) => r.name === 'id') || null);
    });
  });

  // Already INTEGER PK autoincrement style
  if (idInfo && String(idInfo.type || '').toUpperCase() === 'INTEGER') return;

  await runSql(db, `ALTER TABLE bookings RENAME TO bookings_legacy`);
  await runSql(db, `
    CREATE TABLE bookings (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      name        TEXT NOT NULL,
      phone       TEXT NOT NULL,
      email       TEXT,
      service     TEXT NOT NULL,
      branch      TEXT NOT NULL,
      date        TEXT,
      time        TEXT,
      message     TEXT,
      status      TEXT DEFAULT 'pending',
      payment_method TEXT,
      payment_status TEXT DEFAULT 'pending',
      payment_amount REAL DEFAULT 0,
      source      TEXT DEFAULT 'website',
      notes       TEXT,
      created_at  TEXT DEFAULT (datetime('now','localtime')),
      updated_at  TEXT DEFAULT (datetime('now','localtime'))
    )
  `);
  await runSql(db, `
    INSERT INTO bookings (
      name, phone, email, service, branch, date, time, message, status,
      payment_method, payment_status, payment_amount, source, notes, created_at, updated_at
    )
    SELECT
      name, phone, email, service, branch, date, time, message, status,
      payment_method, payment_status, payment_amount, source, notes, created_at, updated_at
    FROM bookings_legacy
    ORDER BY datetime(created_at), rowid
  `);
  await runSql(db, `DROP TABLE bookings_legacy`);
  console.log('✅ Migrated bookings.id to INTEGER AUTOINCREMENT');
}

async function ensureServiceBranchColumns(db) {
  const serviceCols = await tableColumns(db, 'services');
  if (!serviceCols.includes('is_active')) {
    await runSql(db, `ALTER TABLE services ADD COLUMN is_active INTEGER DEFAULT 1`);
    console.log('✅ Added services.is_active column');
  }

  const branchCols = await tableColumns(db, 'branches');
  if (!branchCols.includes('is_active')) {
    await runSql(db, `ALTER TABLE branches ADD COLUMN is_active INTEGER DEFAULT 1`);
    console.log('✅ Added branches.is_active column');
  }
}

// Seed services
function seedServices(db) {
  return new Promise((resolve, reject) => {
    db.get('SELECT COUNT(*) as c FROM services', (err, row) => {
      if (err) return reject(err);
      if (row && row.c > 0) return resolve();

      const services = [
        ['Hair Bonding', 'hair-bonding', 'Natural-looking hair attachment for instant volume and length.', 3500, '2–3 hrs', 'bonding', '✨', 1],
        ['Hair PCD', 'hair-pcd', 'Premium hair extension technique with certified professionals.', 4500, '3–4 hrs', 'extensions', '👑', 2],
        ['Hair Perm & Rebond', 'hair-perm-rebond', 'Permanent wave or straightening treatment by expert stylists.', 2000, '2–3 hrs', 'treatment', '💫', 3],
        ['Keratin Treatment', 'keratin-treatment', 'Restore, smooth and strengthen hair with clinical-grade keratin.', 4000, '3–4 hrs', 'treatment', '✨', 4],
        ['Colour & Highlights', 'colour-highlights', 'Balayage, ombre, global colour and foils by master colourists.', 2500, '2–4 hrs', 'colour', '🎨', 5],
        ['Bridal Styling', 'bridal-styling', 'Complete bridal packages with trial and day-of styling.', 8000, 'Half day', 'bridal', '👰', 6],
        ['Hair Tape Extensions', 'hair-tape-extensions', 'Seamless tape-in extensions for length and volume.', 5000, '2–3 hrs', 'extensions', '💆', 7],
        ['Scalp Therapy', 'scalp-therapy', 'Clinical scalp treatments for dandruff, hairfall and dryness.', 1500, '1.5 hrs', 'treatment', '🌿', 8],
      ];

      let inserted = 0;
      services.forEach(service => {
        db.run(
          'INSERT INTO services (name, slug, description, price, duration, category, emoji, order_seq) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
          service,
          (err) => {
            if (err && err.code !== 'SQLITE_CONSTRAINT') return reject(err);
            inserted++;
            if (inserted === services.length) {
              console.log('✅ Services seeded');
              resolve();
            }
          }
        );
      });
    });
  });
}

// Seed branches
function seedBranches(db) {
  return new Promise((resolve, reject) => {
    db.get('SELECT COUNT(*) as c FROM branches', (err, row) => {
      if (err) return reject(err);
      if (row && row.c > 0) return resolve();

      const branches = [
        ['Banjara Hills', 'Hyderabad', '42, Road No.12, Banjara Hills, Hyderabad – 500034', '+91 98765 43210', 'banjara@primelook.in', 'Mon–Sun: 9AM–8PM'],
        ['Kukatpally', 'Hyderabad', 'KPHB Colony, Phase 1, Kukatpally, Hyderabad – 500072', '+91 87654 32109', 'kphb@primelook.in', 'Mon–Sun: 9AM–8PM'],
        ['Secunderabad', 'Hyderabad', 'SD Road, Near Paradise Hotel, Secunderabad – 500003', '+91 76543 21098', 'secbad@primelook.in', 'Mon–Sun: 9AM–8PM'],
        ['Gachibowli', 'Hyderabad', 'Financial District, Near Wipro Circle, Gachibowli – 500032', '+91 65432 10987', 'gachi@primelook.in', 'Mon–Sun: 9AM–8PM'],
        ['Dilsukh Nagar', 'Hyderabad', 'Main Road, Dilsukh Nagar, Hyderabad – 500036', '+91 54321 09876', 'dilsukh@primelook.in', 'Mon–Sun: 9AM–8PM'],
        ['Vijayawada', 'Vijayawada', 'MG Road, Labbipet, Vijayawada – 520010', '+91 43210 98765', 'vjw@primelook.in', 'Mon–Sun: 9AM–8PM'],
        ['Bangalore', 'Bangalore', 'JP Nagar 2nd Phase, Near Forum Mall, Bangalore – 560078', '+91 32109 87654', 'blr@primelook.in', 'Mon–Sun: 9AM–8PM'],
      ];

      let inserted = 0;
      branches.forEach(branch => {
        db.run(
          'INSERT INTO branches (name, city, address, phone, email, hours) VALUES (?, ?, ?, ?, ?, ?)',
          branch,
          (err) => {
            if (err && err.code !== 'SQLITE_CONSTRAINT') return reject(err);
            inserted++;
            if (inserted === branches.length) {
              console.log('✅ Branches seeded');
              resolve();
            }
          }
        );
      });
    });
  });
}

// Seed admin user
function seedAdmin(db) {
  return new Promise((resolve, reject) => {
    db.get('SELECT COUNT(*) as c FROM admin_users', (err, row) => {
      if (err) return reject(err);
      if (row && row.c > 0) return resolve();

      const bcrypt = require('bcryptjs');
      const password = process.env.ADMIN_PASSWORD || 'primelook@2025';
      const hash = bcrypt.hashSync(password, 10);

      db.run(
        'INSERT INTO admin_users (username, password, name, role) VALUES (?, ?, ?, ?)',
        ['admin', hash, 'Studio Admin', 'admin'],
        (err) => {
          if (err && err.code !== 'SQLITE_CONSTRAINT') return reject(err);
          console.log('✅ Admin user created (admin / primelook@2025)');
          resolve();
        }
      );
    });
  });
}

// Seed testimonials
function seedTestimonials(db) {
  return new Promise((resolve, reject) => {
    db.get('SELECT COUNT(*) as c FROM testimonials', (err, row) => {
      if (err) return reject(err);
      if (row && row.c > 0) return resolve();

      const testimonials = [
        ['Rahul Sharma', 'Hyderabad', 5, 'I had severe hair loss and Prime Look transformed my look completely. The hair bonding looks 100% natural!', 'Hair Bonding'],
        ['Priya Reddy', 'Vijayawada', 5, 'The bridal styling package was absolutely perfect. From trial to wedding day, I felt like a queen!', 'Bridal Styling'],
        ['Ananya Krishna', 'Bangalore', 5, 'Keratin treatment changed my life — no frizz, smooth hair for months. Very professional team!', 'Keratin Treatment'],
      ];

      let inserted = 0;
      testimonials.forEach(testimonial => {
        db.run(
          'INSERT INTO testimonials (client_name, city, rating, review, service) VALUES (?, ?, ?, ?, ?)',
          testimonial,
          (err) => {
            if (err && err.code !== 'SQLITE_CONSTRAINT') return reject(err);
            inserted++;
            if (inserted === testimonials.length) {
              console.log('✅ Testimonials seeded');
              resolve();
            }
          }
        );
      });
    });
  });
}

module.exports = { getDB, initDatabase, queryAll, queryOne, execute };

// Helper functions for routes
function queryAll(sql, params = []) {
  return new Promise(async (resolve, reject) => {
    try {
      const db = await getDB();
      db.all(sql, params, (err, rows) => {
        if (err) return reject(err);
        resolve(rows || []);
      });
    } catch (err) {
      reject(err);
    }
  });
}

function queryOne(sql, params = []) {
  return new Promise(async (resolve, reject) => {
    try {
      const db = await getDB();
      db.get(sql, params, (err, row) => {
        if (err) return reject(err);
        resolve(row || null);
      });
    } catch (err) {
      reject(err);
    }
  });
}

function execute(sql, params = []) {
  return new Promise(async (resolve, reject) => {
    try {
      const db = await getDB();
      db.run(sql, params, function(err) {
        if (err) return reject(err);
        resolve({ lastId: this.lastID, changes: this.changes });
      });
    } catch (err) {
      reject(err);
    }
  });
}
