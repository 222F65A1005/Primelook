/**
 * notifications/sms.js
 * Sends booking confirmation SMS to user phone via Twilio REST API.
 *
 * Required .env values:
 * SMS_ENABLED=true
 * SMS_PROVIDER=twilio
 * TWILIO_ACCOUNT_SID=...
 * TWILIO_AUTH_TOKEN=...
 * TWILIO_FROM_NUMBER=+1XXXXXXXXXX
 *
 * Optional:
 * SMS_DEFAULT_COUNTRY_CODE=+91
 */

function isSmsEnabled() {
  const raw = String(process.env.SMS_ENABLED || '').trim().toLowerCase();
  return raw === 'true' || raw === '1' || raw === 'yes';
}

function normalizePhone(raw) {
  const value = String(raw || '').trim();
  if (!value) return null;

  // Keep leading +, strip all other non-digits
  const hasPlus = value.startsWith('+');
  const digits = value.replace(/\D/g, '');
  if (!digits) return null;

  if (hasPlus) return `+${digits}`;
  if (digits.length === 11 && digits.startsWith('0')) {
    const cc = (process.env.SMS_DEFAULT_COUNTRY_CODE || '+91').trim();
    return `${cc}${digits.slice(1)}`;
  }
  if (digits.length === 10) {
    const cc = (process.env.SMS_DEFAULT_COUNTRY_CODE || '+91').trim();
    return `${cc}${digits}`;
  }
  return `+${digits}`;
}

function bookingSmsText(booking) {
  const dateTime = [booking.date, booking.time].filter(Boolean).join(' ');
  const when = dateTime ? ` on ${dateTime}` : '';
  return `Prime Look: Booking confirmed. ID ${booking.id}. ${booking.service} at ${booking.branch}${when}. Status: ${booking.status || 'pending'}.`;
}

async function sendViaTwilio(booking) {
  const accountSid = String(process.env.TWILIO_ACCOUNT_SID || '').trim();
  const authToken = String(process.env.TWILIO_AUTH_TOKEN || '').trim();
  const from = String(process.env.TWILIO_FROM_NUMBER || '').trim();
  const to = normalizePhone(booking.phone);

  if (!accountSid || !authToken || !from) {
    console.log('📱 [SMS SKIP] Twilio credentials missing (TWILIO_ACCOUNT_SID / TWILIO_AUTH_TOKEN / TWILIO_FROM_NUMBER).');
    return;
  }
  if (!to) {
    console.log('📱 [SMS SKIP] Invalid phone number.');
    return;
  }

  const body = new URLSearchParams({
    From: from,
    To: to,
    Body: bookingSmsText(booking)
  });

  const auth = Buffer.from(`${accountSid}:${authToken}`).toString('base64');
  const url = `https://api.twilio.com/2010-04-01/Accounts/${accountSid}/Messages.json`;

  const res = await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: `Basic ${auth}`,
      'Content-Type': 'application/x-www-form-urlencoded'
    },
    body: body.toString()
  });

  if (!res.ok) {
    const detailsText = await res.text();
    let details = detailsText;
    try {
      const parsed = JSON.parse(detailsText);
      details = parsed.message || detailsText;
      if (parsed.code) details = `${details} (code: ${parsed.code})`;
    } catch (_) {}
    throw new Error(`Twilio SMS failed (${res.status}): ${details}`);
  }

  const json = await res.json();
  console.log(`📱 SMS sent: ${json.sid} -> ${to}`);
}

async function sendBookingSMS(booking) {
  if (!isSmsEnabled()) {
    console.log('📱 [SMS SKIP] SMS is disabled. Set SMS_ENABLED=true in .env');
    return;
  }

  const provider = String(process.env.SMS_PROVIDER || 'twilio').trim().toLowerCase();
  if (provider === 'twilio') {
    await sendViaTwilio(booking);
    return;
  }

  console.log(`📱 [SMS SKIP] Unsupported SMS_PROVIDER "${provider}".`);
}

module.exports = { sendBookingSMS, normalizePhone };
