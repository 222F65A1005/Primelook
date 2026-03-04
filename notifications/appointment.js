// notifications/appointment.js
// Simple module to send an appointment email when a booking is created

const { getTransporter } = require('../mailer');

const FROM = process.env.MAIL_FROM || 'Prime Look Studio <noreply@primelookstudio.in>';

/**
 * Send a mail to client with appointment details (date/time included)
 * @param {Object} booking - booking record containing email,name,date,time etc.
 */
async function sendAppointmentEmail(booking) {
  if (!booking.email) return; // nothing to send

  const html = `
  <p>Hi <strong>${booking.name}</strong>,</p>
  <p>Your appointment has been recorded with the following details:</p>
  <ul>
    <li><strong>Service:</strong> ${booking.service}</li>
    <li><strong>Branch:</strong> ${booking.branch}</li>
    ${booking.date ? `<li><strong>Date:</strong> ${booking.date}</li>` : ''}
    ${booking.time ? `<li><strong>Time:</strong> ${booking.time}</li>` : ''}
    <li><strong>Booking ID:</strong> ${booking.id}</li>
  </ul>
  <p>We will contact you shortly to confirm the slot.</p>
  <p>Thanks,<br/>Prime Look Studio</p>
  `;

  await getTransporter().sendMail({
    from: FROM,
    to: booking.email,
    subject: `Appointment details — Prime Look Studio [${booking.id}]`,
    html
  });
}

module.exports = { sendAppointmentEmail };
