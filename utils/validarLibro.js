function quitarTildes(texto) {
  return texto.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

function limpiarTexto(valor) {
  if (valor === null || valor === undefined) return '';
  return String(valor).replace(/\s+/g, ' ').trim();
}

function normalizarTextoBusqueda(texto) {
  return quitarTildes(limpiarTexto(texto)).toLowerCase();
}

function validarNuevoLibro({ categoria, titulo, autor, edicion, cantidad }) {
  const errores = [];

  const categoriaLimpia = limpiarTexto(categoria);
  const tituloLimpio = limpiarTexto(titulo);
  const autorLimpio = limpiarTexto(autor);
  const edicionLimpia = limpiarTexto(edicion) || null;

  if (!categoriaLimpia || categoriaLimpia.length < 2) {
    errores.push('La categoría es obligatoria (mínimo 2 caracteres).');
  } else if (categoriaLimpia.length > 100) {
    errores.push('La categoría no puede superar los 100 caracteres.');
  }

  if (!tituloLimpio) {
    errores.push('El título del libro es obligatorio.');
  } else if (tituloLimpio.length > 255) {
    errores.push('El título no puede superar los 255 caracteres.');
  }

  if (!autorLimpio || autorLimpio.length < 2) {
    errores.push('El autor es obligatorio (mínimo 2 caracteres).');
  } else if (autorLimpio.length > 255) {
    errores.push('El autor no puede superar los 255 caracteres.');
  }

  if (edicionLimpia && edicionLimpia.length > 50) {
    errores.push('La edición no puede superar los 50 caracteres.');
  }

  const cantidadNum = Number(cantidad);
  if (!Number.isInteger(cantidadNum) || cantidadNum < 1 || cantidadNum > 1000) {
    errores.push('La cantidad debe ser un número entero entre 1 y 1000.');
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
      categoria: categoriaLimpia,
      titulo: tituloLimpio,
      titulo_busqueda: normalizarTextoBusqueda(tituloLimpio),
      autor: autorLimpio,
      edicion: edicionLimpia,
      cantidad_total: cantidadNum,
    },
  };
}

function validarCantidadMalEstado(cantidad) {
  if (cantidad === undefined || cantidad === null || cantidad === '') {
    return { valido: true, cantidad: 1 };
  }

  const num = Number(cantidad);
  if (!Number.isInteger(num) || num < 1) {
    return {
      valido: false,
      mensaje: 'La cantidad de ejemplares a pasar a mal estado debe ser un entero mayor o igual a 1.',
    };
  }

  return { valido: true, cantidad: num };
}

module.exports = {
  quitarTildes,
  limpiarTexto,
  normalizarTextoBusqueda,
  validarNuevoLibro,
  validarCantidadMalEstado,
};