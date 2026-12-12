const { poolBiblioteca } = require('../config/db');
const {
  normalizarTextoBusqueda,
  validarNuevoLibro,
  validarCantidadMalEstado,
} = require('../utils/validarLibro');

// Agrega etiquetas claras de estado sin perder el desglose por ejemplares
function formatearEstadoLibro(libro) {
  let estadoPrincipal = 'En mal estado';
  if (libro.cantidad_disponible > 0) {
    estadoPrincipal = 'Disponible';
  } else if (libro.cantidad_prestada > 0) {
    estadoPrincipal = 'Prestado';
  }

  const desgloseEstados = [];
  if (libro.cantidad_disponible > 0) {
    desgloseEstados.push(`Disponible (${libro.cantidad_disponible})`);
  }
  if (libro.cantidad_prestada > 0) {
    desgloseEstados.push(`Prestado (${libro.cantidad_prestada})`);
  }
  if (libro.cantidad_mal_estado > 0) {
    desgloseEstados.push(`En mal estado (${libro.cantidad_mal_estado})`);
  }

  return {
    ...libro,
    estado_principal: estadoPrincipal,
    desglose_estados: desgloseEstados,
  };
}

// GET /api/libros/sugerencias?q=matild
// Autocompletado ligero mientras el usuario escribe en el buscador
async function obtenerSugerencias(req, res) {
  try {
    const consulta = normalizarTextoBusqueda(req.query.q || '');
    if (consulta.length < 2) {
      return res.json({ sugerencias: [] });
    }

    const sql = `
      SELECT
        id,
        titulo,
        autor,
        categoria,
        cantidad_disponible,
        cantidad_prestada,
        cantidad_mal_estado,
        similarity(titulo_busqueda, $1::text) AS similitud
      FROM libros
      WHERE titulo_busqueda ILIKE '%' || $1::text || '%'
         OR similarity(titulo_busqueda, $1::text) >= 0.2
      ORDER BY
        CASE
          WHEN titulo_busqueda = $1::text THEN 1
          WHEN titulo_busqueda LIKE $1::text || '%' THEN 2
          WHEN titulo_busqueda ILIKE '%' || $1::text || '%' THEN 3
          ELSE 4
        END,
        similitud DESC,
        titulo ASC
      LIMIT 8
    `;

    const { rows } = await poolBiblioteca.query(sql, [consulta]);
    const sugerencias = rows.map(formatearEstadoLibro);

    return res.json({ sugerencias });
  } catch (error) {
    console.error('Error en obtenerSugerencias:', error);
    return res.status(500).json({ error: 'Error interno al buscar sugerencias.' });
  }
}

// GET /api/libros/buscar?q=matilda
// Búsqueda completa por título o similitud (barra superior y sección mal estado)
async function buscarLibros(req, res) {
  try {
    const consulta = normalizarTextoBusqueda(req.query.q || '');
    if (!consulta) {
      return res.status(400).json({ error: 'Ingresa un nombre o palabra para buscar.' });
    }

    const sql = `
      SELECT
        id,
        categoria,
        titulo,
        autor,
        edicion,
        cantidad_total,
        cantidad_disponible,
        cantidad_prestada,
        cantidad_mal_estado,
        ROUND(similarity(titulo_busqueda, $1::text)::numeric, 3) AS similitud
      FROM libros
      WHERE titulo_busqueda ILIKE '%' || $1::text || '%'
         OR LOWER(autor) ILIKE '%' || $1::text || '%'
         OR similarity(titulo_busqueda, $1::text) >= 0.2
      ORDER BY
        CASE
          WHEN titulo_busqueda = $1::text THEN 1
          WHEN titulo_busqueda LIKE $1::text || '%' THEN 2
          WHEN titulo_busqueda ILIKE '%' || $1::text || '%' THEN 3
          ELSE 4
        END,
        similitud DESC,
        titulo ASC
      LIMIT 30
    `;

    const { rows } = await poolBiblioteca.query(sql, [consulta]);
    const resultados = rows.map(formatearEstadoLibro);

    return res.json({
      total: resultados.length,
      libros: resultados,
    });
  } catch (error) {
    console.error('Error en buscarLibros:', error);
    return res.status(500).json({ error: 'Error interno al buscar libros.' });
  }
}

// GET /api/libros/categorias
// Devuelve las categorías con sus estadísticas para las cards del frontend
async function listarCategorias(_req, res) {
  try {
    const sql = `
      SELECT
        categoria,
        COUNT(*)::int AS total_titulos,
        COALESCE(SUM(cantidad_total), 0)::int AS total_ejemplares,
        COALESCE(SUM(cantidad_disponible), 0)::int AS disponibles,
        COALESCE(SUM(cantidad_prestada), 0)::int AS prestados,
        COALESCE(SUM(cantidad_mal_estado), 0)::int AS en_mal_estado
      FROM libros
      GROUP BY categoria
      ORDER BY categoria ASC
    `;

    const { rows } = await poolBiblioteca.query(sql);

    return res.json({
      total_categorias: rows.length,
      categorias: rows,
    });
  } catch (error) {
    console.error('Error en listarCategorias:', error);
    return res.status(500).json({ error: 'Error interno al obtener las categorías.' });
  }
}

// GET /api/libros/categoria/:categoria
// Devuelve los libros de una categoría específica (lista general y 3 columnas por estado)
async function listarLibrosPorCategoria(req, res) {
  try {
    const categoriaParam = (req.params.categoria || '').trim();
    if (!categoriaParam) {
      return res.status(400).json({ error: 'Debes indicar una categoría.' });
    }

    const sql = `
      SELECT
        id,
        categoria,
        titulo,
        autor,
        edicion,
        cantidad_total,
        cantidad_disponible,
        cantidad_prestada,
        cantidad_mal_estado,
        creado_en,
        actualizado_en
      FROM libros
      WHERE LOWER(TRIM(categoria)) = LOWER(TRIM($1))
      ORDER BY titulo ASC
    `;

    const { rows } = await poolBiblioteca.query(sql, [categoriaParam]);

    if (rows.length === 0) {
      return res.status(404).json({ error: `No se encontraron libros en la categoría "${categoriaParam}".` });
    }

    const librosFormateados = rows.map(formatearEstadoLibro);

    const disponibles = librosFormateados.filter((l) => l.cantidad_disponible > 0);
    const prestados = librosFormateados.filter((l) => l.cantidad_prestada > 0);
    const enMalEstado = librosFormateados.filter((l) => l.cantidad_mal_estado > 0);

    return res.json({
      categoria: rows[0].categoria,
      resumen: {
        total_titulos: rows.length,
        total_ejemplares: rows.reduce((acc, l) => acc + l.cantidad_total, 0),
        ejemplares_disponibles: rows.reduce((acc, l) => acc + l.cantidad_disponible, 0),
        ejemplares_prestados: rows.reduce((acc, l) => acc + l.cantidad_prestada, 0),
        ejemplares_mal_estado: rows.reduce((acc, l) => acc + l.cantidad_mal_estado, 0),
      },
      todos: librosFormateados,
      columnas: {
        disponibles,
        prestados,
        en_mal_estado: enMalEstado,
      },
    });
  } catch (error) {
    console.error('Error en listarLibrosPorCategoria:', error);
    return res.status(500).json({ error: 'Error interno al listar los libros de la categoría.' });
  }
}

// POST /api/libros
// Agrega un libro nuevo calculando titulo_busqueda automáticamente
async function crearLibro(req, res) {
  try {
    const validacion = validarNuevoLibro(req.body);
    if (!validacion.valido) {
      return res.status(400).json({
        error: validacion.mensaje,
        errores: validacion.errores,
      });
    }

    const { categoria, titulo, titulo_busqueda, autor, edicion, cantidad_total } = validacion.datos;

    const sql = `
      INSERT INTO libros (
        categoria,
        titulo,
        titulo_busqueda,
        autor,
        edicion,
        cantidad_total,
        cantidad_disponible,
        cantidad_prestada,
        cantidad_mal_estado
      )
      VALUES ($1, $2, $3, $4, $5, $6, $6, 0, 0)
      RETURNING
        id,
        categoria,
        titulo,
        titulo_busqueda,
        autor,
        edicion,
        cantidad_total,
        cantidad_disponible,
        cantidad_prestada,
        cantidad_mal_estado,
        creado_en
    `;

    const { rows } = await poolBiblioteca.query(sql, [
      categoria,
      titulo,
      titulo_busqueda,
      autor,
      edicion,
      cantidad_total,
    ]);

    return res.status(201).json({
      mensaje: 'Libro agregado correctamente al inventario.',
      libro: formatearEstadoLibro(rows[0]),
    });
  } catch (error) {
    console.error('Error en crearLibro:', error);
    return res.status(500).json({ error: 'Error interno al registrar el libro.' });
  }
}

// PATCH /api/libros/:id/mal-estado
// Pasa 1 (o la cantidad indicada) ejemplar disponible a mal estado
async function pasarLibroAMalEstado(req, res) {
  const libroId = Number(req.params.id);
  if (!Number.isInteger(libroId) || libroId <= 0) {
    return res.status(400).json({ error: 'ID de libro inválido.' });
  }

  const checkCantidad = validarCantidadMalEstado(req.body?.cantidad);
  if (!checkCantidad.valido) {
    return res.status(400).json({ error: checkCantidad.mensaje });
  }

  const cantidadMover = checkCantidad.cantidad;
  const client = await poolBiblioteca.connect();

  try {
    await client.query('BEGIN');

    const { rows } = await client.query(
      `SELECT id, titulo, cantidad_total, cantidad_disponible, cantidad_prestada, cantidad_mal_estado
       FROM libros
       WHERE id = $1
       FOR UPDATE`,
      [libroId]
    );

    const libro = rows[0];
    if (!libro) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Libro no encontrado.' });
    }

    if (libro.cantidad_disponible < cantidadMover) {
      await client.query('ROLLBACK');
      return res.status(409).json({
        error: `No hay suficientes ejemplares disponibles. Disponibles actualmente: ${libro.cantidad_disponible}.`,
      });
    }

    const { rows: actualizados } = await client.query(
      `UPDATE libros
       SET
         cantidad_disponible = cantidad_disponible - $1,
         cantidad_mal_estado = cantidad_mal_estado + $1,
         actualizado_en = NOW()
       WHERE id = $2
       RETURNING
         id,
         categoria,
         titulo,
         autor,
         edicion,
         cantidad_total,
         cantidad_disponible,
         cantidad_prestada,
         cantidad_mal_estado,
         actualizado_en`,
      [cantidadMover, libroId]
    );

    await client.query('COMMIT');

    return res.json({
      mensaje: `Se pasó ${cantidadMover} ejemplar(es) de "${libro.titulo}" a mal estado.`,
      libro: formatearEstadoLibro(actualizados[0]),
    });
  } catch (error) {
    await client.query('ROLLBACK');
    console.error('Error en pasarLibroAMalEstado:', error);
    return res.status(500).json({ error: 'Error interno al actualizar el estado del libro.' });
  } finally {
    client.release();
  }
}

// PATCH /api/libros/:id/quitar-mal-estado
// Revierte 1 (o la cantidad indicada) ejemplar en mal estado hacia disponibles
async function quitarLibroDeMalEstado(req, res) {
  const libroId = Number(req.params.id);
  if (!Number.isInteger(libroId) || libroId <= 0) {
    return res.status(400).json({ error: 'ID de libro inválido.' });
  }

  const checkCantidad = validarCantidadMalEstado(req.body?.cantidad);
  if (!checkCantidad.valido) {
    return res.status(400).json({ error: checkCantidad.mensaje });
  }

  const cantidadMover = checkCantidad.cantidad;
  const client = await poolBiblioteca.connect();

  try {
    await client.query('BEGIN');

    const { rows } = await client.query(
      `SELECT id, titulo, cantidad_total, cantidad_disponible, cantidad_prestada, cantidad_mal_estado
       FROM libros
       WHERE id = $1
       FOR UPDATE`,
      [libroId]
    );

    const libro = rows[0];
    if (!libro) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Libro no encontrado.' });
    }

    if (libro.cantidad_mal_estado < cantidadMover) {
      await client.query('ROLLBACK');
      return res.status(409).json({
        error: `No hay suficientes ejemplares en mal estado. En mal estado actualmente: ${libro.cantidad_mal_estado}.`,
      });
    }

    const { rows: actualizados } = await client.query(
      `UPDATE libros
       SET
         cantidad_mal_estado = cantidad_mal_estado - $1,
         cantidad_disponible = cantidad_disponible + $1,
         actualizado_en = NOW()
       WHERE id = $2
       RETURNING
         id,
         categoria,
         titulo,
         autor,
         edicion,
         cantidad_total,
         cantidad_disponible,
         cantidad_prestada,
         cantidad_mal_estado,
         actualizado_en`,
      [cantidadMover, libroId]
    );

    await client.query('COMMIT');

    return res.json({
      mensaje: `Se restauró ${cantidadMover} ejemplar(es) de "${libro.titulo}" a disponibles.`,
      libro: formatearEstadoLibro(actualizados[0]),
    });
  } catch (error) {
    await client.query('ROLLBACK');
    console.error('Error en quitarLibroDeMalEstado:', error);
    return res.status(500).json({ error: 'Error interno al restaurar el estado del libro.' });
  } finally {
    client.release();
  }
}

// DELETE /api/libros/:id
// Elimina un libro de la base de datos si no tiene préstamos activos ni historial
async function eliminarLibro(req, res) {
  const libroId = Number(req.params.id);
  if (!Number.isInteger(libroId) || libroId <= 0) {
    return res.status(400).json({ error: 'ID de libro inválido.' });
  }

  const client = await poolBiblioteca.connect();

  try {
    await client.query('BEGIN');

    const { rows } = await client.query(
      `SELECT id, titulo, cantidad_prestada
       FROM libros
       WHERE id = $1
       FOR UPDATE`,
      [libroId]
    );

    const libro = rows[0];
    if (!libro) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Libro no encontrado.' });
    }

    if (libro.cantidad_prestada > 0) {
      await client.query('ROLLBACK');
      return res.status(409).json({
        error: `No se puede eliminar "${libro.titulo}" porque tiene ${libro.cantidad_prestada} ejemplar(es) actualmente prestado(s).`,
      });
    }

    const { rows: historial } = await client.query(
      `SELECT 1 FROM prestamos WHERE libro_id = $1 LIMIT 1`,
      [libroId]
    );

    if (historial.length > 0) {
      await client.query('ROLLBACK');
      return res.status(409).json({
        error: `No se puede eliminar "${libro.titulo}" porque aparece en el historial de préstamos mensuales.`,
      });
    }

    await client.query(`DELETE FROM libros WHERE id = $1`, [libroId]);
    await client.query('COMMIT');

    return res.json({
      mensaje: `El libro "${libro.titulo}" fue eliminado permanentemente de la base de datos.`,
    });
  } catch (error) {
    await client.query('ROLLBACK');
    console.error('Error en eliminarLibro:', error);
    return res.status(500).json({ error: 'Error interno al eliminar el libro.' });
  } finally {
    client.release();
  }
}

module.exports = {
  obtenerSugerencias,
  buscarLibros,
  listarCategorias,
  listarLibrosPorCategoria,
  crearLibro,
  pasarLibroAMalEstado,
  quitarLibroDeMalEstado,
  eliminarLibro,
};