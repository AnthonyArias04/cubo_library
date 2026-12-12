const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '.env') });

const express = require('express');
const cors = require('cors');
const { probarConexiones } = require('./config/db');
const authRoutes = require('./routes/auth.routes');
const librosRoutes = require('./routes/libros.routes');
const prestamosRoutes = require('./routes/prestamos.routes');

const app = express();
const PORT = process.env.PORT || 3001;

app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

// Rutas
app.use('/api/auth', authRoutes);
app.use('/api/libros', librosRoutes);
app.use('/api/prestamos', prestamosRoutes);



// Ruta healthcheck sin caché
app.get('/api/health', (_req, res) => {
  res.set('Cache-Control', 'no-store');
  res.json({ ok: true, timestamp: Date.now() });
});

async function iniciarServidor() {
  try {
    await probarConexiones();
    app.listen(PORT, () => {
      console.log(`Servidor de Biblioteca corriendo en http://localhost:${PORT}`);
    });
  } catch (error) {
    console.error('No se pudo conectar a las bases de datos:', error);
    process.exit(1);
  }
}

iniciarServidor();