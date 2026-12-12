const fs = require('fs');
const path = require('path');
const XLSX = require('xlsx');
const { poolBiblioteca } = require('../config/db');

function quitarTildes(texto) {
  return texto.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

function limpiarTexto(valor) {
  if (valor === null || valor === undefined) return '';
  return String(valor)
    .replace(/\r?\n+/g, ', ')
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizarCategoria(raw) {
  const texto = limpiarTexto(raw);
  if (!texto || texto.toLowerCase().startsWith('http')) return 'Sin Categoría';

  const norm = quitarTildes(texto).toLowerCase();

  if (norm.includes('ludica')) return 'Infantil Lúdica';
  if (norm.includes('infantil') && (norm.includes('7') || norm.includes('10'))) return 'Infantil 7-10 Años';
  if ((norm.includes('infantil') || norm.includes('juveni')) && norm.includes('11') && norm.includes('14')) {
    return 'Juvenil 11-14 Años';
  }
  if ((norm.includes('infantil') || norm.includes('juveni')) && (norm.includes('15') || norm.includes('17'))) {
    return 'Juvenil 15-17 Años';
  }
  if (norm.includes('juveni') && norm.includes('11-10')) return 'Juvenil 11-14 Años';
  if (['narrat', 'narrta', 'narrita', 'naarra'].some((k) => norm.includes(k))) return 'Narrativa';
  if (norm.includes('clasico')) return 'Clásico';
  if (norm.includes('cultura')) return 'Cultura y Patrimonio';
  if (norm.includes('salvador')) return 'Historia de El Salvador';
  if (norm.includes('biografia')) return 'Biografía e Historia';
  if (norm.includes('superacion')) return 'Superación';
  if (norm.includes('ciencia')) return 'Ciencia';
  if (norm.includes('literatura')) return 'Literatura';
  if (norm.includes('poesia')) return 'Poesía';
  if (norm.includes('social')) return 'Social';
  if (norm.includes('magica raiz')) return 'Sin Categoría';

  return texto;
}

async function ejecutarMigracion() {
  const rutaExcel = path.join(__dirname, '..', 'data', 'Inventario Libros .xlsx');
  const rutaJson = path.join(__dirname, '..', 'data', 'inventario_limpio.json');

  const workbook = XLSX.readFile(rutaExcel);
  const hoja = workbook.Sheets['Respuestas de formulario 1'];
  const filasCrudas = XLSX.utils.sheet_to_json(hoja, { defval: null });

  const librosLimpios = [];

  for (const fila of filasCrudas) {
    const titulo = limpiarTexto(fila['TITULO:']);
    if (!titulo) continue; // Ignora las 7 filas vacías del Excel

    const autor = limpiarTexto(fila['AUTOR/A:']) || 'Desconocido';
    const edicion = limpiarTexto(fila['EDICIÓN:']) || null;
    const categoria = normalizarCategoria(fila['CATEGORIA:']);
    const cantidadNum = parseInt(fila['CANTIDAD:'], 10);
    const cantidadTotal = Number.isInteger(cantidadNum) && cantidadNum > 0 ? cantidadNum : 1;

    librosLimpios.push({
      categoria,
      titulo,
      titulo_busqueda: quitarTildes(titulo).toLowerCase(),
      autor,
      edicion,
      cantidad_total: cantidadTotal,
    });
  }

  // 1. Guardar respaldo limpio en JSON
  fs.writeFileSync(rutaJson, JSON.stringify(librosLimpios, null, 2), 'utf8');
  console.log(`JSON generado: ${rutaJson} (${librosLimpios.length} registros)`);

  // 2. Insertar en PostgreSQL dentro de una transacción
  const client = await poolBiblioteca.connect();
  try {
    await client.query('BEGIN');

    // Evitar duplicar si se corre más de una vez en pruebas iniciales
    const { rows } = await client.query('SELECT COUNT(*)::int AS total FROM libros');
    if (rows[0].total > 0) {
      console.log(`La tabla libros ya tiene ${rows[0].total} registros. Migración cancelada para evitar duplicados.`);
      await client.query('ROLLBACK');
      return;
    }

    const insertSQL = `
      INSERT INTO libros (
        categoria, titulo, titulo_busqueda, autor, edicion,
        cantidad_total, cantidad_disponible, cantidad_prestada, cantidad_mal_estado
      )
      VALUES ($1, $2, $3, $4, $5, $6, $6, 0, 0)
    `;

    let totalEjemplares = 0;
    for (const libro of librosLimpios) {
      await client.query(insertSQL, [
        libro.categoria,
        libro.titulo,
        libro.titulo_busqueda,
        libro.autor,
        libro.edicion,
        libro.cantidad_total,
      ]);
      totalEjemplares += libro.cantidad_total;
    }

    await client.query('COMMIT');
    console.log(`Migración completada: ${librosLimpios.length} títulos y ${totalEjemplares} ejemplares cargados.`);
  } catch (error) {
    await client.query('ROLLBACK');
    console.error('Error durante la migración:', error);
  } finally {
    client.release();
    await poolBiblioteca.end();
  }
}

ejecutarMigracion();