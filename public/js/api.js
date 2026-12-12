const STORAGE_TOKEN = 'biblio_cubo_token';
const STORAGE_USER = 'biblio_cubo_usuario';
const KEEP_ALIVE_MS = 8 * 60 * 1000; // 8 minutos para evitar que Render duerma la app mientras está abierta

let timerCierreSesion = null;
let timerRelojVisual = null;
let timerKeepAlive = null;
let callbackAlSalir = null;

function setOnLogout(fn) {
  callbackAlSalir = fn;
}

function getToken() {
  return localStorage.getItem(STORAGE_TOKEN) || '';
}

function getUsuario() {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_USER) || 'null');
  } catch {
    return null;
  }
}

function guardarSesion(token, usuario) {
  localStorage.setItem(STORAGE_TOKEN, token);
  localStorage.setItem(STORAGE_USER, JSON.stringify(usuario));
  iniciarControlSesion2Horas();
}

function cerrarSesion(mensaje = '') {
  if (timerCierreSesion) clearTimeout(timerCierreSesion);
  if (timerRelojVisual) clearInterval(timerRelojVisual);
  if (timerKeepAlive) clearInterval(timerKeepAlive);
  timerCierreSesion = null;
  timerRelojVisual = null;
  timerKeepAlive = null;

  localStorage.removeItem(STORAGE_TOKEN);
  localStorage.removeItem(STORAGE_USER);

  if (typeof callbackAlSalir === 'function') {
    callbackAlSalir(mensaje);
  }
}

function leerExpiracionTokenMs(token) {
  try {
    const parte = token.split('.')[1];
    if (!parte) return null;
    const base64 = parte.replace(/-/g, '+').replace(/_/g, '/');
    const payload = JSON.parse(atob(base64));
    return payload.exp ? payload.exp * 1000 : null;
  } catch {
    return null;
  }
}

function formatearTiempoRestante(ms) {
  const totalSeg = Math.max(0, Math.floor(ms / 1000));
  const h = String(Math.floor(totalSeg / 3600)).padStart(2, '0');
  const m = String(Math.floor((totalSeg % 3600) / 60)).padStart(2, '0');
  const s = String(totalSeg % 60).padStart(2, '0');
  return `${h}:${m}:${s}`;
}

function iniciarControlSesion2Horas() {
  if (timerCierreSesion) clearTimeout(timerCierreSesion);
  if (timerRelojVisual) clearInterval(timerRelojVisual);
  if (timerKeepAlive) clearInterval(timerKeepAlive);

  const token = getToken();
  const usuario = getUsuario();
  if (!token || !usuario) return false;

  const expiraMs = leerExpiracionTokenMs(token);

  // Si el token no tiene expiración o ya pasaron las 2 horas, cierra sesión de inmediato
  if (!expiraMs || Date.now() >= expiraMs) {
    cerrarSesion('Tu sesión de 2 horas ha expirado. Inicia sesión nuevamente.');
    return false;
  }

  const restanteMs = expiraMs - Date.now();

  // 1. Temporizador exacto para cerrar sesión a las 2 horas
  timerCierreSesion = setTimeout(() => {
    cerrarSesion('Tu sesión de 2 horas ha expirado. Inicia sesión nuevamente.');
  }, restanteMs);

  // 2. Actualización del contador visible en la barra superior
  const actualizarReloj = () => {
    const queda = expiraMs - Date.now();
    if (queda <= 0) {
      cerrarSesion('Tu sesión de 2 horas ha expirado. Inicia sesión nuevamente.');
      return;
    }
    const lbl = document.getElementById('lbl-tiempo-sesion');
    if (lbl) lbl.textContent = `⏳ ${formatearTiempoRestante(queda)}`;
  };
  actualizarReloj();
  timerRelojVisual = setInterval(actualizarReloj, 1000);

  // 3. Keep-alive cada 8 minutos mientras la sesión siga vigente
  timerKeepAlive = setInterval(() => {
    if (Date.now() >= expiraMs) {
      cerrarSesion('Tu sesión de 2 horas ha expirado. Inicia sesión nuevamente.');
      return;
    }
    fetch('/api/health', { cache: 'no-store' }).catch(() => {});
  }, KEEP_ALIVE_MS);

  return true;
}

async function apiFetch(url, options = {}) {
  const token = getToken();
  const headers = {
    ...(options.body ? { 'Content-Type': 'application/json' } : {}),
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...(options.headers || {}),
  };

  const response = await fetch(url, {
    ...options,
    headers,
    cache: 'no-store',
  });

  if (response.status === 401 || response.status === 403) {
    cerrarSesion('Tu sesión ha expirado. Inicia sesión nuevamente.');
    throw new Error('Sesión expirada');
  }

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const err = new Error(data.error || 'Error en la operación.');
    err.detalles = data.errores || [];
    throw err;
  }

  return data;
}

async function abrirPdfMensual(mesAnio) {
  const token = getToken();
  const response = await fetch(`/api/prestamos/reportes/${encodeURIComponent(mesAnio)}/pdf`, {
    headers: { Authorization: `Bearer ${token}` },
    cache: 'no-store',
  });

  if (response.status === 401 || response.status === 403) {
    cerrarSesion('Tu sesión ha expirado. Inicia sesión nuevamente.');
    return;
  }

  if (!response.ok) {
    const err = await response.json().catch(() => ({}));
    throw new Error(err.error || 'No se pudo generar el PDF del mes.');
  }

  const blob = await response.blob();
  const url = URL.createObjectURL(blob);
  window.open(url, '_blank');
}

window.BiblioAPI = {
  setOnLogout,
  getUsuario,
  guardarSesion,
  cerrarSesion,
  iniciarControlSesion2Horas,
  apiFetch,
  abrirPdfMensual,
};