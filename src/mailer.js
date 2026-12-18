'use strict';

const { EMAIL_API_URL, EMAIL_API_KEY, EMAIL_FROM } = require('./config');

function emailConfigured() {
  return Boolean(EMAIL_API_KEY && EMAIL_FROM);
}

/**
 * Envía un correo usando un servicio HTTP de email (Resend por defecto).
 * Se puede apuntar a cualquier API compatible cambiando EMAIL_API_URL.
 */
async function sendEmail({ to, subject, text }) {
  if (!emailConfigured()) return false;
  const res = await fetch(EMAIL_API_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${EMAIL_API_KEY}`,
    },
    body: JSON.stringify({ from: EMAIL_FROM, to: [to], subject, text }),
  });
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw new Error(`El servicio de correo respondió ${res.status}: ${body.slice(0, 200)}`);
  }
  return true;
}

async function sendResetEmail({ to, name, resetUrl }) {
  return sendEmail({
    to,
    subject: 'Restablece tu contraseña · MI DISCO',
    text: [
      `Hola ${name},`,
      '',
      'Recibimos una solicitud para restablecer tu contraseña en MI DISCO.',
      'Abre este enlace (válido por 1 hora):',
      '',
      resetUrl,
      '',
      'Si no fuiste tú, ignora este mensaje: tu contraseña seguirá igual.',
      '',
      'MI DISCO · Tu disco duro en la nube, siempre contigo.',
    ].join('\n'),
  });
}

module.exports = { emailConfigured, sendEmail, sendResetEmail };
