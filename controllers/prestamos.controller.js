const { poolBiblioteca } = require('../config/db');
const {
  obtenerFechaHoyElSalvador,
  validarNuevoPrestamo,
  validarDevolucionPrestamo,
  validarMesAnio,
} = require('../utils/validarPrestamos');
const { actualizarPdfMensual, formatearTituloMes } = require('../utils/generadorPdfPrestamos');

// POST /api/prestamos -> Registra un préstamo y actualiza el reporte/PDF en PostgreSQL
async function crearPrestamo(req, res) {
  const validacion = validarNuevoPrestamo(req.body);
  if (!validacion.valido) {
    return res.status(400).json({
      error: validacion.mensaje,
      errores: validacion.errores,
    });
  }

  const {
    libro_id,
    nombre_usuario,
    direccion,
    telefono,
    dui,
    fecha_solicitud,
    fecha_entrega_estipulada,
    mes_anio,
  } = validacion.datos;

  const personaEntrego = req.user?.nombre || req.user?.correo || 'Empleado';
  const empleadoEntregoId = req.user?.empleado_id || req.user?.id || null;

  const client = await poolBiblioteca.connect();
  let prestamoCreado = null;
  let tituloLibro = '';

  try {
    await client.query('BEGIN');

    const { rows: librosRows } = await client.query(
      `SELECT id, titulo, cantidad_disponible, cantidad_prestada
       FROM libros
       WHERE id = $1
       FOR UPDATE`,
      [libro_id]
    );

    const libro = librosRows[0];
    if (!libro) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'El libro seleccionado no existe.' });
    }

    if (libro.cantidad_disponible < 1) {
      await client.query('ROLLBACK');
      return res.status(409).json({
        error: `No hay ejemplares disponibles de "${libro.titulo}" para prestar.`,
      });
    }

    tituloLibro = libro.titulo;

    await client.query(
      `UPDATE libros
       SET
         cantidad_disponible = cantidad_disponible - 1,
         cantidad_prestada = cantidad_prestada + 1,
         actualizado_en = NOW()
       WHERE id = $1`,
      [libro_id]
    );

    const { rows: prestamoRows } = await client.query(
      `INSERT INTO prestamos (
        libro_id,
        nombre_usuario,
        direccion,
        telefono,
        dui,
        fecha_solicitud,
        fecha_entrega_estipulada,
        persona_entrego,
        empleado_entrego_id,
        persona_recibio,
        estado_libro_recibido,
        estado_prestamo,
        mes_anio
      )
      VALUES ($1, $2, $3, $4, $5, $6::date, $7::date, $8, $9, NULL, NULL, 'ACTIVO', $10)
      RETURNING
        id,
        libro_id,
        nombre_usuario,
        direccion,
        telefono,
        dui,
        TO_CHAR(fecha_solicitud, 'YYYY-MM-DD') AS fecha_solicitud,
        TO_CHAR(fecha_entrega_estipulada, 'YYYY-MM-DD') AS fecha_entrega_estipulada,
        fecha_devolucion_real,
        persona_entrego,
        persona_recibio,
        estado_libro_recibido,
        estado_prestamo,
        mes_anio,
        creado_en`,
      [
        libro_id,
        nombre_usuario,
        direccion,
        telefono,
        dui,
        fecha_solicitud,
        fecha_entrega_estipulada,
        personaEntrego,
        empleadoEntregoId,
        mes_anio,
      ]
    );

    prestamoCreado = prestamoRows[0];
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    console.error('Error en crearPrestamo:', error);
    return res.status(500).json({ error: 'Error interno al registrar el préstamo.' });
  } finally {
    client.release();
  }

  let infoPdf = null;
  try {
    const generado = await actualizarPdfMensual(mes_anio);
    infoPdf = {
      mes_anio: generado.mes_anio,
      nombre_archivo: generado.nombre_archivo,
      total_prestamos: generado.total_prestamos,
    };
  } catch (pdfError) {
    console.error('Error al actualizar reporte PDF en PostgreSQL:', pdfError);
  }

  return res.status(201).json({
    mensaje: 'Préstamo registrado correctamente y reporte mensual guardado en base de datos.',
    prestamo: {
      ...prestamoCreado,
      nombre_libro: tituloLibro,
      estado_tiempo: 'En tiempo',
    },
    reporte_pdf: infoPdf,
  });
}

// GET /api/prestamos?mes=2026-12&estado=TODOS
async function listarPrestamosPorMes(req, res) {
  try {
    const mesActual = obtenerFechaHoyElSalvador().slice(0, 7);
    const mesConsulta = req.query.mes ? req.query.mes.trim() : mesActual;

    if (!validarMesAnio(mesConsulta)) {
      return res.status(400).json({ error: 'El parámetro "mes" debe tener formato YYYY-MM (ej. 2026-12).' });
    }

    const filtroEstado = (req.query.estado || 'TODOS').toUpperCase();
    const params = [mesConsulta];
    let filtroSql = '';

    if (filtroEstado === 'ACTIVO' || filtroEstado === 'DEVUELTO') {
      params.push(filtroEstado);
      filtroSql = `AND p.estado_prestamo = $2`;
    }

    const sql = `
      SELECT
        p.id,
        p.libro_id,
        l.titulo AS nombre_libro,
        l.categoria AS categoria_libro,
        p.nombre_usuario,
        p.direccion,
        p.telefono,
        p.dui,
        TO_CHAR(p.fecha_solicitud, 'YYYY-MM-DD') AS fecha_solicitud,
        TO_CHAR(p.fecha_entrega_estipulada, 'YYYY-MM-DD') AS fecha_entrega_estipulada,
        TO_CHAR(p.fecha_devolucion_real, 'YYYY-MM-DD') AS fecha_devolucion_real,
        p.persona_entrego,
        p.persona_recibio,
        p.estado_libro_recibido,
        p.estado_prestamo,
        p.mes_anio,
        CASE
          WHEN COALESCE(
            p.fecha_devolucion_real,
            (CURRENT_TIMESTAMP AT TIME ZONE 'America/El_Salvador')::date
          ) <= p.fecha_entrega_estipulada
          THEN 'En tiempo'
          ELSE 'Fuera de tiempo'
        END AS estado_tiempo,
        GREATEST(
          0,
          (
            COALESCE(
              p.fecha_devolucion_real,
              (CURRENT_TIMESTAMP AT TIME ZONE 'America/El_Salvador')::date
            ) - p.fecha_entrega_estipulada
          )::int
        ) AS dias_retraso
      FROM prestamos p
      INNER JOIN libros l ON p.libro_id = l.id
      WHERE p.mes_anio = $1
        ${filtroSql}
      ORDER BY p.fecha_solicitud DESC, p.id DESC
    `;

    const { rows } = await poolBiblioteca.query(sql, params);

    const { rows: mesesRows } = await poolBiblioteca.query(
      `SELECT DISTINCT mes_anio FROM prestamos ORDER BY mes_anio DESC`
    );
    const mesesSet = new Set([mesActual, ...mesesRows.map((r) => r.mes_anio)]);
    const mesesDisponibles = Array.from(mesesSet)
      .sort()
      .reverse()
      .map((m) => ({ mes_anio: m, etiqueta: formatearTituloMes(m) }));

    return res.json({
      mes_anio: mesConsulta,
      etiqueta_mes: formatearTituloMes(mesConsulta),
      resumen: {
        total: rows.length,
        activos: rows.filter((r) => r.estado_prestamo === 'ACTIVO').length,
        devueltos: rows.filter((r) => r.estado_prestamo === 'DEVUELTO').length,
        en_tiempo: rows.filter((r) => r.estado_tiempo === 'En tiempo').length,
        fuera_de_tiempo: rows.filter((r) => r.estado_tiempo === 'Fuera de tiempo').length,
      },
      meses_disponibles: mesesDisponibles,
      prestamos: rows,
    });
  } catch (error) {
    console.error('Error en listarPrestamosPorMes:', error);
    return res.status(500).json({ error: 'Error interno al obtener el listado de préstamos.' });
  }
}

// PATCH /api/prestamos/:id/devolver -> Registra devolución y actualiza reporte/PDF en PostgreSQL
async function registrarDevolucion(req, res) {
  const prestamoId = Number(req.params.id);
  if (!Number.isInteger(prestamoId) || prestamoId <= 0) {
    return res.status(400).json({ error: 'ID de préstamo inválido.' });
  }

  const validacion = validarDevolucionPrestamo(req.body);
  if (!validacion.valido) {
    return res.status(400).json({
      error: validacion.mensaje,
      errores: validacion.errores,
    });
  }

  const { estado_libro_recibido, fecha_devolucion_real, persona_recibio_custom } = validacion.datos;
  const personaRecibio = persona_recibio_custom || req.user?.nombre || req.user?.correo || 'Empleado';
  const empleadoRecibioId = req.user?.empleado_id || req.user?.id || null;

  const client = await poolBiblioteca.connect();
  let prestamoActualizado = null;

  try {
    await client.query('BEGIN');

    const { rows: prestamosRows } = await client.query(
      `SELECT id, libro_id, estado_prestamo, mes_anio,
              TO_CHAR(fecha_entrega_estipulada, 'YYYY-MM-DD') AS fecha_entrega_estipulada
       FROM prestamos
       WHERE id = $1
       FOR UPDATE`,
      [prestamoId]
    );

    const prestamo = prestamosRows[0];
    if (!prestamo) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Préstamo no encontrado.' });
    }

    if (prestamo.estado_prestamo === 'DEVUELTO') {
      await client.query('ROLLBACK');
      return res.status(409).json({ error: 'Este préstamo ya fue marcado como devuelto anteriormente.' });
    }

    const enMalEstado = estado_libro_recibido === 'Mal estado';
    await client.query(
      `UPDATE libros
       SET
         cantidad_prestada = GREATEST(0, cantidad_prestada - 1),
         cantidad_disponible = cantidad_disponible + $1,
         cantidad_mal_estado = cantidad_mal_estado + $2,
         actualizado_en = NOW()
       WHERE id = $3`,
      [enMalEstado ? 0 : 1, enMalEstado ? 1 : 0, prestamo.libro_id]
    );

    const { rows: actualizados } = await client.query(
      `UPDATE prestamos
       SET
         persona_recibio = $1,
         empleado_recibio_id = $2,
         estado_libro_recibido = $3,
         fecha_devolucion_real = $4::date,
         estado_prestamo = 'DEVUELTO',
         actualizado_en = NOW()
       WHERE id = $5
       RETURNING
         id,
         libro_id,
         nombre_usuario,
         direccion,
         telefono,
         dui,
         TO_CHAR(fecha_solicitud, 'YYYY-MM-DD') AS fecha_solicitud,
         TO_CHAR(fecha_entrega_estipulada, 'YYYY-MM-DD') AS fecha_entrega_estipulada,
         TO_CHAR(fecha_devolucion_real, 'YYYY-MM-DD') AS fecha_devolucion_real,
         persona_entrego,
         persona_recibio,
         estado_libro_recibido,
         estado_prestamo,
         mes_anio`,
      [personaRecibio, empleadoRecibioId, estado_libro_recibido, fecha_devolucion_real, prestamoId]
    );

    prestamoActualizado = actualizados[0];
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    console.error('Error en registrarDevolucion:', error);
    return res.status(500).json({ error: 'Error interno al registrar la devolución.' });
  } finally {
    client.release();
  }

  let infoPdf = null;
  try {
    const generado = await actualizarPdfMensual(prestamoActualizado.mes_anio);
    infoPdf = {
      mes_anio: generado.mes_anio,
      nombre_archivo: generado.nombre_archivo,
      total_prestamos: generado.total_prestamos,
    };
  } catch (pdfError) {
    console.error('Error al actualizar reporte PDF en PostgreSQL:', pdfError);
  }

  const estadoTiempo =
    prestamoActualizado.fecha_devolucion_real <= prestamoActualizado.fecha_entrega_estipulada
      ? 'En tiempo'
      : 'Fuera de tiempo';

  return res.json({
    mensaje: 'Devolución registrada y reporte PDF actualizado en base de datos.',
    prestamo: {
      ...prestamoActualizado,
      estado_tiempo: estadoTiempo,
    },
    reporte_pdf: infoPdf,
  });
}

// GET /api/prestamos/reportes -> Lista los reportes mensuales guardados en PostgreSQL
async function listarReportesPdf(_req, res) {
  try {
    const { rows } = await poolBiblioteca.query(
      `SELECT id, mes_anio, nombre_archivo, total_prestamos, datos_reporte, actualizado_en
       FROM reportes_mensuales
       ORDER BY mes_anio DESC`
    );

    const reportes = rows.map((r) => ({
      ...r,
      etiqueta_mes: formatearTituloMes(r.mes_anio),
    }));

    return res.json({ reportes });
  } catch (error) {
    console.error('Error en listarReportesPdf:', error);
    return res.status(500).json({ error: 'Error interno al obtener los reportes mensuales.' });
  }
}

// GET /api/prestamos/reportes/:mes/pdf -> Actualiza estado al día en BD y envía el PDF desde PostgreSQL
async function descargarReportePdf(req, res) {
  try {
    const mes = (req.params.mes || '').trim();
    if (!validarMesAnio(mes)) {
      return res.status(400).json({ error: 'Formato de mes inválido. Usa YYYY-MM.' });
    }

    const generado = await actualizarPdfMensual(mes);

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Length', generado.pdfBuffer.length);
    res.setHeader('Content-Disposition', `inline; filename="${generado.nombre_archivo}"`);
    return res.send(generado.pdfBuffer);
  } catch (error) {
    console.error('Error en descargarReportePdf:', error);
    return res.status(500).json({ error: 'Error interno al generar o descargar el PDF.' });
  }
}

module.exports = {
  crearPrestamo,
  listarPrestamosPorMes,
  registrarDevolucion,
  listarReportesPdf,
  descargarReportePdf,
};