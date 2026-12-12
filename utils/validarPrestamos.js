function obtenerFechaHoyElSalvador() {
  const partes = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/El_Salvador',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());

  const y = partes.find((p) => p.type === 'year').value;
  const m = partes.find((p) => p.type === 'month').value;
  const d = partes.find((p) => p.type === 'day').value;
  return `${y}-${m}-${d}`;
}

function esFechaValidaISO(fecha) {
  if (typeof fecha !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(fecha)) {
    return false;
  }
  const [anio, mes, dia] = fecha.split('-').map(Number);
  const dt = new Date(Date.UTC(anio, mes - 1, dia));
  return (
    dt.getUTCFullYear() === anio &&
    dt.getUTCMonth() === mes - 1 &&
    dt.getUTCDate() === dia
  );
}

function normalizarDui(duiRaw) {
  if (typeof duiRaw !== 'string' && typeof duiRaw !== 'number') return null;
  const soloDigitos = String(duiRaw).replace(/\D/g, '');
  if (soloDigitos.length !== 9) return null;
  return `${soloDigitos.slice(0, 8)}-${soloDigitos.slice(8)}`;
}

function limpiarTexto(valor) {
  if (valor === null || valor === undefined) return '';
  return String(valor).replace(/\s+/g, ' ').trim();
}

function validarNuevoPrestamo(body) {
  const errores = [];

  const libroId = Number(body.libro_id);
  if (!Number.isInteger(libroId) || libroId <= 0) {
    errores.push('Debes seleccionar un libro válido.');
  }

  const nombreUsuario = limpiarTexto(body.nombre_usuario);
  if (nombreUsuario.length < 3 || nombreUsuario.length > 150) {
    errores.push('El nombre del usuario a prestar debe tener entre 3 y 150 caracteres.');
  }

  const direccion = limpiarTexto(body.direccion);
  if (direccion.length < 5 || direccion.length > 300) {
    errores.push('La dirección es obligatoria (mínimo 5 caracteres).');
  }

  const telefono = limpiarTexto(body.telefono);
  if (!/^[0-9+\-\s()]{8,20}$/.test(telefono)) {
    errores.push('Ingresa un número de teléfono válido (mínimo 8 dígitos).');
  }

  const duiNormalizado = normalizarDui(body.dui);
  if (!duiNormalizado) {
    errores.push('El DUI debe contener 9 dígitos (formato 00000000-0).');
  }

  const fechaSolicitud = body.fecha_solicitud
    ? limpiarTexto(body.fecha_solicitud)
    : obtenerFechaHoyElSalvador();

  if (!esFechaValidaISO(fechaSolicitud)) {
    errores.push('La fecha de solicitud debe tener formato YYYY-MM-DD.');
  }

  const fechaEntrega = limpiarTexto(body.fecha_entrega_estipulada);
  if (!esFechaValidaISO(fechaEntrega)) {
    errores.push('La fecha a entregar es obligatoria y debe tener formato YYYY-MM-DD.');
  } else if (esFechaValidaISO(fechaSolicitud) && fechaEntrega < fechaSolicitud) {
    errores.push('La fecha a entregar no puede ser anterior a la fecha de solicitud.');
  }

  if (errores.length > 0) {
    return {
      valido: false,
      errores,
      mensaje: errores.join(' '),
    };
  }

  return {
    valido: true,
    datos: {
      libro_id: libroId,
      nombre_usuario: nombreUsuario,
      direccion,
      telefono,
      dui: duiNormalizado,
      fecha_solicitud: fechaSolicitud,
      fecha_entrega_estipulada: fechaEntrega,
      mes_anio: fechaSolicitud.slice(0, 7),
    },
  };
}

function validarDevolucionPrestamo(body) {
  const errores = [];

  const estadoRaw = limpiarTexto(body.estado_libro_recibido).toLowerCase();
  let estadoNormalizado = null;

  if (estadoRaw === 'buen estado' || estadoRaw === 'bueno') {
    estadoNormalizado = 'Buen estado';
  } else if (estadoRaw === 'mal estado' || estadoRaw === 'malo' || estadoRaw === 'dañado') {
    estadoNormalizado = 'Mal estado';
  } else {
    errores.push('El estado del libro recibido debe ser "Buen estado" o "Mal estado".');
  }

  const fechaDevolucion = body.fecha_devolucion_real
    ? limpiarTexto(body.fecha_devolucion_real)
    : obtenerFechaHoyElSalvador();

  if (!esFechaValidaISO(fechaDevolucion)) {
    errores.push('La fecha de devolución debe tener formato YYYY-MM-DD.');
  }

  const personaRecibioCustom = limpiarTexto(body.persona_recibio);

  if (errores.length > 0) {
    return {
      valido: false,
      errores,
      mensaje: errores.join(' '),
    };
  }

  return {
    valido: true,
    datos: {
      estado_libro_recibido: estadoNormalizado,
      fecha_devolucion_real: fechaDevolucion,
      persona_recibio_custom: personaRecibioCustom || null,
    },
  };
}

function validarMesAnio(mesAnio) {
  return typeof mesAnio === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(mesAnio.trim());
}

module.exports = {
  obtenerFechaHoyElSalvador,
  esFechaValidaISO,
  normalizarDui,
  validarNuevoPrestamo,
  validarDevolucionPrestamo,
  validarMesAnio,
};