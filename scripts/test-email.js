(async () => {
  const { sendAppointmentEmail } = require('../notifications/appointment');
  const booking = {
    id: 'PL-TEST', name: 'Alice', email: 'alice@example.com', service: 'Haircut', branch: 'Main', date: '2025-12-31', time: '10:00 AM', phone: '1234567890'
  };
  try {
    await sendAppointmentEmail(booking);
    console.log('email function executed');
  } catch (e) {
    console.error('error sending', e);
  }
})();
