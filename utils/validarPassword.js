function validarPasswordFuerte(password) {
  const errores = [];

  if (typeof password !== 'string' || !password) {
    return {
      valido: false,
      errores: ['Debes ingresar una contraseña.'],
      mensaje: 'Debes ingresar una contraseña.',
    };
  }

  if (password.length < 8) {
    errores.push('Debe tener al menos 8 caracteres.');
  }
  if (password.length > 64) {
    errores.push('No debe superar los 64 caracteres.');
  }
  if (/\s/.test(password)) {
    errores.push('No debe contener espacios en blanco.');
  }
  if (!/[A-Z]/.test(password)) {
    errores.push('Debe incluir al menos una letra mayúscula.');
  }
  if (!/[a-z]/.test(password)) {
    errores.push('Debe incluir al menos una letra minúscula.');
  }
  if (!/[0-9]/.test(password)) {
    errores.push('Debe incluir al menos un número.');
  }
  if (!/[!@#$%^&*()_+\-=\[\]{};':"\\|,.<>\/?]/.test(password)) {
    errores.push('Debe incluir al menos un carácter especial (ej. @, #, $, !, *).');
  }

  return {
    valido: errores.length === 0,
    errores,
    mensaje: errores.join(' '),
  };
}

function validarCambioPassword(nuevaPassword, confirmarPassword) {
  const resultado = validarPasswordFuerte(nuevaPassword);
  if (!resultado.valido) {
    return resultado;
  }

  if (confirmarPassword !== undefined && nuevaPassword !== confirmarPassword) {
    return {
      valido: false,
      errores: ['Las contraseñas no coinciden.'],
      mensaje: 'Las contraseñas no coinciden.',
    };
  }

  return resultado;
}

module.exports = {
  validarPasswordFuerte,
  validarCambioPassword,
};