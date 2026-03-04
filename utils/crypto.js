/**
 * utils/crypto.js
 * AES-256-GCM encryption helpers for sensitive data at rest.
 */
const crypto = require('crypto');

const ENC_PREFIX = 'enc:v1:';

function getKey() {
  const raw = process.env.APP_ENCRYPTION_KEY || process.env.SESSION_SECRET || '';
  if (!raw) return null;

  // Allow passing a 64-char hex key directly.
  if (/^[a-fA-F0-9]{64}$/.test(raw)) return Buffer.from(raw, 'hex');

  // Otherwise derive a 32-byte key from the provided secret text.
  return crypto.createHash('sha256').update(raw).digest();
}

function isEncrypted(value) {
  return typeof value === 'string' && value.startsWith(ENC_PREFIX);
}

function encryptText(value) {
  if (value == null || value === '') return value;
  if (isEncrypted(value)) return value;

  const key = getKey();
  if (!key) return value;

  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([
    cipher.update(String(value), 'utf8'),
    cipher.final()
  ]);
  const tag = cipher.getAuthTag();

  return `${ENC_PREFIX}${iv.toString('base64')}.${tag.toString('base64')}.${encrypted.toString('base64')}`;
}

function decryptText(value) {
  if (value == null || value === '') return value;
  if (!isEncrypted(value)) return value;

  const key = getKey();
  if (!key) return value;

  try {
    const payload = value.slice(ENC_PREFIX.length);
    const [ivB64, tagB64, dataB64] = payload.split('.');
    if (!ivB64 || !tagB64 || !dataB64) return value;

    const iv = Buffer.from(ivB64, 'base64');
    const tag = Buffer.from(tagB64, 'base64');
    const data = Buffer.from(dataB64, 'base64');

    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(tag);

    return Buffer.concat([decipher.update(data), decipher.final()]).toString('utf8');
  } catch {
    // Keep existing value if decryption fails (wrong key or old data).
    return value;
  }
}

module.exports = { encryptText, decryptText, isEncrypted };

