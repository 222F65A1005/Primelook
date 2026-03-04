#!/usr/bin/env node
require('dotenv').config();

const { sendBookingSMS, normalizePhone } = require('../notifications/sms');

const phone = process.argv[2] || process.env.TEST_SMS_TO || '';

if (!phone) {
  console.error('Usage: node scripts/test-sms.js <phone>');
  console.error('Example: node scripts/test-sms.js "+91 98765 43210"');
  process.exit(1);
}

const booking = {
  id: 'PL-TEST-SMS',
  name: 'Test User',
  phone,
  service: 'Hair Bonding',
  branch: 'Banjara Hills',
  date: new Date().toISOString().slice(0, 10),
  time: '11:00 AM',
  status: 'pending'
};

console.log('SMS_ENABLED =', process.env.SMS_ENABLED);
console.log('SMS_PROVIDER =', process.env.SMS_PROVIDER || 'twilio');
console.log('TWILIO_FROM_NUMBER =', process.env.TWILIO_FROM_NUMBER || '(missing)');
console.log('Normalized phone =', normalizePhone(phone));

sendBookingSMS(booking)
  .then(() => console.log('Done. Check logs above for send/skip status.'))
  .catch((err) => {
    console.error('SMS test failed:', err.message || err);
    process.exit(1);
  });
