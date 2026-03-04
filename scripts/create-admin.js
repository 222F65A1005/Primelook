#!/usr/bin/env node
require('dotenv').config();

const bcrypt = require('bcryptjs');
const { queryOne, execute } = require('../db');

async function main() {
  const username = (process.argv[2] || process.env.ADMIN_USERNAME || 'admin').trim();
  const password = (process.argv[3] || process.env.ADMIN_PASSWORD || 'primelook@2025').trim();
  const name = (process.argv[4] || 'Studio Admin').trim();

  if (!username || !password) {
    console.error('Usage: node scripts/create-admin.js <username> <password> [name]');
    process.exit(1);
  }

  const hash = bcrypt.hashSync(password, 10);
  const existing = await queryOne('SELECT id FROM admin_users WHERE username = ?', [username]);

  if (existing) {
    await execute('UPDATE admin_users SET password=?, name=? WHERE username=?', [hash, name, username]);
    console.log(`Updated admin user: ${username}`);
  } else {
    await execute(
      'INSERT INTO admin_users (username, password, name, role) VALUES (?, ?, ?, ?)',
      [username, hash, name, 'admin']
    );
    console.log(`Created admin user: ${username}`);
  }
}

main().catch((err) => {
  console.error('Failed to create admin user:', err);
  process.exit(1);
});
