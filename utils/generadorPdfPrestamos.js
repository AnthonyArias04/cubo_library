const PDFDocument = require('pdfkit');
const { poolBiblioteca } = require('../config/db');

const NOMBRES_MESES = [
  'Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio',
  'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre',
];

function formatearTituloMes(mesAnio) {
  const [anio, mes] = mesAnio.split('-');
  const nombreMes = NOMBRES_MESES[Number(mes) - 1] || mes;
  return `${nombreMes} ${anio}`;
}

function obtenerTimestampElSalvador() {
  return new Intl.DateTimeFormat('es-SV', {
    timeZone: 'America/El_Salvador',
    dateStyle: 'short',
    timeStyle: 'short',
  }).format(new Date());
}

async function obtenerPrestamosMesParaPdf(mesAnio) {
  const sql = `
    SELECT
      p.id,
      p.nombre_usuario,
      p.direccion,
      p.telefono,
      p.dui,
      l.titulo AS nombre_libro,
      TO_CHAR(p.fecha_solicitud, 'YYYY-MM-DD') AS fecha_solicitud,
      TO_CHAR(p.fecha_entrega_estipulada, 'YYYY-MM-DD') AS fecha_entrega_estipulada,
      TO_CHAR(p.fecha_devolucion_real, 'YYYY-MM-DD') AS fecha_devolucion_real,
      COALESCE(p.persona_entrego, '-') AS persona_entrego,
      COALESCE(p.persona_recibio, 'Pendiente') AS persona_recibio,
      COALESCE(p.estado_libro_recibido, 'Pendiente') AS estado_libro_recibido,
      p.estado_prestamo,
      CASE
        WHEN COALESCE(
          p.fecha_devolucion_real,
          (CURRENT_TIMESTAMP AT TIME ZONE 'America/El_Salvador')::date
        ) <= p.fecha_entrega_estipulada
        THEN 'En tiempo'
        ELSE 'Fuera de tiempo'
      END AS estado_tiempo
    FROM prestamos p
    INNER JOIN libros l ON p.libro_id = l.id
    WHERE p.mes_anio = $1
    ORDER BY p.fecha_solicitud ASC, p.id ASC
  `;

  const { rows } = await poolBiblioteca.query(sql, [mesAnio]);
  return rows;
}

function construirBufferPdf(mesAnio, prestamos) {
  const totalPrestamos = prestamos.length;
  const activos = prestamos.filter((p) => p.estado_prestamo === 'ACTIVO').length;
  const devueltos = prestamos.filter((p) => p.estado_prestamo === 'DEVUELTO').length;
  const enTiempo = prestamos.filter((p) => p.estado_tiempo === 'En tiempo').length;
  const fueraTiempo = prestamos.filter((p) => p.estado_tiempo === 'Fuera de tiempo').length;

  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: 'LETTER',
      layout: 'landscape',
      margin: 28,
      bufferPages: true,
    });

    const chunks = [];
    doc.on('data', (chunk) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    const pageWidth = doc.page.width - doc.page.margins.left - doc.page.margins.right;
    const startX = doc.page.margins.left;

    const columnas = [
      { key: 'num', label: '#', width: 22 },
      { key: 'nombre_usuario', label: 'Usuario', width: 82 },
      { key: 'dui', label: 'DUI', width: 58 },
      { key: 'telefono', label: 'Teléfono', width: 52 },
      { key: 'direccion', label: 'Dirección', width: 78 },
      { key: 'nombre_libro', label: 'Libro', width: 96 },
      { key: 'fecha_solicitud', label: 'Solicitud', width: 54 },
      { key: 'fecha_entrega_estipulada', label: 'Entrega Est.', width: 54 },
      { key: 'persona_entrego', label: 'Entregó', width: 62 },
      { key: 'persona_recibio', label: 'Recibió', width: 62 },
      { key: 'estado_libro_recibido', label: 'Est. Libro', width: 54 },
      { key: 'estado_tiempo', label: 'Estado Préstamo', width: 62 },
    ];

    function dibujarEncabezadoPagina() {
      doc
        .fillColor('#111827')
        .font('Helvetica-Bold')
        .fontSize(14)
        .text('SISTEMA DE BIBLIOTECA CUBO — CONTROL MENSUAL DE PRÉSTAMOS', startX, 24);

      doc
        .font('Helvetica')
        .fontSize(9)
        .fillColor('#374151')
        .text(
          `Mes del reporte: ${formatearTituloMes(mesAnio)} (${mesAnio})   |   Última actualización: ${obtenerTimestampElSalvador()}`,
          startX,
          42
        );

      doc
        .font('Helvetica-Bold')
        .fontSize(8.5)
        .fillColor('#1f2937')
        .text(
          `Total: ${totalPrestamos}   |   Activos: ${activos}   |   Devueltos: ${devueltos}   |   En tiempo: ${enTiempo}   |   Fuera de tiempo: ${fueraTiempo}`,
          startX,
          56
        );

      const headerY = 74;
      const headerH = 22;
      doc.rect(startX, headerY, pageWidth, headerH).fill('#1e3a8a');

      let cursorX = startX;
      doc.fillColor('#ffffff').font('Helvetica-Bold').fontSize(7);
      for (const col of columnas) {
        doc.text(col.label, cursorX + 3, headerY + 7, {
          width: col.width - 6,
          align: 'left',
          lineBreak: false,
        });
        cursorX += col.width;
      }

      return headerY + headerH;
    }

    let y = dibujarEncabezadoPagina();

    if (prestamos.length === 0) {
      doc
        .fillColor('#6b7280')
        .font('Helvetica')
        .fontSize(10)
        .text('No hay préstamos registrados en este mes.', startX, y + 18);
    } else {
      prestamos.forEach((p, idx) => {
        const fila = { ...p, num: String(idx + 1) };

        doc.font('Helvetica').fontSize(6.8);
        let maxAlturaTexto = 14;
        for (const col of columnas) {
          const texto = String(fila[col.key] ?? '');
          const h = doc.heightOfString(texto, { width: col.width - 6 });
          if (h > maxAlturaTexto) maxAlturaTexto = h;
        }
        const rowHeight = Math.max(20, Math.ceil(maxAlturaTexto) + 8);

        if (y + rowHeight > doc.page.height - 36) {
          doc.addPage();
          y = dibujarEncabezadoPagina();
        }

        if (idx % 2 === 1) {
          doc.rect(startX, y, pageWidth, rowHeight).fill('#f3f4f6');
        }

        doc
          .strokeColor('#d1d5db')
          .lineWidth(0.5)
          .moveTo(startX, y + rowHeight)
          .lineTo(startX + pageWidth, y + rowHeight)
          .stroke();

        let cursorX = startX;
        for (const col of columnas) {
          const valor = String(fila[col.key] ?? '');

          if (col.key === 'estado_tiempo') {
            const esATiempo = valor === 'En tiempo';
            doc
              .font('Helvetica-Bold')
              .fillColor(esATiempo ? '#065f46' : '#991b1b');
          } else {
            doc.font('Helvetica').fillColor('#111827');
          }

          doc.fontSize(6.8).text(valor, cursorX + 3, y + 4, {
            width: col.width - 6,
            align: 'left',
          });
          cursorX += col.width;
        }

        y += rowHeight;
      });
    }

    const rango = doc.bufferedPageRange();
    for (let i = 0; i < rango.count; i++) {
      doc.switchToPage(i);
      doc
        .font('Helvetica')
        .fontSize(8)
        .fillColor('#6b7280')
        .text(
          `Página ${i + 1} de ${rango.count} — Biblioteca CUBO San Luis Talpa`,
          startX,
          doc.page.height - 22,
          { width: pageWidth, align: 'right' }
        );
    }

    doc.end();
  });
}

async function actualizarPdfMensual(mesAnio) {
  const prestamos = await obtenerPrestamosMesParaPdf(mesAnio);
  const pdfBuffer = await construirBufferPdf(mesAnio, prestamos);
  const nombreArchivo = `prestamos_${mesAnio}.pdf`;
  const totalPrestamos = prestamos.length;

  await poolBiblioteca.query(
    `
    INSERT INTO reportes_mensuales (
      mes_anio,
      nombre_archivo,
      total_prestamos,
      datos_reporte,
      archivo_pdf,
      actualizado_en
    )
    VALUES ($1, $2, $3, $4::jsonb, $5, NOW())
    ON CONFLICT (mes_anio)
    DO UPDATE SET
      nombre_archivo = EXCLUDED.nombre_archivo,
      total_prestamos = EXCLUDED.total_prestamos,
      datos_reporte = EXCLUDED.datos_reporte,
      archivo_pdf = EXCLUDED.archivo_pdf,
      actualizado_en = NOW()
    `,
    [mesAnio, nombreArchivo, totalPrestamos, JSON.stringify(prestamos), pdfBuffer]
  );

  return {
    mes_anio: mesAnio,
    nombre_archivo: nombreArchivo,
    total_prestamos: totalPrestamos,
    pdfBuffer,
  };
}

module.exports = {
  actualizarPdfMensual,
  formatearTituloMes,
};