async function enviarCodigoOtp({ para, nombre, codigo, proposito }) {
  const url = process.env.APPS_SCRIPT_URL;
  const secret = process.env.EMAIL_SECRET;

  if (!url || !secret) {
    throw new Error('Faltan APPS_SCRIPT_URL o EMAIL_SECRET en las variables de entorno.');
  }

  const esRecuperacion = proposito === 'RECUPERACION';
  const asunto = esRecuperacion
    ? 'Código de recuperación de contraseña — Biblioteca CUBO'
    : 'Código de verificación de acceso — Biblioteca CUBO';

  const tituloAccion = esRecuperacion
    ? 'Restablecimiento de contraseña'
    : 'Verificación de inicio de sesión';

  const textoAccion = esRecuperacion
    ? 'Recibimos una solicitud para restablecer tu contraseña en el Sistema de Biblioteca CUBO.'
    : 'Ingresa el siguiente código para completar tu acceso al Sistema de Biblioteca CUBO.';

  const html = `
    <div style="font-family: Arial, sans-serif; max-width: 480px; margin: 0 auto; padding: 24px; border: 1px solid #dfd2be; border-radius: 12px; background-color: #fdf9f2; color: #241914;">
      <h2 style="margin-top: 0; color: #3d2217;">${tituloAccion}</h2>
      <p>Hola <strong>${nombre || para}</strong>,</p>
      <p>${textoAccion}</p>
      <div style="margin: 22px 0; padding: 14px; text-align: center; background-color: #26150e; color: #fdf8f0; border-radius: 8px; font-size: 28px; font-weight: bold; letter-spacing: 6px;">
        ${codigo}
      </div>
      <p style="font-size: 13px; color: #6b584c;">
        Este código vence en <strong>5 minutos</strong>. Si no realizaste esta solicitud, ignora este mensaje.
      </p>
    </div>
  `;

  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      secret,
      para,
      asunto,
      html,
    }),
  });

  if (!response.ok) {
    const detalle = await response.text().catch(() => '');
    throw new Error(`Error HTTP ${response.status} al enviar correo vía Apps Script: ${detalle}`);
  }

  const textoRespuesta = await response.text();
  let resultado = null;
  try {
    resultado = JSON.parse(textoRespuesta);
  } catch {
    // Respuesta no JSON con HTTP 200
  }

  if (resultado && resultado.ok === false) {
    throw new Error(resultado.error || 'Google Apps Script rechazó el envío del correo.');
  }

  return true;
}

module.exports = { enviarCodigoOtp };
