const express = require('express');
const router = express.Router();
const librosController = require('../controllers/libros.controller');
const { verificarToken } = require('../middlewares/auth.middleware');

router.use(verificarToken);

// Buscador inteligente
router.get('/sugerencias', librosController.obtenerSugerencias);
router.get('/buscar', librosController.buscarLibros);

// Organización de libros por categoría
router.get('/categorias', librosController.listarCategorias);
router.get('/categoria/:categoria', librosController.listarLibrosPorCategoria);

// Gestión de inventario, estado y eliminación
router.post('/', librosController.crearLibro);
router.patch('/:id/mal-estado', librosController.pasarLibroAMalEstado);
router.patch('/:id/quitar-mal-estado', librosController.quitarLibroDeMalEstado);
router.delete('/:id', librosController.eliminarLibro);

module.exports = router;