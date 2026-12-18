'use strict';

(function () {
  const {
    $, $$, escapeHtml, formatBytes, formatDate, api, getConfig, debounce,
    toast, openModal, confirmDialog, ICON, fileBadge, positionMenu,
  } = window.MIDISCO;

  /* ============================ ADMIN LOGIN ============================ */
  const loginForm = $('#adminLoginForm');
  if (loginForm) {
    const errorEl = $('#formError');
    loginForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      errorEl.hidden = true;
      const username = loginForm.elements.username.value.trim();
      const password = loginForm.elements.password.value;
      if (!username || !password) {
        errorEl.textContent = 'Ingresa tu usuario y contraseña.';
        errorEl.hidden = false;
        return;
      }
      const btn = loginForm.querySelector('[type="submit"]');
      btn.disabled = true;
      btn.textContent = 'Verificando...';
      try {
        const data = await api('/api/admin/login', { method: 'POST', body: { username, password } });
        window.location.href = data.redirect || '/admin';
      } catch (err) {
        errorEl.textContent = err.message;
        errorEl.hidden = false;
        btn.disabled = false;
        btn.textContent = 'Ingresar al panel';
      }
    });
    return;
  }

  /* ============================ ADMIN PANEL ============================ */
  if (!$('#adminUsersBody')) return;

  const state = {
    config: null,
    users: [],
    payments: [],
    tab: 'users',
    search: '',
    paymentFilter: 'pending',
    menuUserId: null,
  };
  let adminMenuAnchor = null;

  initAdmin();

  async function initAdmin() {
    try {
      await api('/api/admin/me');
    } catch {
      window.location.href = '/admin/login';
      return;
    }
    state.config = await getConfig();
    bindAdminEvents();
    await Promise.all([loadStats(), loadUsers(), loadPayments()]);
  }

  async function loadStats() {
    try {
      const stats = await api('/api/admin/stats');
      $('#statUsers').textContent = stats.users;
      $('#statUsed').textContent = formatBytes(stats.usedBytes);
      $('#statPending').textContent = stats.pendingPayments;
      $('#statPremium').textContent = stats.premiumUsers;
      const badge = $('#pendingBadge');
      badge.textContent = stats.pendingPayments;
      badge.hidden = !stats.pendingPayments;
    } catch (err) {
      if (err.status === 403 || err.status === 401) return redirectOut();
      toast(err.message, 'error');
    }
  }

  function redirectOut() {
    window.location.href = '/admin/login';
  }

  async function loadUsers() {
    const tbody = $('#adminUsersBody');
    try {
      const params = state.search ? `?search=${encodeURIComponent(state.search)}` : '';
      const data = await api(`/api/admin/users${params}`);
      state.users = data.users;
      renderUsers();
    } catch (err) {
      if (err.status === 403 || err.status === 401) return redirectOut();
      tbody.innerHTML = `<tr><td colspan="8"><div class="admin-loading">${escapeHtml(err.message)}</div></td></tr>`;
    }
  }

  function planPill(planId) {
    const plan = state.config.plans[planId] || state.config.plans.demo;
    if (plan.id === 'demo') return `<span class="plan-pill plan-pill--demo">DEMO · 20 GB</span>`;
    return `<span class="plan-pill plan-pill--premium">${escapeHtml(plan.name.replace('PREMIUM ', 'PREMIUM '))}</span>`;
  }

  function paymentChip(user) {
    if (user.pendingPayment) return '<span class="status-chip status-chip--warn">Pendiente</span>';
    if (user.lastPayment && user.lastPayment.status === 'rejected') return '<span class="status-chip status-chip--bad">Rechazado</span>';
    if (user.lastPayment && user.lastPayment.status === 'approved') return '<span class="status-chip status-chip--ok">Aprobado</span>';
    return '<span class="status-chip status-chip--muted">Sin pagos</span>';
  }

  function renderUsers() {
    const tbody = $('#adminUsersBody');
    const empty = $('#usersEmpty');
    if (!state.users.length) {
      tbody.innerHTML = '';
      empty.hidden = false;
      return;
    }
    empty.hidden = true;
    tbody.innerHTML = state.users
      .map((user) => {
        const percent = Math.min(100, user.percent);
        return `<tr data-user-row="${user.id}">
          <td>
            <div class="table-user">
              <span class="avatar avatar--sm">${escapeHtml((user.name || '?')[0].toUpperCase())}</span>
              <div>
                <strong class="table-user-name" title="${escapeHtml(user.name)}">${escapeHtml(user.name)}</strong>
                <span class="table-user-email" title="${escapeHtml(user.email || '')}">${escapeHtml(user.email || '')}</span>
              </div>
            </div>
          </td>
          <td>${planPill(user.plan)}</td>
          <td>
            <div class="table-usage">
              <span>${formatBytes(user.used)} / ${formatBytes(user.limit)}</span>
              <div class="progress progress--xs"><span style="width:${percent}%"></span></div>
            </div>
          </td>
          <td class="hide-sm">${user.fileCount}</td>
          <td class="hide-md">${formatDate(user.created_at)}</td>
          <td>${paymentChip(user)}</td>
          <td>${user.blocked ? '<span class="status-chip status-chip--bad">Bloqueado</span>' : '<span class="status-chip status-chip--ok">Activo</span>'}</td>
          <td><button class="icon-btn" type="button" data-user-menu="${user.id}" aria-label="Acciones de ${escapeHtml(user.name)}">${ICON.dots}</button></td>
        </tr>`;
      })
      .join('');
  }

  async function loadPayments() {
    const list = $('#adminPaymentsList');
    try {
      const params = state.paymentFilter ? `?status=${encodeURIComponent(state.paymentFilter)}` : '';
      const data = await api(`/api/admin/payments${params}`);
      state.payments = data.payments;
      renderPayments();
    } catch (err) {
      if (err.status === 403 || err.status === 401) return redirectOut();
      list.innerHTML = `<div class="admin-loading">${escapeHtml(err.message)}</div>`;
    }
  }

  function paymentStatusBadge(payment) {
    if (payment.status === 'approved') return '<span class="payment-status-badge payment-status-badge--approved">Aprobado</span>';
    if (payment.status === 'rejected') return '<span class="payment-status-badge payment-status-badge--rejected">Rechazado</span>';
    return '<span class="payment-status-badge payment-status-badge--pending">Pendiente</span>';
  }

  function renderPayments() {
    const list = $('#adminPaymentsList');
    if (!state.payments.length) {
      list.innerHTML = `<div class="admin-empty">No hay pagos ${state.paymentFilter === 'pending' ? 'pendientes' : state.paymentFilter === 'approved' ? 'aprobados' : state.paymentFilter === 'rejected' ? 'rechazados' : 'registrados'} por ahora.</div>`;
      return;
    }
    list.innerHTML = state.payments
      .map(
        (payment) => `<article class="payment-card" data-payment-id="${payment.id}">
          <div class="payment-user">
            <span class="avatar avatar--sm">${escapeHtml((payment.user_name || '?')[0].toUpperCase())}</span>
            <div>
              <strong>${escapeHtml(payment.user_name || 'Usuario')}</strong>
              <span>${escapeHtml(payment.user_email || '')}</span>
            </div>
          </div>
          <div class="payment-info">
            ${planPill(payment.plan)}
            <span>S/ ${payment.amount} · ${payment.method === 'yape' ? 'Yape' : 'Plin'}</span>
            <span>${formatDate(payment.created_at, true)}</span>
            ${paymentStatusBadge(payment)}
          </div>
          <div class="payment-receipt">
            ${payment.has_receipt ? `<a href="/api/admin/payments/${payment.id}/receipt" target="_blank" rel="noopener">${ICON.eye} Ver comprobante</a>` : '<span>Sin comprobante adjunto</span>'}
          </div>
          <div class="payment-actions">
            ${
              payment.status === 'pending'
                ? `<button class="btn btn-success" type="button" data-approve="${payment.id}">Aprobar</button>
                   <button class="btn btn-danger-ghost" type="button" data-reject="${payment.id}">Rechazar</button>`
                : `<span class="status-chip ${payment.status === 'approved' ? 'status-chip--ok' : 'status-chip--bad'}">${payment.status === 'approved' ? 'Plan activado' : 'Rechazado'}</span>`
            }
          </div>
        </article>`
      )
      .join('');
  }

  /* --------------------------- MENÚ DE USUARIO -------------------------- */
  function closeAdminMenu() {
    const menu = $('#adminMenu');
    if (menu) menu.hidden = true;
    adminMenuAnchor = null;
    state.menuUserId = null;
  }

  function openUserMenu(anchor, user) {
    const menu = $('#adminMenu');
    state.menuUserId = user.id;
    adminMenuAnchor = anchor;
    menu.innerHTML = `
      <button class="file-menu-item" type="button" data-action="files">${ICON.folder(16)}<span>Ver archivos</span></button>
      <button class="file-menu-item" type="button" data-action="plan">${ICON.cloud(16)}<span>Activar / cambiar plan</span></button>
      <button class="file-menu-item" type="button" data-action="extra">${ICON.download}<span>Ampliar espacio</span></button>
      <button class="file-menu-item" type="button" data-action="block">${user.blocked ? ICON.check : ICON.eye}<span>${user.blocked ? 'Desbloquear usuario' : 'Bloquear usuario'}</span></button>
      <div class="file-menu-sep"></div>
      <button class="file-menu-item file-menu-item--danger" type="button" data-action="delete">${ICON.trash}<span>Eliminar usuario</span></button>`;
    menu.hidden = false;
    positionMenu(menu, anchor);
    $$('[data-action]', menu).forEach((btn) =>
      btn.addEventListener('click', () => {
        const action = btn.dataset.action;
        closeAdminMenu();
        handleUserAction(action, user);
      })
    );
  }

  async function handleUserAction(action, user) {
    if (action === 'files') return openUserFiles(user);
    if (action === 'plan') return openPlanModal(user);
    if (action === 'extra') return openExtraModal(user);
    if (action === 'block') return toggleBlock(user);
    if (action === 'delete') return deleteUser(user);
  }

  async function openUserFiles(user) {
    const modal = openModal({
      title: 'Archivos del usuario',
      content: '<div class="files-loading"><span class="spinner"></span> Cargando archivos...</div>',
      size: 'modal--lg',
    });
    try {
      const data = await api(`/api/admin/users/${user.id}/files`);
      const fileRows = data.files.length
        ? data.files
            .map(
              (file) => `<div class="admin-file-row">
                ${fileBadge(file.ext)}
                <div class="admin-file-row-info">
                  <strong title="${escapeHtml(file.name)}">${escapeHtml(file.name)}</strong>
                  <span>${formatBytes(file.size)} · ${formatDate(file.created_at)}${file.deleted_at ? ' · En papelera' : ''}</span>
                </div>
                ${file.preview ? `<a href="/api/admin/files/${file.id}/preview" target="_blank" rel="noopener">Ver</a>` : ''}
                <a href="/api/admin/files/${file.id}/download">Descargar</a>
              </div>`
            )
            .join('')
        : '<div class="admin-empty">Este usuario no tiene archivos.</div>';
      const folderList = data.folders.length
        ? `<div class="admin-plan-summary" style="margin-top:14px;margin-bottom:0"><strong>Carpetas:</strong> ${data.folders.map((f) => escapeHtml(f.name)).join(' · ')}</div>`
        : '';
      modal.body.innerHTML = `
        <div class="admin-plan-summary">
          <strong>${escapeHtml(data.user.name)}</strong>
          <span>${escapeHtml(data.user.email || '')}</span>
          <span>· ${formatBytes(data.user.used)} de ${formatBytes(data.user.limit)}</span>
          <span>· ${data.user.fileCount} archivo(s)</span>
        </div>
        <div class="admin-file-list">${fileRows}</div>
        ${folderList}`;
    } catch (err) {
      modal.body.innerHTML = `<p class="form-error">${escapeHtml(err.message)}</p>`;
    }
  }

  function openCreateUserModal() {
    const planOptions = Object.values(state.config.plans)
      .map(
        (plan) =>
          `<option value="${plan.id}" ${plan.id === 'demo' ? 'selected' : ''}>${escapeHtml(plan.name)} · ${plan.gb} GB${plan.price ? ` · ${plan.priceText}/año` : ''}</option>`
      )
      .join('');
    const foot = document.createElement('div');
    foot.innerHTML = `<button class="btn btn-outline" type="button" data-cancel>Cancelar</button>
      <button class="btn btn-primary" type="button" data-create>Crear usuario</button>`;
    const modal = openModal({
      title: 'Crear usuario',
      content: `
        <form class="form" data-create-form>
          <label class="field"><span>Nombre completo</span>
            <input name="name" autocomplete="off" placeholder="Ej. María López" maxlength="80" required>
          </label>
          <label class="field"><span>Correo electrónico</span>
            <input name="email" type="email" autocomplete="off" placeholder="usuario@ejemplo.com" maxlength="190" required>
          </label>
          <label class="field"><span>Contraseña</span>
            <span class="password-wrap">
              <input name="password" type="password" autocomplete="new-password" placeholder="Mínimo 8 caracteres" minlength="8" required>
              <button type="button" class="password-toggle" data-toggle-password>Ver</button>
            </span>
          </label>
          <div class="payment-form-grid">
            <label class="field"><span>DNI <em class="optional">(opcional)</em></span>
              <input name="dni" inputmode="numeric" maxlength="8" placeholder="8 dígitos">
            </label>
            <label class="field"><span>Plan inicial</span>
              <select name="plan">${planOptions}</select>
            </label>
          </div>
          <p class="form-error" data-error hidden></p>
        </form>`,
      footer: foot,
    });
    const form = $('[data-create-form]', modal.el);
    const errorEl = $('[data-error]', modal.el);
    const createBtn = $('[data-create]', foot);

    const submit = async () => {
      errorEl.hidden = true;
      createBtn.disabled = true;
      createBtn.textContent = 'Creando...';
      try {
        await api('/api/admin/users', {
          method: 'POST',
          body: {
            name: form.elements.name.value.trim(),
            email: form.elements.email.value.trim(),
            password: form.elements.password.value,
            dni: form.elements.dni.value.trim(),
            plan: form.elements.plan.value,
          },
        });
        modal.close();
        toast('Usuario creado correctamente.', 'success');
        await Promise.all([loadUsers(), loadStats()]);
      } catch (err) {
        errorEl.textContent = err.message;
        errorEl.hidden = false;
        createBtn.disabled = false;
        createBtn.textContent = 'Crear usuario';
      }
    };
    createBtn.addEventListener('click', submit);
    $('[data-cancel]', foot).addEventListener('click', () => modal.close());
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      submit();
    });
    form.elements.name.focus();
  }

  function openPlanModal(user) {
    const planOptions = Object.values(state.config.plans)
      .map((plan) => `<option value="${plan.id}" ${plan.id === user.plan ? 'selected' : ''}>${escapeHtml(plan.name)} · ${plan.gb} GB${plan.price ? ` · ${plan.priceText}/año` : ''}</option>`)
      .join('');
    const foot = document.createElement('div');
    foot.innerHTML = `<button class="btn btn-outline" type="button" data-cancel>Cancelar</button>
      <button class="btn btn-primary" type="button" data-save>Guardar plan</button>`;
    const modal = openModal({
      title: 'Activar / cambiar plan',
      content: `
        <div class="admin-plan-summary">
          <strong>${escapeHtml(user.name)}</strong>
          <span>${escapeHtml(user.email || '')}</span>
          <span>· Plan actual: ${escapeHtml((state.config.plans[user.plan] || state.config.plans.demo).name)}</span>
        </div>
        <label class="field"><span>Plan del usuario</span>
          <select name="plan">${planOptions}</select>
        </label>
        <p class="admin-modal-note">Al activar un plan premium el espacio del usuario se actualiza de inmediato. Los archivos existentes no se tocan.</p>`,
      footer: foot,
    });
    $('[data-cancel]', foot).addEventListener('click', () => modal.close());
    $('[data-save]', foot).addEventListener('click', async () => {
      const plan = $('select[name="plan"]', modal.el).value;
      try {
        await api(`/api/admin/users/${user.id}/plan`, { method: 'POST', body: { plan } });
        modal.close();
        toast('Plan actualizado.', 'success');
        await Promise.all([loadUsers(), loadStats(), loadPayments()]);
      } catch (err) {
        toast(err.message, 'error');
      }
    });
  }

  function openExtraModal(user) {
    const currentGb = (user.extra_space || 0) / (1024 ** 3);
    const foot = document.createElement('div');
    foot.innerHTML = `<button class="btn btn-outline" type="button" data-cancel>Cancelar</button>
      <button class="btn btn-primary" type="button" data-save>Ampliar espacio</button>`;
    const modal = openModal({
      title: 'Ampliar espacio',
      content: `
        <div class="admin-plan-summary">
          <strong>${escapeHtml(user.name)}</strong>
          <span>· Límite actual: ${formatBytes(user.limit)}</span>
        </div>
        <label class="field"><span>Espacio extra (GB)</span>
          <input name="gb" type="number" min="0" step="1" value="${Math.round(currentGb)}" placeholder="Ej. 50">
        </label>
        <p class="admin-modal-note">Se suma al espacio de su plan actual. Usa 0 para quitar el espacio extra.</p>`,
      footer: foot,
    });
    $('[data-cancel]', foot).addEventListener('click', () => modal.close());
    $('[data-save]', foot).addEventListener('click', async () => {
      const gb = Number($('input[name="gb"]', modal.el).value);
      if (!Number.isFinite(gb) || gb < 0) return toast('Ingresa una cantidad válida.', 'error');
      try {
        await api(`/api/admin/users/${user.id}/extra`, { method: 'POST', body: { gb } });
        modal.close();
        toast('Espacio actualizado.', 'success');
        await Promise.all([loadUsers(), loadStats()]);
      } catch (err) {
        toast(err.message, 'error');
      }
    });
  }

  async function toggleBlock(user) {
    const blocking = !user.blocked;
    const ok = await confirmDialog({
      title: blocking ? 'Bloquear usuario' : 'Desbloquear usuario',
      message: blocking
        ? `“${escapeHtml(user.name)}” no podrá iniciar sesión ni acceder a sus archivos hasta que lo desbloquees.`
        : `“${escapeHtml(user.name)}” podrá volver a iniciar sesión y acceder a sus archivos.`,
      confirmText: blocking ? 'Bloquear' : 'Desbloquear',
      danger: blocking,
    });
    if (!ok) return;
    try {
      await api(`/api/admin/users/${user.id}/block`, { method: 'POST', body: { blocked: blocking } });
      toast(blocking ? 'Usuario bloqueado.' : 'Usuario desbloqueado.', 'success');
      await Promise.all([loadUsers(), loadStats()]);
    } catch (err) {
      toast(err.message, 'error');
    }
  }

  async function deleteUser(user) {
    const ok = await confirmDialog({
      title: 'Eliminar usuario',
      message: `Se eliminará la cuenta de “${escapeHtml(user.name)}” junto con TODOS sus archivos. Esta acción no se puede deshacer.`,
      confirmText: 'Eliminar usuario',
      danger: true,
    });
    if (!ok) return;
    try {
      await api(`/api/admin/users/${user.id}`, { method: 'DELETE' });
      toast('Usuario eliminado.', 'success');
      await Promise.all([loadUsers(), loadStats(), loadPayments()]);
    } catch (err) {
      toast(err.message, 'error');
    }
  }

  function openReview(payment, approve) {
    const foot = document.createElement('div');
    foot.innerHTML = `<button class="btn btn-outline" type="button" data-cancel>Cancelar</button>
      <button class="btn ${approve ? 'btn-success' : 'btn-danger'}" type="button" data-confirm>${approve ? 'Aprobar pago' : 'Rechazar pago'}</button>`;
    const modal = openModal({
      title: approve ? 'Aprobar pago' : 'Rechazar pago',
      content: `
        <p class="modal-danger-text">
          ${approve
            ? `Se activará el plan <strong>${escapeHtml(payment.planName)}</strong> para <strong>${escapeHtml(payment.user_name || '')}</strong>.`
            : `Se rechazará el comprobante de <strong>${escapeHtml(payment.user_name || '')}</strong> por <strong>${escapeHtml(payment.planName)}</strong>.`}
        </p>
        <label class="field" style="margin-top:14px"><span>Nota para el usuario <em class="optional">(opcional)</em></span>
          <input name="note" maxlength="300" placeholder="${approve ? 'Ej. Pago verificado' : 'Ej. Comprobante no válido'}">
        </label>`,
      footer: foot,
    });
    $('[data-cancel]', foot).addEventListener('click', () => modal.close());
    $('[data-confirm]', foot).addEventListener('click', async () => {
      const note = $('input[name="note"]', modal.el).value.trim();
      try {
        await api(`/api/admin/payments/${payment.id}/review`, {
          method: 'POST',
          body: { action: approve ? 'approve' : 'reject', note },
        });
        modal.close();
        toast(approve ? 'Pago aprobado y plan activado.' : 'Pago rechazado.', 'success');
        await Promise.all([loadPayments(), loadUsers(), loadStats()]);
      } catch (err) {
        toast(err.message, 'error');
      }
    });
  }

  function bindAdminEvents() {
    /* Tabs */
    $$('.admin-tab').forEach((tab) =>
      tab.addEventListener('click', () => {
        state.tab = tab.dataset.tab;
        $$('.admin-tab').forEach((t) => {
          t.classList.toggle('is-active', t === tab);
          t.setAttribute('aria-selected', String(t === tab));
        });
        $('#tab-users').hidden = state.tab !== 'users';
        $('#tab-payments').hidden = state.tab !== 'payments';
      })
    );

    /* Crear usuario */
    $('#adminCreateUserBtn')?.addEventListener('click', openCreateUserModal);

    /* Buscador de usuarios */
    $('#adminSearch').addEventListener(
      'input',
      debounce(() => {
        state.search = $('#adminSearch').value.trim();
        loadUsers();
      }, 320)
    );

    /* Filtro de pagos */
    const filter = $('#paymentFilter');
    if (filter) {
      filter.value = state.paymentFilter;
      filter.addEventListener('change', () => {
        state.paymentFilter = filter.value;
        loadPayments();
      });
    }

    /* Logout */
    $('#adminLogoutBtn').addEventListener('click', async () => {
      try {
        await api('/api/admin/logout', { method: 'POST' });
      } catch {
        /* ignore */
      }
      window.location.href = '/';
    });

    /* Menú de usuario */
    $('#adminUsersBody').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-user-menu]');
      if (!btn) return;
      e.stopPropagation();
      const user = state.users.find((u) => Number(u.id) === Number(btn.dataset.userMenu));
      if (user) openUserMenu(btn, user);
    });
    document.addEventListener('click', (e) => {
      const menu = $('#adminMenu');
      if (!menu.hidden && !menu.contains(e.target) && !e.target.closest('[data-user-menu]')) closeAdminMenu();
    });
    window.addEventListener('scroll', closeAdminMenu, true);
    window.addEventListener('resize', closeAdminMenu);

    /* Acciones de pagos */
    $('#adminPaymentsList').addEventListener('click', (e) => {
      const approveBtn = e.target.closest('[data-approve]');
      const rejectBtn = e.target.closest('[data-reject]');
      if (!approveBtn && !rejectBtn) return;
      const id = Number((approveBtn || rejectBtn).dataset.approve || (approveBtn || rejectBtn).dataset.reject);
      const payment = state.payments.find((p) => p.id === id);
      if (!payment) return;
      openReview(payment, !!approveBtn);
    });
  }
})();
