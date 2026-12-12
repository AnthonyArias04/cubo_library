const express = require('express');
const router = express.Router();
const authController = require('../controllers/auth.controller');
const { verificarToken } = require('../middlewares/auth.middleware');

router.post('/login', authController.login);
router.post('/verify-otp', authController.verificarOtp);
router.post('/forgot-password', authController.solicitarRecuperacion);
router.post('/reset-password', authController.restablecerPassword);
router.get('/me', verificarToken, authController.obtenerPerfil);

module.exports = router;