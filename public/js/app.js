(() => {
  const {
    setOnLogout,
    getUsuario,
    guardarSesion,
    cerrarSesion,
    iniciarControlSesion2Horas,
    apiFetch,
    abrirPdfMensual,
  } = window.BiblioAPI;

  let correoActual = '';
  let timerSugGlobal = null;
  let timerSugPrestamo = null;
  let libroMalEstadoActivo = null;
  let libroEliminarActivo = null;
  let categoriaAbiertaActual = null;
  let prestamoDevolucionId = null;

  // --- UTILIDADES ---
  function esc(val) {
    if (val === null || val === undefined) return '';
    return String(val)
      .replace(/&/g, '&')
      .replace(/</g, '<')
      .replace(/>/g, '>')
      .replace(/"/g, '"')
      .replace(/'/g, '\x26#39;');
  }

  function quitarTildes(texto) {
    return String(texto || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  }

  function fechaHoyISO() {
    const partes = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/El_Salvador',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(new Date());
    const y = partes.find((p) => p.type === 'year').value;
    const m = partes.find((p) => p.type === 'month').value;
    const d = partes.find((p) => p.type === 'day').value;
    return `${y}-${m}-${d}`;
  }

  function mostrarAlerta(id, mensaje, tipo = 'error', detalles = []) {
    const el = document.getElementById(id);
    if (!el) return;
    el.className = `alert ${tipo === 'success' ? 'alert-success' : 'alert-error'}`;
    let html = `<strong>${esc(mensaje)}</strong>`;
    if (detalles.length > 0) {
      html += '<ul style="margin:6px 0 0 18px;">' + detalles.map((d) => `<li>${esc(d)}</li>`).join('') + '</ul>';
    }
    el.innerHTML = html;
    el.classList.remove('hidden');
  }

  function limpiarAlertas() {
    document.querySelectorAll('.alert').forEach((el) => {
      el.classList.add('hidden');
      el.innerHTML = '';
    });
  }

  function badgeEstadoLibro(libro) {
    if (libro.cantidad_disponible > 0) {
      return `<span class="badge badge-success">Disponible (${libro.cantidad_disponible})</span>`;
    }
    if (libro.cantidad_prestada > 0) {
      return `<span class="badge badge-warning">Prestado (${libro.cantidad_prestada})</span>`;
    }
    return `<span class="badge badge-danger">En mal estado (${libro.cantidad_mal_estado})</span>`;
  }

  // --- REFERENCIAS PRINCIPALES DE VISTAS ---
  const viewAuth = document.getElementById('view-auth');
  const viewApp = document.getElementById('view-app');
  const secHome = document.getElementById('sec-home');
  const secPrestamos = document.getElementById('sec-prestamos');
  const secOrganizacion = document.getElementById('sec-organizacion');

  const formLogin = document.getElementById('form-login');
  const formOtp = document.getElementById('form-otp');
  const formForgot1 = document.getElementById('form-forgot-1');
  const formForgot2 = document.getElementById('form-forgot-2');

  function mostrarFormAuth(formActivo) {
    limpiarAlertas();
    [formLogin, formOtp, formForgot1, formForgot2].forEach((f) => f.classList.add('hidden'));
    formActivo.classList.remove('hidden');
  }

  setOnLogout((mensaje) => {
    viewApp.classList.add('hidden');
    viewAuth.classList.remove('hidden');
    mostrarFormAuth(formLogin);
    if (mensaje) mostrarAlerta('err-login', mensaje, 'error');
  });

  function abrirSalaBiblioteca() {
    const u = getUsuario();
    if (!u) return;

    viewAuth.classList.add('hidden');
    viewApp.classList.remove('hidden');

    document.getElementById('lbl-usuario-nombre').textContent = u.nombre || u.correo;
    document.getElementById('lbl-usuario-rol').textContent = u.rol || 'PERSONAL';
    document.getElementById('prestamo-entrego').value = u.nombre || u.correo;
    document.getElementById('prestamo-fecha-solicitud').value = fechaHoyISO();

    navegarA('home');
  }

  document.getElementById('btn-ir-forgot').addEventListener('click', () => mostrarFormAuth(formForgot1));
  document.querySelectorAll('.btn-volver-login').forEach((btn) =>
    btn.addEventListener('click', () => mostrarFormAuth(formLogin))
  );

  formLogin.addEventListener('submit', async (e) => {
    e.preventDefault();
    limpiarAlertas();
    const btn = document.getElementById('btn-login');
    btn.disabled = true;
    btn.textContent = 'Validando...';

    correoActual = document.getElementById('login-correo').value.trim();
    const password = document.getElementById('login-password').value;

    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ correo: correoActual, password }),
      });
      const data = await res.json();

      if (!res.ok) {
        mostrarAlerta('err-login', data.error || 'Credenciales incorrectas.');
        return;
      }

      document.getElementById('lbl-otp-correo').textContent = correoActual;
      document.getElementById('otp-codigo').value = '';
      mostrarFormAuth(formOtp);
    } catch {
      mostrarAlerta('err-login', 'No se pudo conectar con el servidor.');
    } finally {
      btn.disabled = false;
      btn.textContent = 'Solicitar Código de Entrada';
    }
  });

  formOtp.addEventListener('submit', async (e) => {
    e.preventDefault();
    limpiarAlertas();
    const btn = document.getElementById('btn-verify-otp');
    btn.disabled = true;
    btn.textContent = 'Verificando...';

    const codigo = document.getElementById('otp-codigo').value.trim();

    try {
      const res = await fetch('/api/auth/verify-otp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ correo: correoActual, codigo }),
      });
      const data = await res.json();

      if (!res.ok) {
        mostrarAlerta('err-otp', data.error || 'Código incorrecto.');
        return;
      }

      guardarSesion(data.token, data.usuario);
      formLogin.reset();
      formOtp.reset();
      abrirSalaBiblioteca();
    } catch {
      mostrarAlerta('err-otp', 'Error de conexión.');
    } finally {
      btn.disabled = false;
      btn.textContent = 'Entrar a la Biblioteca';
    }
  });

  formForgot1.addEventListener('submit', async (e) => {
    e.preventDefault();
    limpiarAlertas();
    const btn = document.getElementById('btn-forgot-1');
    btn.disabled = true;
    btn.textContent = 'Enviando...';

    correoActual = document.getElementById('forgot-correo').value.trim();

    try {
      const res = await fetch('/api/auth/forgot-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ correo: correoActual }),
      });
      const data = await res.json();

      if (!res.ok) {
        mostrarAlerta('err-forgot-1', data.error || 'Error al solicitar código.');
        return;
      }

      mostrarFormAuth(formForgot2);
    } catch {
      mostrarAlerta('err-forgot-1', 'Error de conexión.');
    } finally {
      btn.disabled = false;
      btn.textContent = 'Enviar Código';
    }
  });

  formForgot2.addEventListener('submit', async (e) => {
    e.preventDefault();
    limpiarAlertas();
    const btn = document.getElementById('btn-forgot-2');
    btn.disabled = true;
    btn.textContent = 'Actualizando...';

    const codigo = document.getElementById('forgot-codigo').value.trim();
    const nuevaPassword = document.getElementById('forgot-pass-1').value;
    const confirmarPassword = document.getElementById('forgot-pass-2').value;

    try {
      const res = await fetch('/api/auth/reset-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ correo: correoActual, codigo, nuevaPassword, confirmarPassword }),
      });
      const data = await res.json();

      if (!res.ok) {
        mostrarAlerta('err-forgot-2', data.error || 'Error al actualizar.', 'error', data.errores || []);
        return;
      }

      formForgot2.reset();
      mostrarFormAuth(formLogin);
      mostrarAlerta('err-login', data.mensaje || 'Contraseña actualizada.', 'success');
    } catch {
      mostrarAlerta('err-forgot-2', 'Error de conexión.');
    } finally {
      btn.disabled = false;
      btn.textContent = 'Guardar Nueva Contraseña';
    }
  });

  document.getElementById('btn-cerrar-sesion').addEventListener('click', () => cerrarSesion());

  // ==================== BUSCADOR SUPERIOR ====================
  const inputBuscador = document.getElementById('input-buscador-global');
  const boxSugerencias = document.getElementById('lista-sugerencias');
  const btnLimpiarBusqueda = document.getElementById('btn-limpiar-busqueda');
  const panelResultados = document.getElementById('panel-resultados-busqueda');
  const gridResultados = document.getElementById('grid-resultados-busqueda');

  inputBuscador.addEventListener('input', () => {
    const q = inputBuscador.value.trim();
    btnLimpiarBusqueda.classList.toggle('hidden', q.length === 0);

    clearTimeout(timerSugGlobal);
    if (q.length < 2) {
      boxSugerencias.classList.add('hidden');
      boxSugerencias.innerHTML = '';
      return;
    }

    timerSugGlobal = setTimeout(async () => {
      try {
        const data = await apiFetch(`/api/libros/sugerencias?q=${encodeURIComponent(q)}`);
        const lista = data.sugerencias || [];

        if (lista.length === 0) {
          boxSugerencias.innerHTML = `<div class="suggestion-row"><span class="suggestion-sub">No hay coincidencias cercanas para "${esc(q)}"</span></div>`;
        } else {
          boxSugerencias.innerHTML = lista
            .map(
              (l) => `
              <div class="suggestion-row" data-titulo="${esc(l.titulo)}">
                <div>
                  <strong>${esc(l.titulo)}</strong>
                  <div class="suggestion-sub">${esc(l.autor)} · ${esc(l.categoria)}</div>
                </div>
                <div>${badgeEstadoLibro(l)}</div>
              </div>
            `
            )
            .join('');
        }
        boxSugerencias.classList.remove('hidden');
      } catch (err) {
        console.error(err);
      }
    }, 240);
  });

  boxSugerencias.addEventListener('click', (e) => {
    const fila = e.target.closest('.suggestion-row');
    if (!fila || !fila.dataset.titulo) return;
    inputBuscador.value = fila.dataset.titulo;
    boxSugerencias.classList.add('hidden');
    buscarEnCatalogo(fila.dataset.titulo);
  });

  document.addEventListener('click', (e) => {
    if (!e.target.closest('.search-input-wrap')) {
      boxSugerencias.classList.add('hidden');
    }
    if (!e.target.closest('#prestamo-libro-buscar') && !e.target.closest('#prestamo-libro-sugerencias')) {
      document.getElementById('prestamo-libro-sugerencias').classList.add('hidden');
    }
  });

  document.getElementById('form-buscador-global').addEventListener('submit', (e) => {
    e.preventDefault();
    const q = inputBuscador.value.trim();
    if (!q) return;
    boxSugerencias.classList.add('hidden');
    buscarEnCatalogo(q);
  });

  btnLimpiarBusqueda.addEventListener('click', () => {
    inputBuscador.value = '';
    btnLimpiarBusqueda.classList.add('hidden');
    boxSugerencias.classList.add('hidden');
    panelResultados.classList.add('hidden');
  });

  document.getElementById('btn-cerrar-resultados').addEventListener('click', () => {
    panelResultados.classList.add('hidden');
  });

  async function buscarEnCatalogo(consulta) {
    try {
      const data = await apiFetch(`/api/libros/buscar?q=${encodeURIComponent(consulta)}`);
      const libros = data.libros || [];

      document.getElementById('titulo-resultados-busqueda').textContent =
        `Resultados para "${consulta}" (${libros.length})`;

      if (libros.length === 0) {
        gridResultados.innerHTML = '<p class="suggestion-sub">No se encontraron libros similares en el catálogo.</p>';
      } else {
        gridResultados.innerHTML = libros
          .map(
            (l) => `
            <div class="book-result-card">
              <h4>${esc(l.titulo)}</h4>
              <p>
                <strong>Autor:</strong> ${esc(l.autor)}<br>
                <strong>Categoría:</strong> ${esc(l.categoria)} ${l.edicion ? `· <strong>Edición:</strong> ${esc(l.edicion)}` : ''}
              </p>
              <div class="badges-cluster">
                <span class="badge badge-success">Disponible: ${l.cantidad_disponible}</span>
                <span class="badge badge-warning">Prestado: ${l.cantidad_prestada}</span>
                <span class="badge badge-danger">En mal estado: ${l.cantidad_mal_estado}</span>
              </div>
            </div>
          `
          )
          .join('');
      }

      panelResultados.classList.remove('hidden');
    } catch (err) {
      alert(err.message);
    }
  }

  // ==================== NAVEGACIÓN ENTRE CARDS ====================
  function navegarA(destino) {
    limpiarAlertas();
    [secHome, secPrestamos, secOrganizacion].forEach((s) => s.classList.add('hidden'));

    if (destino === 'prestamos') {
      secPrestamos.classList.remove('hidden');
      cambiarTabPrestamo('listado');
    } else if (destino === 'organizacion') {
      secOrganizacion.classList.remove('hidden');
      cambiarTabOrganizacion('categorias');
    } else {
      secHome.classList.remove('hidden');
    }
  }

  document.getElementById('btn-home').addEventListener('click', () => navegarA('home'));
  document.querySelectorAll('.btn-volver-inicio').forEach((btn) =>
    btn.addEventListener('click', () => navegarA('home'))
  );
  document.getElementById('card-ir-prestamos').addEventListener('click', () => navegarA('prestamos'));
  document.getElementById('card-ir-organizacion').addEventListener('click', () => navegarA('organizacion'));

  // ==================== MÓDULO 1: PRÉSTAMO DE LIBROS ====================
  const subPrestamosListado = document.getElementById('sub-prestamos-listado');
  const subPrestamosNuevo = document.getElementById('sub-prestamos-nuevo');
  const selectMesPrestamos = document.getElementById('select-mes-prestamos');
  const selectEstadoPrestamos = document.getElementById('select-estado-prestamos');

  function cambiarTabPrestamo(tab) {
    limpiarAlertas();
    document.querySelectorAll('[data-tab-prestamo]').forEach((b) => {
      b.classList.toggle('active', b.dataset.tabPrestamo === tab);
    });

    if (tab === 'nuevo') {
      subPrestamosListado.classList.add('hidden');
      subPrestamosNuevo.classList.remove('hidden');
      const u = getUsuario();
      document.getElementById('prestamo-entrego').value = u?.nombre || u?.correo || '';
      if (!document.getElementById('prestamo-fecha-solicitud').value) {
        document.getElementById('prestamo-fecha-solicitud').value = fechaHoyISO();
      }
    } else {
      subPrestamosNuevo.classList.add('hidden');
      subPrestamosListado.classList.remove('hidden');
      cargarPrestamosDelMes();
    }
  }

  document.querySelectorAll('[data-tab-prestamo]').forEach((b) =>
    b.addEventListener('click', () => cambiarTabPrestamo(b.dataset.tabPrestamo))
  );

  selectMesPrestamos.addEventListener('change', cargarPrestamosDelMes);
  selectEstadoPrestamos.addEventListener('change', cargarPrestamosDelMes);

  async function cargarPrestamosDelMes() {
    const mes = selectMesPrestamos.value || fechaHoyISO().slice(0, 7);
    const estado = selectEstadoPrestamos.value || 'TODOS';

    try {
      const data = await apiFetch(
        `/api/prestamos?mes=${encodeURIComponent(mes)}&estado=${encodeURIComponent(estado)}`
      );

      const meses = data.meses_disponibles || [];
      selectMesPrestamos.innerHTML = meses
        .map(
          (m) =>
            `<option value="${esc(m.mes_anio)}" ${m.mes_anio === data.mes_anio ? 'selected' : ''}>${esc(m.etiqueta)}</option>`
        )
        .join('');

      const r = data.resumen;
      document.getElementById('resumen-prestamos-mes').innerHTML = `
        <span class="metric-chip">Total mes: ${r.total}</span>
        <span class="metric-chip">Activos: ${r.activos}</span>
        <span class="metric-chip">Devueltos: ${r.devueltos}</span>
        <span class="metric-chip" style="color:var(--forest)">En tiempo: ${r.en_tiempo}</span>
        <span class="metric-chip" style="color:var(--burgundy)">Fuera de tiempo: ${r.fuera_de_tiempo}</span>
      `;

      const tbody = document.getElementById('tbody-prestamos');
      const prestamos = data.prestamos || [];

      if (prestamos.length === 0) {
        tbody.innerHTML = `<tr><td colspan="12" style="text-align:center; color:var(--ink-muted); padding:22px;">No hay préstamos registrados en ${esc(data.etiqueta_mes)}.</td></tr>`;
        return;
      }

      tbody.innerHTML = prestamos
        .map((p) => {
          const aTiempo = p.estado_tiempo === 'En tiempo';
          const badgeTiempo = aTiempo
            ? `<span class="badge badge-success">En tiempo</span>`
            : `<span class="badge badge-danger">Fuera de tiempo (${p.dias_retraso}d)</span>`;

          const accion =
            p.estado_prestamo === 'ACTIVO'
              ? `<button type="button" class="btn btn-primary btn-sm btn-recibir-libro"
                   data-id="${p.id}"
                   data-libro="${esc(p.nombre_libro)}"
                   data-usuario="${esc(p.nombre_usuario)}">
                   Recibir
                 </button>`
              : `<span class="badge badge-success">Devuelto</span>`;

          return `
            <tr>
              <td><strong>${esc(p.nombre_usuario)}</strong></td>
              <td>${esc(p.dui)}</td>
              <td>${esc(p.telefono)}</td>
              <td>${esc(p.direccion)}</td>
              <td>${esc(p.nombre_libro)}</td>
              <td>${esc(p.fecha_solicitud)}</td>
              <td>${esc(p.fecha_entrega_estipulada)}</td>
              <td>${esc(p.persona_entrego || '-')}</td>
              <td>${p.persona_recibio ? esc(p.persona_recibio) : '<em style="color:var(--ink-muted)">Vacío</em>'}</td>
              <td>${p.estado_libro_recibido ? esc(p.estado_libro_recibido) : '<em style="color:var(--ink-muted)">Vacío</em>'}</td>
              <td>${badgeTiempo}</td>
              <td>${accion}</td>
            </tr>
          `;
        })
        .join('');
    } catch (err) {
      alert(err.message);
    }
  }

  document.getElementById('btn-ver-pdf-mes').addEventListener('click', async () => {
    const mes = selectMesPrestamos.value || fechaHoyISO().slice(0, 7);
    const btn = document.getElementById('btn-ver-pdf-mes');
    btn.disabled = true;
    btn.textContent = 'Abriendo PDF...';
    try {
      await abrirPdfMensual(mes);
    } catch (err) {
      alert(err.message);
    } finally {
      btn.disabled = false;
      btn.textContent = '📄 Ver / Descargar PDF del Mes';
    }
  });

  // Autocompletado de libro en formulario de préstamo
  const inputLibroPrestamo = document.getElementById('prestamo-libro-buscar');
  const hiddenLibroId = document.getElementById('prestamo-libro-id');
  const lblLibroSel = document.getElementById('prestamo-libro-seleccionado');
  const dropLibroPrestamo = document.getElementById('prestamo-libro-sugerencias');

  inputLibroPrestamo.addEventListener('input', () => {
    hiddenLibroId.value = '';
    lblLibroSel.textContent = 'Selecciona un ejemplar disponible de la lista.';
    const q = inputLibroPrestamo.value.trim();

    clearTimeout(timerSugPrestamo);
    if (q.length < 2) {
      dropLibroPrestamo.classList.add('hidden');
      return;
    }

    timerSugPrestamo = setTimeout(async () => {
      try {
        const data = await apiFetch(`/api/libros/sugerencias?q=${encodeURIComponent(q)}`);
        const lista = data.sugerencias || [];
        if (lista.length === 0) {
          dropLibroPrestamo.innerHTML = `<div class="suggestion-row"><span class="suggestion-sub">Sin coincidencias</span></div>`;
        } else {
          dropLibroPrestamo.innerHTML = lista
            .map(
              (l) => `
              <div class="suggestion-row"
                   data-id="${l.id}"
                   data-titulo="${esc(l.titulo)}"
                   data-disp="${l.cantidad_disponible}">
                <div>
                  <strong>${esc(l.titulo)}</strong>
                  <div class="suggestion-sub">${esc(l.autor)} · ${esc(l.categoria)}</div>
                </div>
                <div>${badgeEstadoLibro(l)}</div>
              </div>
            `
            )
            .join('');
        }
        dropLibroPrestamo.classList.remove('hidden');
      } catch (err) {
        console.error(err);
      }
    }, 240);
  });

  dropLibroPrestamo.addEventListener('click', (e) => {
    const fila = e.target.closest('.suggestion-row');
    if (!fila || !fila.dataset.id) return;

    const disp = Number(fila.dataset.disp);
    if (disp < 1) {
      alert('Este libro no tiene ejemplares disponibles actualmente.');
      return;
    }

    hiddenLibroId.value = fila.dataset.id;
    inputLibroPrestamo.value = fila.dataset.titulo;
    lblLibroSel.innerHTML = `<strong style="color:var(--forest)">✓ Seleccionado:</strong> ${esc(fila.dataset.titulo)} (${disp} disponible(s))`;
    dropLibroPrestamo.classList.add('hidden');
  });

  document.getElementById('form-nuevo-prestamo').addEventListener('submit', async (e) => {
    e.preventDefault();
    limpiarAlertas();

    const libroId = Number(hiddenLibroId.value);
    if (!libroId) {
      mostrarAlerta('msg-form-prestamo', 'Selecciona un libro válido de la lista desplegable.');
      return;
    }

    const btn = document.getElementById('btn-guardar-prestamo');
    btn.disabled = true;
    btn.textContent = 'Guardando...';

    try {
      const data = await apiFetch('/api/prestamos', {
        method: 'POST',
        body: JSON.stringify({
          libro_id: libroId,
          nombre_usuario: document.getElementById('prestamo-usuario').value.trim(),
          direccion: document.getElementById('prestamo-direccion').value.trim(),
          telefono: document.getElementById('prestamo-telefono').value.trim(),
          dui: document.getElementById('prestamo-dui').value.trim(),
          fecha_solicitud: document.getElementById('prestamo-fecha-solicitud').value,
          fecha_entrega_estipulada: document.getElementById('prestamo-fecha-entrega').value,
        }),
      });

      document.getElementById('form-nuevo-prestamo').reset();
      hiddenLibroId.value = '';
      lblLibroSel.textContent = 'Busca y haz clic sobre un ejemplar disponible de la lista.';
      const u = getUsuario();
      document.getElementById('prestamo-entrego').value = u?.nombre || u?.correo || '';
      document.getElementById('prestamo-fecha-solicitud').value = fechaHoyISO();

      mostrarAlerta('msg-form-prestamo', data.mensaje, 'success');
    } catch (err) {
      mostrarAlerta('msg-form-prestamo', err.message, 'error', err.detalles || []);
    } finally {
      btn.disabled = false;
      btn.textContent = 'Registrar Préstamo y Actualizar PDF';
    }
  });

  // Modal recepción de libro
  const modalDevolucion = document.getElementById('modal-devolucion');

  document.getElementById('tbody-prestamos').addEventListener('click', (e) => {
    const btn = e.target.closest('.btn-recibir-libro');
    if (!btn) return;

    limpiarAlertas();
    prestamoDevolucionId = Number(btn.dataset.id);
    const u = getUsuario();

    document.getElementById('modal-devolucion-info').innerHTML =
      `Libro: <strong>${esc(btn.dataset.libro)}</strong> · Lector: <strong>${esc(btn.dataset.usuario)}</strong>`;
    document.getElementById('dev-estado-libro').value = 'Buen estado';
    document.getElementById('dev-persona-recibio').value = u?.nombre || u?.correo || '';
    document.getElementById('dev-fecha').value = fechaHoyISO();

    modalDevolucion.classList.remove('hidden');
  });

  document.getElementById('btn-cancelar-devolucion').addEventListener('click', () => {
    modalDevolucion.classList.add('hidden');
    prestamoDevolucionId = null;
  });

  document.getElementById('form-devolucion').addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!prestamoDevolucionId) return;

    const btn = document.getElementById('btn-confirmar-devolucion');
    btn.disabled = true;
    btn.textContent = 'Guardando...';

    try {
      await apiFetch(`/api/prestamos/${prestamoDevolucionId}/devolver`, {
        method: 'PATCH',
        body: JSON.stringify({
          estado_libro_recibido: document.getElementById('dev-estado-libro').value,
          persona_recibio: document.getElementById('dev-persona-recibio').value.trim(),
          fecha_devolucion_real: document.getElementById('dev-fecha').value,
        }),
      });

      modalDevolucion.classList.add('hidden');
      prestamoDevolucionId = null;
      await cargarPrestamosDelMes();
    } catch (err) {
      mostrarAlerta('err-modal-devolucion', err.message, 'error', err.detalles || []);
    } finally {
      btn.disabled = false;
      btn.textContent = 'Confirmar Recepción';
    }
  });

  // ==================== MÓDULO 2: ORGANIZACIÓN DE LIBROS ====================
  const subOrgCategorias = document.getElementById('sub-org-categorias');
  const subOrgMalEstado = document.getElementById('sub-org-mal-estado');
  const subOrgNuevoLibro = document.getElementById('sub-org-nuevo-libro');

  function cambiarTabOrganizacion(tab) {
    limpiarAlertas();
    document.querySelectorAll('[data-tab-org]').forEach((b) => {
      b.classList.toggle('active', b.dataset.tabOrg === tab);
    });

    [subOrgCategorias, subOrgMalEstado, subOrgNuevoLibro].forEach((s) => s.classList.add('hidden'));

    if (tab === 'mal-estado') {
      subOrgMalEstado.classList.remove('hidden');
    } else if (tab === 'nuevo-libro') {
      subOrgNuevoLibro.classList.remove('hidden');
      cargarSugerenciasCategorias();
    } else {
      subOrgCategorias.classList.remove('hidden');
      cargarCardsCategorias();
    }
  }

  document.querySelectorAll('[data-tab-org]').forEach((b) =>
    b.addEventListener('click', () => cambiarTabOrganizacion(b.dataset.tabOrg))
  );

  // 2A: Cards de categorías -> 3 columnas
  const vistaCardsCategorias = document.getElementById('vista-cards-categorias');
  const vistaDetalleCategoria = document.getElementById('vista-detalle-categoria');

  async function cargarCardsCategorias() {
    vistaDetalleCategoria.classList.add('hidden');
    vistaCardsCategorias.classList.remove('hidden');

    try {
      const data = await apiFetch('/api/libros/categorias');
      const categorias = data.categorias || [];

      vistaCardsCategorias.innerHTML = categorias
        .map(
          (c) => `
          <article class="cat-shelf-card" data-categoria="${esc(c.categoria)}">
            <h4>${esc(c.categoria)}</h4>
            <p>${c.total_titulos} títulos · ${c.total_ejemplares} ejemplares</p>
            <div class="badges-cluster">
              <span class="badge badge-success">Disp: ${c.disponibles}</span>
              <span class="badge badge-warning">Prest: ${c.prestados}</span>
              <span class="badge badge-danger">Mal est: ${c.en_mal_estado}</span>
            </div>
          </article>
        `
        )
        .join('');
    } catch (err) {
      alert(err.message);
    }
  }

  vistaCardsCategorias.addEventListener('click', (e) => {
    const card = e.target.closest('.cat-shelf-card');
    if (!card || !card.dataset.categoria) return;
    cargarDetalleCategoria(card.dataset.categoria);
  });

  document.getElementById('btn-volver-categorias').addEventListener('click', cargarCardsCategorias);

  async function cargarDetalleCategoria(categoria) {
    try {
      const data = await apiFetch(`/api/libros/categoria/${encodeURIComponent(categoria)}`);
      categoriaAbiertaActual = data.categoria;

      vistaCardsCategorias.classList.add('hidden');
      vistaDetalleCategoria.classList.remove('hidden');

      document.getElementById('titulo-categoria-activa').textContent = data.categoria;
      const r = data.resumen;
      document.getElementById('resumen-categoria-activa').innerHTML = `
        <span class="metric-chip">Títulos: ${r.total_titulos}</span>
        <span class="metric-chip" style="color:var(--forest)">Disponibles: ${r.ejemplares_disponibles}</span>
        <span class="metric-chip" style="color:var(--amber)">Prestados: ${r.ejemplares_prestados}</span>
        <span class="metric-chip" style="color:var(--burgundy)">Mal estado: ${r.ejemplares_mal_estado}</span>
      `;

      const { disponibles, prestados, en_mal_estado } = data.columnas;
      renderColumna('list-col-disponibles', 'count-col-disponibles', disponibles, 'cantidad_disponible', 'Disponible(s)');
      renderColumna('list-col-prestados', 'count-col-prestados', prestados, 'cantidad_prestada', 'Prestado(s)');
      renderColumna('list-col-mal-estado', 'count-col-mal-estado', en_mal_estado, 'cantidad_mal_estado', 'En mal estado');
    } catch (err) {
      alert(err.message);
    }
  }

  function renderColumna(listId, countId, lista, campoCant, etiqueta) {
    document.getElementById(countId).textContent = lista.length;
    const box = document.getElementById(listId);

    if (lista.length === 0) {
      box.innerHTML = `<p class="suggestion-sub" style="text-align:center; padding:16px;">Sin ejemplares en esta columna.</p>`;
      return;
    }

    const claseBadge =
      campoCant === 'cantidad_disponible'
        ? 'badge-success'
        : campoCant === 'cantidad_prestada'
        ? 'badge-warning'
        : 'badge-danger';

    const esColumnaMalEstado = campoCant === 'cantidad_mal_estado';

    box.innerHTML = lista
      .map(
        (l) => `
        <div class="shelf-book-card">
          <h5>${esc(l.titulo)}</h5>
          <small>${esc(l.autor)} ${l.edicion ? `· Ed. ${esc(l.edicion)}` : ''}</small>
          <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap; margin-top:6px;">
            <span class="badge ${claseBadge}">${l[campoCant]} ${etiqueta}</span>
            ${
              esColumnaMalEstado
                ? `<button
                     type="button"
                     class="btn btn-ghost btn-sm btn-quitar-mal-estado-col"
                     data-id="${l.id}"
                     data-titulo="${esc(l.titulo)}"
                     data-mal="${l.cantidad_mal_estado}">
                     ↩ Quitar mal estado
                   </button>`
                : ''
            }
          </div>
        </div>
      `
      )
      .join('');
  }

  // Acción rápida desde la columna "En mal estado" dentro de una categoría
  document.getElementById('list-col-mal-estado').addEventListener('click', (e) => {
    const btn = e.target.closest('.btn-quitar-mal-estado-col');
    if (!btn) return;
    abrirModalEstadoLibro({
      modo: 'quitar',
      id: Number(btn.dataset.id),
      titulo: btn.dataset.titulo,
      maximo: Number(btn.dataset.mal),
      origen: 'categoria',
    });
  });

  // 2B: Buscar, cambiar mal estado o eliminar libro
  const resultadosMalEstado = document.getElementById('resultados-mal-estado');
  const modalMalEstado = document.getElementById('modal-mal-estado');
  const modalEliminarLibro = document.getElementById('modal-eliminar-libro');

  function abrirModalEstadoLibro({ modo, id, titulo, maximo, origen }) {
    if (maximo < 1) return;

    libroMalEstadoActivo = { modo, id, titulo, maximo, origen };

    const tituloModal = modalMalEstado.querySelector('h3');
    const btnConfirmar = document.getElementById('btn-confirmar-mal-estado');

    if (modo === 'quitar') {
      tituloModal.textContent = 'Quitar libro de mal estado';
      document.getElementById('modal-mal-estado-texto').innerHTML =
        `¿Confirmas que deseas restaurar ejemplares de <strong>"${esc(titulo)}"</strong> a disponibles?`;
      btnConfirmar.className = 'btn btn-primary';
      btnConfirmar.textContent = 'Sí, restaurar a disponibles';
      document.getElementById('modal-mal-estado-max').textContent = `En mal estado actualmente: ${maximo} ejemplar(es).`;
    } else {
      tituloModal.textContent = 'Confirmar cambio a mal estado';
      document.getElementById('modal-mal-estado-texto').innerHTML =
        `¿Confirmas que deseas pasar ejemplares de <strong>"${esc(titulo)}"</strong> a mal estado?`;
      btnConfirmar.className = 'btn btn-danger';
      btnConfirmar.textContent = 'Sí, pasar a mal estado';
      document.getElementById('modal-mal-estado-max').textContent = `Máximo disponible: ${maximo} ejemplar(es).`;
    }

    const inputCant = document.getElementById('modal-mal-estado-cantidad');
    inputCant.value = 1;
    inputCant.max = maximo;

    modalMalEstado.classList.remove('hidden');
  }

  document.getElementById('form-buscar-mal-estado').addEventListener('submit', async (e) => {
    e.preventDefault();
    limpiarAlertas();
    const q = document.getElementById('input-buscar-mal-estado').value.trim();
    if (!q) return;

    try {
      const data = await apiFetch(`/api/libros/buscar?q=${encodeURIComponent(q)}`);
      const libros = data.libros || [];

      if (libros.length === 0) {
        resultadosMalEstado.innerHTML = `<p class="suggestion-sub">No se encontraron libros con "${esc(q)}".</p>`;
        return;
      }

      resultadosMalEstado.innerHTML = libros
        .map(
          (l) => `
          <div class="damage-row-card">
            <div>
              <strong>${esc(l.titulo)}</strong>
              <div class="suggestion-sub">${esc(l.autor)} · ${esc(l.categoria)}</div>
              <div class="badges-cluster" style="margin-top:6px;">
                <span class="badge badge-success">Disponibles: ${l.cantidad_disponible}</span>
                <span class="badge badge-warning">Prestados: ${l.cantidad_prestada}</span>
                <span class="badge badge-danger">En mal estado: ${l.cantidad_mal_estado}</span>
              </div>
            </div>
            <div style="display:flex; flex-wrap:wrap; gap:8px;">
              <button
                type="button"
                class="btn btn-brass btn-sm btn-pedir-mal-estado"
                data-id="${l.id}"
                data-titulo="${esc(l.titulo)}"
                data-disp="${l.cantidad_disponible}"
                ${l.cantidad_disponible < 1 ? 'disabled' : ''}>
                Pasar a mal estado
              </button>
              <button
                type="button"
                class="btn btn-ghost btn-sm btn-quitar-mal-estado"
                data-id="${l.id}"
                data-titulo="${esc(l.titulo)}"
                data-mal="${l.cantidad_mal_estado}"
                ${l.cantidad_mal_estado < 1 ? 'disabled' : ''}>
                ↩ Quitar de mal estado
              </button>
              <button
                type="button"
                class="btn btn-danger btn-sm btn-pedir-eliminar-libro"
                data-id="${l.id}"
                data-titulo="${esc(l.titulo)}"
                data-prest="${l.cantidad_prestada}"
                ${l.cantidad_prestada > 0 ? 'disabled' : ''}>
                🗑️ Eliminar libro
              </button>
            </div>
          </div>
        `
        )
        .join('');
    } catch (err) {
      mostrarAlerta('msg-mal-estado', err.message);
    }
  });

  resultadosMalEstado.addEventListener('click', (e) => {
    const btnPasar = e.target.closest('.btn-pedir-mal-estado');
    if (btnPasar) {
      abrirModalEstadoLibro({
        modo: 'pasar',
        id: Number(btnPasar.dataset.id),
        titulo: btnPasar.dataset.titulo,
        maximo: Number(btnPasar.dataset.disp),
        origen: 'buscador',
      });
      return;
    }

    const btnQuitar = e.target.closest('.btn-quitar-mal-estado');
    if (btnQuitar) {
      abrirModalEstadoLibro({
        modo: 'quitar',
        id: Number(btnQuitar.dataset.id),
        titulo: btnQuitar.dataset.titulo,
        maximo: Number(btnQuitar.dataset.mal),
        origen: 'buscador',
      });
      return;
    }

    const btnEliminar = e.target.closest('.btn-pedir-eliminar-libro');
    if (btnEliminar) {
      if (Number(btnEliminar.dataset.prest) > 0) return;
      libroEliminarActivo = {
        id: Number(btnEliminar.dataset.id),
        titulo: btnEliminar.dataset.titulo,
      };
      document.getElementById('modal-eliminar-libro-texto').innerHTML =
        `¿Seguro que deseas eliminar <strong>"${esc(libroEliminarActivo.titulo)}"</strong> de la base de datos?`;
      modalEliminarLibro.classList.remove('hidden');
    }
  });

  document.getElementById('btn-cancelar-mal-estado').addEventListener('click', () => {
    modalMalEstado.classList.add('hidden');
    libroMalEstadoActivo = null;
  });

  document.getElementById('btn-confirmar-mal-estado').addEventListener('click', async () => {
    if (!libroMalEstadoActivo) return;

    const cantidad = Number(document.getElementById('modal-mal-estado-cantidad').value);
    if (!Number.isInteger(cantidad) || cantidad < 1 || cantidad > libroMalEstadoActivo.maximo) {
      alert(`Ingresa una cantidad entre 1 y ${libroMalEstadoActivo.maximo}.`);
      return;
    }

    const btn = document.getElementById('btn-confirmar-mal-estado');
    btn.disabled = true;
    btn.textContent = 'Actualizando...';

    const esQuitar = libroMalEstadoActivo.modo === 'quitar';
    const endpoint = esQuitar
      ? `/api/libros/${libroMalEstadoActivo.id}/quitar-mal-estado`
      : `/api/libros/${libroMalEstadoActivo.id}/mal-estado`;
    const origen = libroMalEstadoActivo.origen;

    try {
      const data = await apiFetch(endpoint, {
        method: 'PATCH',
        body: JSON.stringify({ cantidad }),
      });

      modalMalEstado.classList.add('hidden');
      libroMalEstadoActivo = null;

      if (origen === 'categoria' && categoriaAbiertaActual) {
        await cargarDetalleCategoria(categoriaAbiertaActual);
      } else {
        mostrarAlerta('msg-mal-estado', data.mensaje, 'success');
        document.getElementById('form-buscar-mal-estado').dispatchEvent(new Event('submit'));
      }
    } catch (err) {
      alert(err.message);
    } finally {
      btn.disabled = false;
      btn.textContent = esQuitar ? 'Sí, restaurar a disponibles' : 'Sí, pasar a mal estado';
    }
  });

  document.getElementById('btn-cancelar-eliminar-libro').addEventListener('click', () => {
    modalEliminarLibro.classList.add('hidden');
    libroEliminarActivo = null;
  });

  document.getElementById('btn-confirmar-eliminar-libro').addEventListener('click', async () => {
    if (!libroEliminarActivo) return;

    const btn = document.getElementById('btn-confirmar-eliminar-libro');
    btn.disabled = true;
    btn.textContent = 'Eliminando...';

    try {
      const data = await apiFetch(`/api/libros/${libroEliminarActivo.id}`, {
        method: 'DELETE',
      });

      modalEliminarLibro.classList.add('hidden');
      libroEliminarActivo = null;
      mostrarAlerta('msg-mal-estado', data.mensaje, 'success');
      document.getElementById('form-buscar-mal-estado').dispatchEvent(new Event('submit'));
    } catch (err) {
      modalEliminarLibro.classList.add('hidden');
      mostrarAlerta('msg-mal-estado', err.message, 'error');
    } finally {
      btn.disabled = false;
      btn.textContent = 'Sí, eliminar definitivamente';
    }
  });

  
  // 2C: Agregar libro nuevo (con titulo_busqueda generado automáticamente)
  const inputNuevoTitulo = document.getElementById('libro-titulo');
  const inputTituloBusqueda = document.getElementById('libro-titulo-busqueda');

  inputNuevoTitulo.addEventListener('input', () => {
    inputTituloBusqueda.value = quitarTildes(inputNuevoTitulo.value)
      .replace(/\s+/g, ' ')
      .trim()
      .toLowerCase();
  });

  async function cargarSugerenciasCategorias() {
    try {
      const data = await apiFetch('/api/libros/categorias');
      const datalist = document.getElementById('datalist-categorias');
      datalist.innerHTML = (data.categorias || [])
        .map((c) => `<option value="${esc(c.categoria)}"></option>`)
        .join('');
    } catch (err) {
      console.error(err);
    }
  }

  document.getElementById('form-nuevo-libro').addEventListener('submit', async (e) => {
    e.preventDefault();
    limpiarAlertas();

    const btn = document.getElementById('btn-guardar-libro');
    btn.disabled = true;
    btn.textContent = 'Guardando...';

    try {
      const data = await apiFetch('/api/libros', {
        method: 'POST',
        body: JSON.stringify({
          categoria: document.getElementById('libro-categoria').value.trim(),
          titulo: inputNuevoTitulo.value.trim(),
          autor: document.getElementById('libro-autor').value.trim(),
          edicion: document.getElementById('libro-edicion').value.trim(),
          cantidad: Number(document.getElementById('libro-cantidad').value),
        }),
      });

      document.getElementById('form-nuevo-libro').reset();
      inputTituloBusqueda.value = '';
      mostrarAlerta('msg-nuevo-libro', data.mensaje, 'success');
      cargarSugerenciasCategorias();
    } catch (err) {
      mostrarAlerta('msg-nuevo-libro', err.message, 'error', err.detalles || []);
    } finally {
      btn.disabled = false;
      btn.textContent = 'Agregar Libro al Inventario';
    }
  });

  // Verificar sesión al cargar (cuando ya están inicializadas todas las vistas y variables)
  if (iniciarControlSesion2Horas()) {
    abrirSalaBiblioteca();
  }
})();