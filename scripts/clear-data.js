#!/usr/bin/env node
const db = require('../db');

async function main() {
  const d = await db.getDB();
  const run = (sql) => new Promise((resolve, reject) => {
    d.run(sql, (err) => (err ? reject(err) : resolve()));
  });

  await run('PRAGMA foreign_keys = OFF');
  await run('DELETE FROM bookings');
  await run('DELETE FROM contacts');
  await run('DELETE FROM services');
  await run('DELETE FROM branches');
  await run('DELETE FROM testimonials');
  await run('DELETE FROM admin_users');
  await run('PRAGMA foreign_keys = ON');

  console.log('All data removed.');
}

main().catch((err) => {
  console.error('Failed to clear data:', err);
  process.exit(1);
});
