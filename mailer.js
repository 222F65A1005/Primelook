/**
 * mailer.js — Email Notifications via Nodemailer
 *
 * Configure in .env:
 *   MAIL_HOST=smtp.gmail.com
 *   MAIL_PORT=587
 *   MAIL_USER=your@gmail.com
 *   MAIL_PASS=your-app-password
 *   MAIL_FROM=Prime Look Studio <noreply@primelookstudio.in>
 *   ADMIN_EMAIL=admin@primelookstudio.in
 */

const nodemailer = require('nodemailer');

// Build transporter lazily so app starts even if email not configured
let transporter = null;
function getTransporter() {
  if (!transporter) {
    if (process.env.MAIL_USER && process.env.MAIL_PASS) {
      transporter = nodemailer.createTransport({
        host: process.env.MAIL_HOST || 'smtp.gmail.com',
        port: parseInt(process.env.MAIL_PORT) || 587,
        secure: false,
        auth: { user: process.env.MAIL_USER, pass: process.env.MAIL_PASS },
      });
    } else {
      // Development: log emails to console
      transporter = { sendMail: async (opts) => { console.log('📧 [DEV EMAIL]', opts.to, opts.subject); } };
    }
  }
  return transporter;
}

const FROM = process.env.MAIL_FROM || 'Prime Look Studio <noreply@primelookstudio.in>';
const ADMIN_EMAIL = process.env.ADMIN_EMAIL || 'admin@primelookstudio.in';

// ── Client Confirmation Email ────────────────
async function sendBookingConfirmation(booking) {
  if (!booking.email) return; // no email provided

  const html = `
  <!DOCTYPE html>
  <html>
  <head><meta charset="UTF-8"/></head>
  <body style="font-family:'Jost',Arial,sans-serif;background:#f5f5f5;margin:0;padding:0;">
    <table width="100%" cellpadding="0" cellspacing="0" style="background:#f5f5f5;padding:40px 0;">
      <tr><td align="center">
        <table width="600" cellpadding="0" cellspacing="0" style="background:#fff;border-top:4px solid #C9A84C;">
          <!-- Header -->
          <tr><td style="background:#0A0A0A;padding:30px 40px;text-align:center;">
            <h1 style="color:#C9A84C;font-family:Georgia,serif;font-size:28px;margin:0;letter-spacing:3px;">PRIME LOOK</h1>
            <p style="color:#999;font-size:11px;letter-spacing:4px;margin:6px 0 0;text-transform:uppercase;">Hair & Beauty Studio</p>
          </td></tr>
          <!-- Body -->
          <tr><td style="padding:40px;">
            <h2 style="color:#1a1a1a;font-size:20px;margin:0 0 8px;">Appointment Confirmed! ✦</h2>
            <p style="color:#555;font-size:14px;line-height:1.7;margin:0 0 28px;">
              Dear <strong>${booking.name}</strong>, your appointment has been received.<br/>
              Our team will call you within 2 hours to confirm the slot.
            </p>
            <!-- Booking Details -->
            <table width="100%" cellpadding="0" cellspacing="0" style="background:#f9f6f0;border-left:3px solid #C9A84C;padding:0;">
              <tr><td style="padding:24px 28px;">
                <table width="100%" cellpadding="0" cellspacing="0">
                  <tr><td style="padding:6px 0;font-size:13px;color:#888;width:120px;">Booking ID</td><td style="font-size:13px;font-weight:600;color:#1a1a1a;">${booking.id}</td></tr>
                  <tr><td style="padding:6px 0;font-size:13px;color:#888;">Service</td><td style="font-size:13px;color:#1a1a1a;">${booking.service}</td></tr>
                  <tr><td style="padding:6px 0;font-size:13px;color:#888;">Branch</td><td style="font-size:13px;color:#1a1a1a;">${booking.branch}</td></tr>
                  ${booking.date ? `<tr><td style="padding:6px 0;font-size:13px;color:#888;">Date</td><td style="font-size:13px;color:#1a1a1a;">${booking.date}</td></tr>` : ''}
                  ${booking.time ? `<tr><td style="padding:6px 0;font-size:13px;color:#888;">Time</td><td style="font-size:13px;color:#1a1a1a;">${booking.time}</td></tr>` : ''}
                  <tr><td style="padding:6px 0;font-size:13px;color:#888;">Status</td><td style="font-size:13px;color:#C9A84C;font-weight:600;">Pending Confirmation</td></tr>
                </table>
              </td></tr>
            </table>
            <p style="color:#555;font-size:13px;line-height:1.7;margin:28px 0 0;">
              Questions? Call us at <strong style="color:#C9A84C;">+91 98765 43210</strong> or reply to this email.
            </p>
          </td></tr>
          <!-- Footer -->
          <tr><td style="background:#0A0A0A;padding:20px 40px;text-align:center;">
            <p style="color:#555;font-size:11px;margin:0;">© 2025 Prime Look Studio. All rights reserved.</p>
          </td></tr>
        </table>
      </td></tr>
    </table>
  </body>
  </html>`;

  await getTransporter().sendMail({
    from: FROM,
    to: booking.email,
    subject: `✦ Appointment Confirmed — Prime Look Studio [${booking.id}]`,
    html
  });
}

// ── Admin Notification Email ─────────────────
async function sendAdminNotification(booking) {
  const text = `
New Booking Received — Prime Look Studio
=========================================
ID:       ${booking.id}
Name:     ${booking.name}
Phone:    ${booking.phone}
Email:    ${booking.email || 'N/A'}
Service:  ${booking.service}
Branch:   ${booking.branch}
Date:     ${booking.date || 'Flexible'}
Time:     ${booking.time || 'Flexible'}
Message:  ${booking.message || 'None'}
Received: ${booking.created_at}
=========================================
Manage: http://localhost:${process.env.PORT || 3000}/admin
  `.trim();

  await getTransporter().sendMail({
    from: FROM,
    to: ADMIN_EMAIL,
    subject: `🔔 New Booking [${booking.id}] — ${booking.name} | ${booking.service}`,
    text
  });
}

module.exports = { sendBookingConfirmation, sendAdminNotification, getTransporter };
