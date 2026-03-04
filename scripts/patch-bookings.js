const fs=require('fs');
const path=require('path');
const filePath=path.join(__dirname,'..','routes','bookings.js');
let lines=fs.readFileSync(filePath,'utf8').split(/\r?\n/);
const idx=lines.findIndex(l=>l.includes('sendBookingConfirmation(booking)'));
if(idx!==-1){
  lines.splice(idx+1,0,'    sendAppointmentEmail(booking).catch(e => console.error(\'Appointment email error:\', e));');
  fs.writeFileSync(filePath,lines.join('\n'),'utf8');
  console.log('inserted at',idx+1);
}else console.log('not found');
