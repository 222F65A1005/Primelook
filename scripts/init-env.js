#!/usr/bin/env node
// scripts/init-env.js
// Simple CLI to copy .env.example to .env and optionally prompt for the mail settings

const fs = require('fs');
const path = require('path');
const readline = require('readline');

const example = path.resolve(__dirname, '..', '.env.example');
const target = path.resolve(__dirname, '..', '.env');

if (!fs.existsSync(example)) {
  console.error('Error: .env.example not found');
  process.exit(1);
}

if (!fs.existsSync(target)) {
  fs.copyFileSync(example, target);
  console.log('✅ Copied .env.example → .env');
} else {
  console.log('.env already exists; skipping copy.');
}

const rl = readline.createInterface({ input: process.stdin, output: process.stdout });

function ask(key, defaultValue) {
  const existing = process.env[key] || '';
  const prompt = `${key} [${existing || defaultValue || ''}]: `;
  return new Promise(resolve => rl.question(prompt, answer => {
    resolve(answer || existing || defaultValue || '');
  }));
}

(async () => {
  console.log('You can now edit the .env file to provide real values.');
  const update = await ask('MAIL_HOST', 'smtp.gmail.com');
  const user = await ask('MAIL_USER');
  const pass = await ask('MAIL_PASS');
  const from = await ask('MAIL_FROM', 'Prime Look Studio <noreply@primelookstudio.in>');
  const admin = await ask('ADMIN_EMAIL', 'admin@primelookstudio.in');
  const smsEnabled = await ask('SMS_ENABLED', 'false');
  const smsProvider = await ask('SMS_PROVIDER', 'twilio');
  const smsCc = await ask('SMS_DEFAULT_COUNTRY_CODE', '+91');
  const twilioSid = await ask('TWILIO_ACCOUNT_SID');
  const twilioToken = await ask('TWILIO_AUTH_TOKEN');
  const twilioFrom = await ask('TWILIO_FROM_NUMBER');

  // write back any entered values to .env
  let envContent = fs.readFileSync(target, 'utf8').split(/\r?\n/);
  function setKey(k,v) {
    const idx = envContent.findIndex(l => l.startsWith(k+'='));
    const line = `${k}=${v}`;
    if (idx !== -1) envContent[idx] = line;
    else envContent.push(line);
  }
  if (update) setKey('MAIL_HOST', update);
  if (user) setKey('MAIL_USER', user);
  if (pass) setKey('MAIL_PASS', pass);
  if (from) setKey('MAIL_FROM', from);
  if (admin) setKey('ADMIN_EMAIL', admin);
  if (smsEnabled) setKey('SMS_ENABLED', smsEnabled);
  if (smsProvider) setKey('SMS_PROVIDER', smsProvider);
  if (smsCc) setKey('SMS_DEFAULT_COUNTRY_CODE', smsCc);
  if (twilioSid) setKey('TWILIO_ACCOUNT_SID', twilioSid);
  if (twilioToken) setKey('TWILIO_AUTH_TOKEN', twilioToken);
  if (twilioFrom) setKey('TWILIO_FROM_NUMBER', twilioFrom);
  fs.writeFileSync(target, envContent.join('\n'), 'utf8');

  console.log('✓ .env updated. You can rerun this script at any time.');
  rl.close();
})();
