const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { poolEmpleados } = require('../config/db');
const { enviarCodigoOtp } = require('../utils/mailer');
const { validarCorreo, validarFormatoOtp } = require('../utils/validarCorreo');
const { validarCambioPassword } = require('../utils/validarPassword');

// Almacén temporal en memoria RAM (sin escribir OTP en la base de datos)
const otpStore = new Map();
const OTP_TTL_MS = 5 * 60 * 1000; // 5 minutos

function claveOtp(correo, proposito) {
  return `${proposito}:${correo.trim().toLowerCase()}`;
}

function guardarOtpEnMemoria(cuenta, proposito, codigo) {
  const clave = claveOtp(cuenta.correo, proposito);

  const previo = otpStore.get(clave);
  if (previo?.timeoutId) clearTimeout(previo.timeoutId);

  const timeoutId = setTimeout(() => {
    otpStore.delete(clave);
  }, OTP_TTL_MS);

  otpStore.set(clave, {
    usuarioId: cuenta.usuario_id,
    empleadoId: cuenta.empleado_id,
    codigo,
    expiraEn: Date.now() + OTP_TTL_MS,
    timeoutId,
  });
}

function eliminarOtpDeMemoria(clave) {
  const registro = otpStore.get(clave);
  if (registro?.timeoutId) clearTimeout(registro.timeoutId);
  otpStore.delete(clave);
}

async function buscarCuentaPorCorreo(correo) {
  const sql = `
    SELECT
      u.id AS usuario_id,
      u.empleado_id,
      u.correo,
      u.password_hash,
      u.rol,
      COALESCE(emp.nombres, u.correo) AS nombre,
      emp.codigo_empleado
    FROM usuarios u
    LEFT JOIN empleados emp ON u.empleado_id = emp.id
    WHERE LOWER(u.correo) = LOWER($1)
    LIMIT 1
  `;
  const { rows } = await poolEmpleados.query(sql, [correo.trim()]);
  return rows[0] || null;
}

async function crearYEnviarOtp(cuenta, proposito) {
  const codigo = crypto.randomInt(100000, 1000000).toString();
  guardarOtpEnMemoria(cuenta, proposito, codigo);

  await enviarCodigoOtp({
    para: cuenta.correo,
    nombre: cuenta.nombre,
    codigo,
    proposito,
  });
}

// POST /api/auth/login
async function login(req, res) {
  try {
    const { correo, password } = req.body;

    if (!validarCorreo(correo) || !password) {
      return res.status(400).json({ error: 'Ingresa un correo válido y tu contraseña.' });
    }

    const cuenta = await buscarCuentaPorCorreo(correo);
    if (!cuenta) {
      return res.status(401).json({ error: 'Credenciales incorrectas.' });
    }

    const coincide = await bcrypt.compare(password, cuenta.password_hash);
    if (!coincide) {
      return res.status(401).json({ error: 'Credenciales incorrectas.' });
    }

    await crearYEnviarOtp(cuenta, 'LOGIN');

    return res.json({
      mensaje: 'Código OTP enviado a tu correo. Vence en 5 minutos.',
      requiereOtp: true,
      correo: cuenta.correo,
    });
  } catch (error) {
    console.error('Error en login:', error);
    return res.status(500).json({ error: 'Error interno al iniciar sesión.' });
  }
}

// POST /api/auth/verify-otp
async function verificarOtp(req, res) {
  try {
    const { correo, codigo } = req.body;

    if (!validarCorreo(correo) || !validarFormatoOtp(String(codigo || ''))) {
      return res.status(400).json({ error: 'Correo o código OTP inválido.' });
    }

    const clave = claveOtp(correo, 'LOGIN');
    const registro = otpStore.get(clave);

    if (!registro || registro.codigo !== String(codigo).trim()) {
      return res.status(401).json({ error: 'Código OTP incorrecto o inexistente.' });
    }

    if (Date.now() > registro.expiraEn) {
      eliminarOtpDeMemoria(clave);
      return res.status(401).json({ error: 'El código OTP ha expirado. Inicia sesión nuevamente.' });
    }

    eliminarOtpDeMemoria(clave);

    const cuenta = await buscarCuentaPorCorreo(correo);
    if (!cuenta) {
      return res.status(404).json({ error: 'Usuario no encontrado.' });
    }

    const payload = {
      id: cuenta.usuario_id,
      empleado_id: cuenta.empleado_id,
      nombre: cuenta.nombre,
      codigo_empleado: cuenta.codigo_empleado,
      correo: cuenta.correo,
      rol: cuenta.rol,
    };

    const token = jwt.sign(payload, process.env.JWT_SECRET, {
      expiresIn: process.env.JWT_EXPIRES_IN || '8h',
    });

    return res.json({
      mensaje: 'Sesión iniciada correctamente.',
      token,
      usuario: payload,
    });
  } catch (error) {
    console.error('Error en verificarOtp:', error);
    return res.status(500).json({ error: 'Error interno al verificar el código.' });
  }
}

// POST /api/auth/forgot-password
async function solicitarRecuperacion(req, res) {
  try {
    const { correo } = req.body;
    if (!validarCorreo(correo)) {
      return res.status(400).json({ error: 'Ingresa un correo válido.' });
    }

    const cuenta = await buscarCuentaPorCorreo(correo);
    if (cuenta) {
      await crearYEnviarOtp(cuenta, 'RECUPERACION');
    }

    return res.json({
      mensaje: 'Si el correo está registrado, recibirás un código de recuperación en breve.',
    });
  } catch (error) {
    console.error('Error en solicitarRecuperacion:', error);
    return res.status(500).json({ error: 'Error interno al solicitar recuperación.' });
  }
}

// POST /api/auth/reset-password
async function restablecerPassword(req, res) {
  try {
    const { correo, codigo, nuevaPassword, confirmarPassword } = req.body;

    if (!validarCorreo(correo) || !validarFormatoOtp(String(codigo || ''))) {
      return res.status(400).json({ error: 'Correo o código OTP inválido.' });
    }

    const checkPass = validarCambioPassword(nuevaPassword, confirmarPassword);
    if (!checkPass.valido) {
      return res.status(400).json({
        error: checkPass.mensaje,
        errores: checkPass.errores,
      });
    }

    const clave = claveOtp(correo, 'RECUPERACION');
    const registro = otpStore.get(clave);

    if (!registro || registro.codigo !== String(codigo).trim()) {
      return res.status(401).json({ error: 'Código OTP incorrecto o inexistente.' });
    }

    if (Date.now() > registro.expiraEn) {
      eliminarOtpDeMemoria(clave);
      return res.status(401).json({ error: 'El código OTP ha expirado.' });
    }

    const cuenta = await buscarCuentaPorCorreo(correo);
    if (!cuenta) {
      return res.status(404).json({ error: 'Usuario no encontrado.' });
    }

    const esIgualAnterior = await bcrypt.compare(nuevaPassword, cuenta.password_hash);
    if (esIgualAnterior) {
      return res.status(400).json({
        error: 'La nueva contraseña no puede ser igual a la contraseña actual.',
      });
    }

    const hash = await bcrypt.hash(nuevaPassword, 10);

    await poolEmpleados.query(
      `UPDATE usuarios SET password_hash = $1 WHERE id = $2`,
      [hash, registro.usuarioId]
    );

    eliminarOtpDeMemoria(clave);

    return res.json({ mensaje: 'Contraseña actualizada correctamente.' });
  } catch (error) {
    console.error('Error en restablecerPassword:', error);
    return res.status(500).json({ error: 'Error interno al restablecer la contraseña.' });
  }
}

// GET /api/auth/me
function obtenerPerfil(req, res) {
  return res.json({ usuario: req.user });
}

module.exports = {
  login,
  verificarOtp,
  solicitarRecuperacion,
  restablecerPassword,
  obtenerPerfil,
};