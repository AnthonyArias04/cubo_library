const express = require('express');
const router = express.Router();
const prestamosController = require('../controllers/prestamos.controller');
const { verificarToken } = require('../middlewares/auth.middleware');

// Todas las rutas de préstamos requieren sesión activa
router.use(verificarToken);

// Listado mensual (con columna En tiempo / Fuera de tiempo) y registro de nuevo préstamo
router.get('/', prestamosController.listarPrestamosPorMes);
router.post('/', prestamosController.crearPrestamo);

// Registrar recepción / devolución del libro prestado
router.patch('/:id/devolver', prestamosController.registrarDevolucion);

// Listar reportes mensuales guardados en BD y descargar/ver el PDF del mes
router.get('/reportes', prestamosController.listarReportesPdf);
router.get('/reportes/:mes/pdf', prestamosController.descargarReportePdf);

module.exports = router;