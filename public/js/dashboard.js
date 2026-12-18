'use strict';

(function () {
  const {
    $, $$, escapeHtml, formatBytes, formatDate, api, getMe, getConfig, waLink,
    debounce, copyText, toast, openModal, confirmDialog, ICON, fileCategory,
    fileBadge, positionMenu, openPaymentModal, initials,
  } = window.MIDISCO;

  const state = {
    me: null,
    config: null,
    view: localStorage.getItem('midisco-view') === 'list' ? 'list' : 'grid',
    section: 'files',
    folderId: null,
    search: '',
    folders: [],
    files: [],
    loading: true,
  };

  let menuEl = null;
  let dragDepth = 0;

  /* ------------------------------- INIT -------------------------------- */
  init();

  async function init() {
    try {
      const [me, config] = await Promise.all([getMe(), getConfig()]);
      if (!me) {
        window.location.href = '/login';
        return;
      }
      if (me.user.role !== 'user') {
        window.location.href = '/admin';
        return;
      }
      state.me = me;
      state.config = config;
      renderMe();
      bindEvents();
      await loadFolders();
      await loadFiles();

      const upgrade = new URLSearchParams(window.location.search).get('upgrade');
      if (upgrade && config.plans[upgrade] && upgrade !== 'demo') {
        history.replaceState({}, '', '/panel');
        openPaymentModal(upgrade, { onDone: refreshAfterPayment });
      }
    } catch (err) {
      if (err.status === 401 || err.status === 403) {
        window.location.href = '/login';
        return;
      }
      toast(err.message || 'No se pudo cargar el panel.', 'error');
      state.loading = false;
      renderFiles();
    }
  }

  async function refreshMe() {
    try {
      state.me = await api('/api/me');
      renderMe();
    } catch {
      /* ignore */
    }
  }

  async function refreshAfterPayment() {
    await refreshMe();
    if (state.section === 'files' && !state.search) await loadFiles();
  }

  /* ------------------------------ RENDER ME ---------------------------- */
  function renderMe() {
    const { user, plan, limit, usage, pendingPayment } = state.me;
    const initialsName = initials(user.name);

    $('#welcomeName').textContent = `Hola, ${user.name.split(' ')[0]}`;
    $('#userAvatar').textContent = initialsName;
    $('#userName').textContent = user.name;
    $('#ddName').textContent = user.name;
    $('#ddEmail').textContent = user.email || '';
    $('#planName').textContent = plan.name;
    $('#topPlanChip').textContent = `${plan.id === 'demo' ? 'DEMO' : 'PREMIUM'} · ${formatBytes(limit)}`;

    $('#storageUsed').textContent = formatBytes(usage.used);
    $('#storageTotal').textContent = formatBytes(limit);
    $('#storageFiles').textContent = `${usage.files} archivo${usage.files === 1 ? '' : 's'}`;
    $('#storageBar').style.width = `${usage.percent}%`;
    $('#storagePercent').textContent = `${usage.percent}% usado`;
    $('#artPercent').textContent = `${usage.percent}%`;

    $('#sidePercent').textContent = `${usage.percent}%`;
    $('#sideProgressBar').style.width = `${usage.percent}%`;
    $('#sideStorageText').textContent = `${formatBytes(usage.used)} de ${formatBytes(limit)}`;

    $('#pendingPlanChip').hidden = !pendingPayment;
  }

  /* ------------------------------ FOLDERS ------------------------------ */
  async function loadFolders() {
    const data = await api('/api/folders');
    state.folders = data.folders || [];
  }

  function folderChain(folderId) {
    const map = new Map(state.folders.map((f) => [Number(f.id), f]));
    const chain = [];
    let id = folderId;
    const seen = new Set();
    while (id != null && map.has(Number(id)) && !seen.has(Number(id))) {
      const folder = map.get(Number(id));
      chain.unshift(folder);
      seen.add(Number(folder.id));
      id = folder.parent_id;
    }
    return chain;
  }

  function folderDescendantIds(rootId) {
    const ids = new Set([Number(rootId)]);
    let changed = true;
    while (changed) {
      changed = false;
      for (const folder of state.folders) {
        if (folder.parent_id != null && ids.has(Number(folder.parent_id)) && !ids.has(Number(folder.id))) {
          ids.add(Number(folder.id));
          changed = true;
        }
      }
    }
    return ids;
  }

  function folderTreeOptions(excludeId = null) {
    const excluded = excludeId != null ? folderDescendantIds(excludeId) : new Set();
    const children = new Map();
    for (const folder of state.folders) {
      if (excluded.has(Number(folder.id))) continue;
      const key = folder.parent_id == null ? 'root' : Number(folder.parent_id);
      if (!children.has(key)) children.set(key, []);
      children.get(key).push(folder);
    }
    const out = [];
    const walk = (parentKey, depth) => {
      const list = (children.get(parentKey) || []).sort((a, b) => a.name.localeCompare(b.name, 'es'));
      for (const folder of list) {
        out.push({ ...folder, depth });
        walk(Number(folder.id), depth + 1);
      }
    };
    walk('root', 0);
    return out;
  }

  /* -------------------------------- FILES ------------------------------ */
  async function loadFiles() {
    state.loading = true;
    renderFiles();
    try {
      const params = new URLSearchParams();
      if (state.search) {
        params.set('search', state.search);
      } else if (state.section === 'trash') {
        params.set('section', 'trash');
      } else if (state.section === 'shared') {
        params.set('section', 'shared');
      } else if (state.folderId != null) {
        params.set('folder', String(state.folderId));
      }
      const qs = params.toString();
      const data = await api(`/api/files${qs ? `?${qs}` : ''}`);
      state.files = data.files || [];
    } catch (err) {
      if (err.status === 401) return (window.location.href = '/login');
      toast(err.message || 'No se pudieron cargar tus archivos.', 'error');
      state.files = [];
    } finally {
      state.loading = false;
      renderBreadcrumb();
      renderFiles();
    }
  }

  function fileById(id) {
    return state.files.find((f) => f.id === id) || null;
  }

  function folderById(id) {
    return state.folders.find((f) => Number(f.id) === Number(id)) || null;
  }

  function visibleFolders() {
    if (state.section !== 'files' || state.search) return [];
    return state.folders
      .filter((f) => (f.parent_id == null ? state.folderId == null : Number(f.parent_id) === Number(state.folderId)))
      .sort((a, b) => a.name.localeCompare(b.name, 'es'));
  }

  function renderBreadcrumb() {
    const el = $('#breadcrumb');
    if (state.section === 'trash') {
      el.innerHTML = `<button type="button" data-folder="">Mi disco</button><span class="crumb-sep">›</span><span class="crumb-static">Papelera</span>`;
    } else if (state.section === 'shared') {
      el.innerHTML = `<button type="button" data-folder="">Mi disco</button><span class="crumb-sep">›</span><span class="crumb-static">Compartidos</span>`;
    } else if (state.search) {
      el.innerHTML = `<button type="button" data-folder="">Mi disco</button><span class="crumb-sep">›</span><span class="crumb-static">Búsqueda</span>`;
    } else {
      const chain = folderChain(state.folderId);
      const parts = [`<button type="button" data-folder="">Mi disco</button>`];
      for (const folder of chain) {
        parts.push('<span class="crumb-sep">›</span>');
        parts.push(`<button type="button" data-folder="${folder.id}">${escapeHtml(folder.name)}</button>`);
      }
      el.innerHTML = parts.join('');
    }

    const subtitle = $('#filesSubtitle');
    if (state.search) subtitle.textContent = `Resultados para “${state.search}”`;
    else if (state.section === 'trash') subtitle.textContent = 'Archivos eliminados · puedes restaurarlos';
    else if (state.section === 'shared') subtitle.textContent = 'Archivos compartidos con enlace';
    else if (state.folderId != null) subtitle.textContent = 'Carpeta';
    else subtitle.textContent = 'Todos tus archivos';
  }

  function emptyState(kind) {
    const map = {
      files: {
        icon: ICON.folder(40),
        title: 'Tu disco está vacío',
        text: 'Sube tu primer archivo y empieza a guardarlo todo en la nube.',
        action: '<button class="btn btn-primary" data-empty-upload>Subir archivos</button>',
      },
      folder: {
        icon: ICON.folder(40),
        title: 'Esta carpeta está vacía',
        text: 'Arrastra archivos aquí o usa el botón Subir archivos.',
        action: '<button class="btn btn-primary" data-empty-upload>Subir archivos</button>',
      },
      search: {
        icon: ICON.eye,
        title: 'Sin resultados',
        text: `No encontramos archivos que coincidan con “${escapeHtml(state.search)}”.`,
        action: '',
      },
      trash: {
        icon: ICON.trash,
        title: 'La papelera está vacía',
        text: 'Los archivos que elimines aparecerán aquí y podrás restaurarlos.',
        action: '',
      },
      shared: {
        icon: ICON.share,
        title: 'Aún no compartes nada',
        text: 'Comparte un archivo con enlace desde el menú de opciones de cada archivo.',
        action: '',
      },
    };
    const item = map[kind] || map.files;
    return `<div class="empty-state">
      <div class="empty-state-art">${item.icon}</div>
      <h3>${item.title}</h3>
      <p>${item.text}</p>
      ${item.action}
    </div>`;
  }

  function thumbFor(file) {
    const category = fileCategory(file.ext);
    if (category === 'image' && file.preview === 'image') {
      return `<div class="file-thumb"><img src="/api/files/${file.id}/preview" alt="" loading="lazy"></div>`;
    }
    if (category === 'video') {
      return `<div class="file-thumb file-thumb--video">
        <span class="file-thumb-icon">
          <svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="16" rx="3"/><path d="m10 9 5 3-5 3z"/></svg>
          <span>Video</span>
        </span>
      </div>`;
    }
    return `<div class="file-thumb">
      <span class="file-thumb-icon">${fileBadge(file.ext)}<span>${escapeHtml(categoryLabel(file.ext))}</span></span>
    </div>`;
  }

  function categoryLabel(ext) {
    const labels = {
      pdf: 'PDF', word: 'Word', excel: 'Excel', ppt: 'PowerPoint', image: 'Imagen',
      video: 'Video', audio: 'Audio', archive: 'Comprimido', text: 'Texto', generic: 'Archivo',
    };
    return labels[fileCategory(ext)] || 'Archivo';
  }

  function fileCard(file) {
    return `<article class="file-card" data-file-id="${file.id}">
      <button class="file-menu-btn" type="button" data-menu aria-label="Opciones de ${escapeHtml(file.name)}">${ICON.dots}</button>
      <div class="file-open" tabindex="0" role="button" aria-label="Abrir ${escapeHtml(file.name)}">
        ${thumbFor(file)}
        <div class="file-info">
          <p class="file-name" title="${escapeHtml(file.name)}">${escapeHtml(file.name)}</p>
          <p class="file-meta">${formatBytes(file.size)} · ${formatDate(file.created_at)}</p>
        </div>
      </div>
    </article>`;
  }

  function folderCard(folder) {
    return `<article class="file-card file-card--folder" data-folder-id="${folder.id}">
      <button class="file-menu-btn" type="button" data-folder-menu aria-label="Opciones de ${escapeHtml(folder.name)}">${ICON.dots}</button>
      <div class="file-thumb file-thumb--folder">${ICON.folder(44)}</div>
      <div class="file-info">
        <p class="file-name" title="${escapeHtml(folder.name)}">${escapeHtml(folder.name)}</p>
        <p class="file-meta">Carpeta</p>
      </div>
    </article>`;
  }

  function fileRow(file) {
    return `<div class="file-row" data-file-id="${file.id}">
      <div class="file-row-main">
        ${fileBadge(file.ext)}
        <div class="file-row-title">
          <strong title="${escapeHtml(file.name)}">${escapeHtml(file.name)}</strong>
          <span>${formatDate(file.created_at, true)}</span>
        </div>
      </div>
      <span class="file-row-size">${formatBytes(file.size)}</span>
      <span class="file-row-date">${formatDate(file.created_at)}</span>
      <button class="file-menu-btn" type="button" data-menu aria-label="Opciones de ${escapeHtml(file.name)}">${ICON.dots}</button>
    </div>`;
  }

  function folderRow(folder) {
    return `<div class="file-row" data-folder-id="${folder.id}">
      <div class="file-row-main">
        <span class="folder-badge">${ICON.folder(18)}</span>
        <div class="file-row-title"><strong>${escapeHtml(folder.name)}</strong><span>Carpeta</span></div>
      </div>
      <span class="file-row-size">—</span>
      <span class="file-row-date">${formatDate(folder.created_at)}</span>
      <button class="file-menu-btn" type="button" data-folder-menu aria-label="Opciones de ${escapeHtml(folder.name)}">${ICON.dots}</button>
    </div>`;
  }

  function renderFiles() {
    const area = $('#filesArea');
    const footer = $('#filesFooter');
    if (state.loading) {
      area.innerHTML = '<div class="files-loading"><span class="spinner"></span> Cargando tus archivos...</div>';
      footer.hidden = true;
      return;
    }

    const folders = visibleFolders();
    const files = state.files;
    const total = folders.length + files.length;

    if (!total) {
      let kind = 'files';
      if (state.search) kind = 'search';
      else if (state.section === 'trash') kind = 'trash';
      else if (state.section === 'shared') kind = 'shared';
      else if (state.folderId != null) kind = 'folder';
      area.innerHTML = emptyState(kind);
      footer.hidden = true;
      return;
    }

    if (state.view === 'grid') {
      let html = '';
      if (folders.length) {
        html += `<div class="files-section-label">Carpetas · ${folders.length}</div>`;
        html += `<div class="file-grid">${folders.map(folderCard).join('')}</div>`;
      }
      if (files.length) {
        html += `<div class="files-section-label">Archivos · ${files.length}</div>`;
        html += `<div class="file-grid">${files.map(fileCard).join('')}</div>`;
      }
      area.innerHTML = html;
    } else {
      const rows = [...folders.map(folderRow), ...files.map(fileRow)].join('');
      area.innerHTML = `<div class="file-list">
        <div class="file-list-head"><span>Nombre</span><span>Tamaño</span><span>Subido</span><span></span></div>
        ${rows}
      </div>`;
    }

    const totalSize = files.reduce((acc, f) => acc + Number(f.size || 0), 0);
    footer.hidden = false;
    footer.innerHTML = `<span>${total} elemento${total === 1 ? '' : 's'}${state.search ? ' encontrados' : ''}${state.section === 'trash' ? ' en papelera' : ''}</span>
      <span>${state.section === 'trash' ? 'Restaura lo que necesites' : formatBytes(totalSize)}</span>`;
  }

  /* ------------------------------- MENÚS ------------------------------- */
  function closeMenu() {
    if (menuEl) {
      menuEl.remove();
      menuEl = null;
    }
  }

  function buildMenu(anchor, items, onAction) {
    closeMenu();
    menuEl = document.createElement('div');
    menuEl.className = 'file-menu';
    menuEl.innerHTML = items
      .map((item) =>
        item.sep
          ? '<div class="file-menu-sep"></div>'
          : `<button class="file-menu-item ${item.danger ? 'file-menu-item--danger' : ''}" type="button" data-action="${item.action}">${item.icon}<span>${item.label}</span></button>`
      )
      .join('');
    document.body.appendChild(menuEl);
    positionMenu(menuEl, anchor);
    $$('[data-action]', menuEl).forEach((btn) =>
      btn.addEventListener('click', () => {
        const action = btn.dataset.action;
        closeMenu();
        onAction(action);
      })
    );
  }

  function openFileMenu(anchor, file) {
    const inTrash = state.section === 'trash';
    const items = [];
    if (inTrash) {
      items.push({ action: 'restore', label: 'Restaurar', icon: ICON.restore });
      items.push({ sep: true });
      items.push({ action: 'delete-forever', label: 'Eliminar definitivamente', icon: ICON.trash, danger: true });
    } else {
      if (file.preview) items.push({ action: 'preview', label: 'Previsualizar', icon: ICON.eye });
      items.push({ action: 'download', label: 'Descargar', icon: ICON.download });
      items.push({ action: 'share', label: 'Compartir', icon: ICON.share });
      items.push({ action: 'rename', label: 'Renombrar', icon: ICON.edit });
      items.push({ action: 'move', label: 'Mover', icon: ICON.move });
      items.push({ sep: true });
      items.push({ action: 'delete', label: 'Eliminar', icon: ICON.trash, danger: true });
    }
    buildMenu(anchor, items, (action) => handleFileAction(action, file));
  }

  function openFolderMenu(anchor, folder) {
    buildMenu(
      anchor,
      [
        { action: 'open', label: 'Abrir carpeta', icon: ICON.folder(16) },
        { action: 'rename', label: 'Renombrar', icon: ICON.edit },
        { action: 'move', label: 'Mover', icon: ICON.move },
        { sep: true },
        { action: 'delete', label: 'Eliminar carpeta', icon: ICON.trash, danger: true },
      ],
      (action) => handleFolderAction(action, folder)
    );
  }

  /* ------------------------------ ACCIONES ----------------------------- */
  async function handleFileAction(action, file) {
    if (action === 'preview') return openPreview(file);
    if (action === 'download') {
      window.location.href = `/api/files/${file.id}/download`;
      return;
    }
    if (action === 'share') return openShare(file);
    if (action === 'rename') return openRename(file, 'file');
    if (action === 'move') return openMove(file, 'file');
    if (action === 'delete') {
      const ok = await confirmDialog({
        title: 'Eliminar archivo',
        message: `“${escapeHtml(file.name)}” se moverá a la papelera. Podrás restaurarlo después.`,
        confirmText: 'Eliminar',
        danger: true,
      });
      if (!ok) return;
      try {
        await api(`/api/files/${file.id}`, { method: 'DELETE' });
        toast('Archivo movido a la papelera.', 'success');
        await loadFiles();
      } catch (err) {
        toast(err.message, 'error');
      }
      return;
    }
    if (action === 'restore') {
      try {
        await api(`/api/files/${file.id}/restore`, { method: 'POST' });
        toast('Archivo restaurado.', 'success');
        await loadFiles();
      } catch (err) {
        toast(err.message, 'error');
      }
      return;
    }
    if (action === 'delete-forever') {
      const ok = await confirmDialog({
        title: 'Eliminar definitivamente',
        message: `“${escapeHtml(file.name)}” se eliminará para siempre. Esta acción no se puede deshacer.`,
        confirmText: 'Eliminar para siempre',
        danger: true,
      });
      if (!ok) return;
      try {
        await api(`/api/files/${file.id}?permanent=1`, { method: 'DELETE' });
        toast('Archivo eliminado definitivamente.', 'success');
        await refreshMe();
        await loadFiles();
      } catch (err) {
        toast(err.message, 'error');
      }
    }
  }

  async function handleFolderAction(action, folder) {
    if (action === 'open') return openFolder(folder.id);
    if (action === 'rename') return openRename(folder, 'folder');
    if (action === 'move') return openMove(folder, 'folder');
    if (action === 'delete') {
      const count = state.folders.filter((f) => Number(f.parent_id) === Number(folder.id)).length;
      const ok = await confirmDialog({
        title: 'Eliminar carpeta',
        message: `La carpeta “${escapeHtml(folder.name)}” se eliminará y sus archivos se moverán a la papelera.${count ? ' También se eliminarán sus subcarpetas.' : ''}`,
        confirmText: 'Eliminar carpeta',
        danger: true,
      });
      if (!ok) return;
      try {
        await api(`/api/folders/${folder.id}`, { method: 'DELETE' });
        toast('Carpeta eliminada.', 'success');
        if (state.folderId === folder.id) state.folderId = folder.parent_id ?? null;
        await loadFolders();
        await loadFiles();
      } catch (err) {
        toast(err.message, 'error');
      }
    }
  }

  function openFolder(id) {
    state.section = 'files';
    state.folderId = Number(id);
    state.search = '';
    $('#globalSearch').value = '';
    $('#searchClear').hidden = true;
    syncSectionButtons();
    loadFiles();
  }

  /* ------------------------------ MODALES ------------------------------ */
  function openPreview(file) {
    let body = '';
    if (file.preview === 'image') {
      body = `<img src="/api/files/${file.id}/preview" alt="${escapeHtml(file.name)}">`;
    } else if (file.preview === 'pdf') {
      body = `<iframe src="/api/files/${file.id}/preview" title="${escapeHtml(file.name)}"></iframe>`;
    } else if (file.preview === 'video') {
      body = `<video controls playsinline src="/api/files/${file.id}/preview"></video>`;
    } else if (file.preview === 'audio') {
      body = `<div class="preview-audio">${fileBadge(file.ext)}<audio controls src="/api/files/${file.id}/preview"></audio></div>`;
    } else {
      body = `<div class="preview-no-preview">${fileBadge(file.ext)}<p>Este tipo de archivo no se puede previsualizar. Descárgalo para abrirlo.</p></div>`;
    }

    const shell = `<div class="preview-shell">
      <div class="preview-head">
        ${fileBadge(file.ext)}
        <div class="preview-head-info">
          <strong title="${escapeHtml(file.name)}">${escapeHtml(file.name)}</strong>
          <span>${formatBytes(file.size)} · ${formatDate(file.created_at)}</span>
        </div>
        <div class="preview-head-actions">
          <a class="icon-btn" href="/api/files/${file.id}/download" title="Descargar" aria-label="Descargar">${ICON.download}</a>
          <button class="modal-close" type="button" data-close-preview aria-label="Cerrar">&times;</button>
        </div>
      </div>
      <div class="preview-body">${body}</div>
    </div>`;

    const modal = openModal({ content: shell, size: 'modal--preview' });
    modal.modalEl.classList.add('modal--preview');
    $('[data-close-preview]', modal.el).addEventListener('click', () => modal.close());
  }

  async function openShare(file) {
    try {
      const data = await api(`/api/files/${file.id}/share`, { method: 'POST' });
      const waText = `Te comparto un archivo desde MI DISCO: ${data.url}`;
      const modal = openModal({
        title: 'Compartir archivo',
        content: `
          <p class="share-note" style="margin:0 0 12px">Cualquier persona con este enlace podrá ver y descargar el archivo.</p>
          <div class="share-link-box">
            <input readonly value="${escapeHtml(data.url)}" aria-label="Enlace para compartir">
            <button class="btn btn-primary btn-sm" type="button" data-copy-link>Copiar</button>
          </div>
          <div class="share-actions-stack">
            <a class="btn btn-whatsapp btn-block" href="${waLink(state.config.whatsappNumber, waText)}" target="_blank" rel="noopener">Compartir por WhatsApp</a>
            <button class="btn btn-danger-ghost btn-block" type="button" data-revoke>Dejar de compartir</button>
          </div>`,
      });
      $('[data-copy-link]', modal.el).addEventListener('click', async () => {
        const ok = await copyText(data.url);
        toast(ok ? 'Enlace copiado.' : 'No se pudo copiar el enlace.', ok ? 'success' : 'error');
        if (ok) await loadFiles();
      });
      $('[data-revoke]', modal.el).addEventListener('click', async () => {
        try {
          await api(`/api/files/${file.id}/share`, { method: 'DELETE' });
          modal.close();
          toast('Enlace desactivado.', 'success');
          await loadFiles();
        } catch (err) {
          toast(err.message, 'error');
        }
      });
      await loadFiles();
    } catch (err) {
      toast(err.message, 'error');
    }
  }

  function modalForm({ title, label, value = '', placeholder = '', confirmText = 'Guardar' }) {
    const foot = document.createElement('div');
    foot.innerHTML = `<button class="btn btn-outline" type="button" data-cancel>Cancelar</button>
      <button class="btn btn-primary" type="button" data-confirm>${escapeHtml(confirmText)}</button>`;
    const modal = openModal({
      title,
      content: `<form class="form" data-form>
        <label class="field"><span>${escapeHtml(label)}</span>
          <input name="value" value="${escapeHtml(value)}" placeholder="${escapeHtml(placeholder)}" maxlength="180" required>
        </label>
        <p class="form-error" data-error hidden></p>
      </form>`,
      footer: foot,
    });
    const input = $('input[name="value"]', modal.el);
    input.focus();
    input.select();
    const errorEl = $('[data-error]', modal.el);
    const submit = async () => {
      const val = input.value.trim();
      if (!val) {
        errorEl.textContent = 'Escribe un nombre.';
        errorEl.hidden = false;
        return;
      }
      try {
        await modal.onSubmit(val);
        modal.close();
      } catch (err) {
        errorEl.textContent = err.message;
        errorEl.hidden = false;
      }
    };
    $('[data-confirm]', foot).addEventListener('click', submit);
    $('[data-cancel]', foot).addEventListener('click', () => modal.close());
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        submit();
      }
    });
    return modal;
  }

  function openRename(item, kind) {
    const modal = modalForm({
      title: kind === 'folder' ? 'Renombrar carpeta' : 'Renombrar archivo',
      label: 'Nuevo nombre',
      value: item.name,
      confirmText: 'Guardar',
    });
    modal.onSubmit = async (value) => {
      if (kind === 'folder') await api(`/api/folders/${item.id}`, { method: 'PATCH', body: { name: value } });
      else await api(`/api/files/${item.id}`, { method: 'PATCH', body: { name: value } });
      toast('Nombre actualizado.', 'success');
      if (kind === 'folder') await loadFolders();
      await loadFiles();
    };
  }

  function openMove(item, kind) {
    const selected = kind === 'folder' ? item.parent_id : item.folder_id;
    const options = folderTreeOptions(kind === 'folder' ? item.id : null);
    const picker = `
      <div class="folder-picker">
        <button type="button" class="folder-option ${selected == null ? 'is-selected' : ''}" data-value="">
          ${ICON.folder(17)}<span>Mi disco (raíz)</span>
        </button>
        ${options.map((folder) => `
          <button type="button" class="folder-option ${Number(selected) === Number(folder.id) ? 'is-selected' : ''}" data-value="${folder.id}" style="padding-left:${11 + folder.depth * 18}px">
            ${ICON.folder(17)}<span>${escapeHtml(folder.name)}</span>
          </button>`).join('')}
      </div>`;
    const foot = document.createElement('div');
    foot.innerHTML = `<button class="btn btn-outline" type="button" data-cancel>Cancelar</button>
      <button class="btn btn-primary" type="button" data-move>Mover aquí</button>`;
    const modal = openModal({
      title: kind === 'folder' ? 'Mover carpeta' : 'Mover archivo',
      content: `<p class="share-note" style="margin:0">Elige la carpeta de destino.</p>${picker}`,
      footer: foot,
    });
    let chosen = selected == null ? '' : String(selected);
    $$('.folder-option', modal.el).forEach((btn) =>
      btn.addEventListener('click', () => {
        chosen = btn.dataset.value;
        $$('.folder-option', modal.el).forEach((b) => b.classList.toggle('is-selected', b === btn));
      })
    );
    $('[data-cancel]', foot).addEventListener('click', () => modal.close());
    $('[data-move]', foot).addEventListener('click', async () => {
      try {
        const value = chosen === '' ? null : Number(chosen);
        if (kind === 'folder') await api(`/api/folders/${item.id}`, { method: 'PATCH', body: { parent_id: value } });
        else await api(`/api/files/${item.id}`, { method: 'PATCH', body: { folder_id: value } });
        modal.close();
        toast('Se movió correctamente.', 'success');
        if (kind === 'folder') await loadFolders();
        await loadFiles();
      } catch (err) {
        toast(err.message, 'error');
      }
    });
  }

  function openNewFolder() {
    const modal = modalForm({
      title: 'Nueva carpeta',
      label: 'Nombre de la carpeta',
      placeholder: 'Ej. Documentos 2026',
      confirmText: 'Crear carpeta',
    });
    modal.onSubmit = async (value) => {
      await api('/api/folders', { method: 'POST', body: { name: value, parent_id: state.folderId } });
      toast('Carpeta creada.', 'success');
      await loadFolders();
      await loadFiles();
    };
  }

  function openPlansModal() {
    const ids = ['premium100', 'premium200', 'premium500'];
    const plans = ids.map((id) => state.config.plans[id]).filter(Boolean);
    const content = `
      <p class="share-note" style="margin:0 0 14px">Elige el plan que necesitas. Pagas por Yape o Plin y el Super Admin activa tu espacio.</p>
      <div class="plan-mini-grid">
        ${plans.map((plan) => `
          <button class="plan-mini" type="button" data-choose="${plan.id}">
            <span class="plan-mini-icon">${ICON.cloud(20)}</span>
            <span class="plan-mini-copy"><strong>${plan.name}</strong><span>${plan.gb} GB de espacio</span></span>
            <em>${plan.priceText}</em>
          </button>`).join('')}
      </div>
      <p class="payment-note">Precios por año · Pago con Yape o Plin</p>`;
    const modal = openModal({ title: 'Mejora tu plan', content });
    $$('[data-choose]', modal.el).forEach((btn) =>
      btn.addEventListener('click', () => {
        modal.close();
        openPaymentModal(btn.dataset.choose, { onDone: refreshAfterPayment });
      })
    );
  }

  /* ------------------------------ SUBIDAS ------------------------------ */
  function uploadCard(fileCount) {
    const root = $('#uploadRoot');
    const card = document.createElement('div');
    card.className = 'upload-card';
    card.innerHTML = `<div class="upload-head"><span>Subiendo ${fileCount} archivo${fileCount === 1 ? '' : 's'}...</span><strong>0%</strong></div>
      <div class="progress progress--sm"><span style="width:0%"></span></div>
      <p class="upload-sub">No cierres esta ventana.</p>`;
    root.appendChild(card);
    return {
      progress(percent) {
        $('.upload-head strong', card).textContent = `${percent}%`;
        $('.progress > span', card).style.width = `${percent}%`;
      },
      done(message) {
        $('.upload-head span', card).textContent = message;
        $('.upload-head strong', card).textContent = '100%';
        $('.progress > span', card).style.width = '100%';
        $('.upload-sub', card).textContent = '¡Listo!';
        setTimeout(() => card.remove(), 1600);
      },
      fail(message) {
        $('.upload-head span', card).textContent = message;
        $('.upload-head strong', card).textContent = '—';
        $('.progress > span', card).style.background = 'var(--danger)';
        $('.upload-sub', card).textContent = 'Intenta de nuevo.';
        setTimeout(() => card.remove(), 3600);
      },
    };
  }

  function askDuplicateAction(names) {
    return new Promise((resolve) => {
      const foot = document.createElement('div');
      foot.innerHTML = `<button class="btn btn-outline" type="button" data-cancel>Cancelar</button>
        <button class="btn btn-outline" type="button" data-copy>Subir como copia</button>
        <button class="btn btn-danger" type="button" data-replace>Reemplazar</button>`;
      const modal = openModal({
        title: 'Ya existe un archivo con ese nombre',
        content: `
          <p class="modal-danger-text">En esta carpeta ya existe${names.length === 1 ? ' un archivo' : 'n archivos'} con el mismo nombre:</p>
          <ul class="conflict-list">${names.map((name) => `<li>${escapeHtml(name)}</li>`).join('')}</ul>
          <p class="admin-modal-note"><strong>Reemplazar</strong> elimina definitivamente la versión anterior. <strong>Subir como copia</strong> conserva ambas y la nueva se guarda como “… (1)”.</p>`,
        footer: foot,
        onClose: () => resolve(null),
      });
      foot.querySelector('[data-cancel]').addEventListener('click', () => modal.close());
      foot.querySelector('[data-copy]').addEventListener('click', () => {
        resolve('copy');
        modal.close();
      });
      foot.querySelector('[data-replace]').addEventListener('click', () => {
        resolve('replace');
        modal.close();
      });
    });
  }

  async function uploadFiles(fileList) {
    const files = Array.from(fileList || []);
    if (!files.length) return;
    if (files.length > 20) {
      toast('Puedes subir hasta 20 archivos a la vez.', 'warning');
      return;
    }

    const targetFolder = state.section === 'files' && !state.search ? state.folderId : null;
    let duplicateAction = 'copy';
    let conflicts = [];
    try {
      const listing = await api(`/api/files${targetFolder != null ? `?folder=${targetFolder}` : ''}`);
      const existing = new Set(listing.files.map((f) => f.name.toLowerCase()));
      const seen = new Set();
      conflicts = files
        .map((f) => f.name)
        .filter((name) => {
          const key = name.toLowerCase();
          if (!existing.has(key) || seen.has(key)) return false;
          seen.add(key);
          return true;
        });
    } catch {
      /* si falla la consulta, se sube como copia */
    }

    if (conflicts.length) {
      const choice = await askDuplicateAction(conflicts);
      if (!choice) return;
      duplicateAction = choice;
    }

    const fd = new FormData();
    for (const file of files) fd.append('files', file, file.name);

    const params = new URLSearchParams();
    if (targetFolder != null) params.set('folder', String(targetFolder));
    if (duplicateAction === 'replace') {
      params.set('duplicate_action', 'replace');
      params.set('replace_names', JSON.stringify(conflicts));
    }
    const qs = params.toString();

    const ui = uploadCard(files.length);
    const xhr = new XMLHttpRequest();
    xhr.open('POST', '/api/files/upload' + (qs ? `?${qs}` : ''));
    xhr.withCredentials = true;
    xhr.upload.addEventListener('progress', (e) => {
      if (e.lengthComputable) ui.progress(Math.round((e.loaded / e.total) * 100));
    });
    xhr.addEventListener('load', async () => {
      let data = {};
      try {
        data = JSON.parse(xhr.responseText || '{}');
      } catch {
        /* ignore */
      }
      if (xhr.status >= 200 && xhr.status < 300) {
        ui.done('¡Archivos subidos!');
        const count = (data.files || []).length || files.length;
        const replaced = Number(data.replaced || 0);
        toast(
          replaced
            ? `${count} archivo(s) subido(s). ${replaced} reemplazado(s).`
            : `${count} archivo(s) subido(s) correctamente.`,
          'success'
        );
        await refreshMe();
        if (state.section === 'files') await loadFiles();
      } else {
        ui.fail('Error al subir');
        if (xhr.status === 413 && data.code === 'NO_SPACE') {
          toast('No tienes espacio suficiente, mejora tu plan', 'error', 6500);
        } else if (xhr.status === 401) {
          window.location.href = '/login';
        } else {
          toast(data.error || 'No se pudieron subir los archivos.', 'error');
        }
      }
    });
    xhr.addEventListener('error', () => {
      ui.fail('Sin conexión');
      toast('No se pudo conectar con el servidor.', 'error');
    });
    xhr.send(fd);
  }

  /* ------------------------------- EVENTOS ----------------------------- */
  function syncSectionButtons() {
    $$('.side-link').forEach((btn) => {
      btn.classList.toggle('is-active', btn.dataset.section === (state.search ? 'files' : state.section));
    });
  }

  function bindEvents() {
    /* Secciones */
    $$('.side-link').forEach((btn) =>
      btn.addEventListener('click', () => {
        state.section = btn.dataset.section;
        state.folderId = null;
        state.search = '';
        $('#globalSearch').value = '';
        $('#searchClear').hidden = true;
        syncSectionButtons();
        loadFiles();
      })
    );

    /* Vista cuadrícula / lista */
    $$('[data-view]').forEach((btn) =>
      btn.addEventListener('click', () => {
        state.view = btn.dataset.view;
        localStorage.setItem('midisco-view', state.view);
        $$('[data-view]').forEach((b) => b.classList.toggle('is-active', b === btn));
        renderFiles();
      })
    );
    $$('[data-view]').forEach((b) => b.classList.toggle('is-active', b.dataset.view === state.view));

    /* Breadcrumb */
    $('#breadcrumb').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-folder]');
      if (!btn) return;
      state.section = 'files';
      state.folderId = btn.dataset.folder === '' ? null : Number(btn.dataset.folder);
      state.search = '';
      $('#globalSearch').value = '';
      $('#searchClear').hidden = true;
      syncSectionButtons();
      loadFiles();
    });

    /* Buscador */
    const search = $('#globalSearch');
    const doSearch = debounce(() => {
      state.search = search.value.trim();
      $('#searchClear').hidden = !state.search;
      if (state.search) {
        state.section = 'files';
        syncSectionButtons();
      }
      loadFiles();
    }, 320);
    search.addEventListener('input', doSearch);
    $('#searchClear').addEventListener('click', () => {
      search.value = '';
      state.search = '';
      $('#searchClear').hidden = true;
      loadFiles();
    });

    /* Subida */
    $('#uploadBtn').addEventListener('click', () => $('#fileInput').click());
    $('#fileInput').addEventListener('change', (e) => {
      uploadFiles(e.target.files);
      e.target.value = '';
    });

    /* Nueva carpeta */
    $('#newFolderBtn').addEventListener('click', openNewFolder);

    /* Planes */
    $('#upgradeBtn').addEventListener('click', openPlansModal);
    $('#upgradeSideBtn').addEventListener('click', openPlansModal);
    $('#myPlanBtn').addEventListener('click', () => {
      $('#userDropdown').hidden = true;
      $('#miPlan').scrollIntoView({ behavior: 'smooth', block: 'start' });
    });

    /* Menú de usuario */
    const userBtn = $('#userBtn');
    const dropdown = $('#userDropdown');
    userBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      dropdown.hidden = !dropdown.hidden;
      userBtn.setAttribute('aria-expanded', String(!dropdown.hidden));
    });
    document.addEventListener('click', (e) => {
      if (!dropdown.hidden && !e.target.closest('.user-menu')) dropdown.hidden = true;
    });

    /* Logout */
    $('#logoutBtn').addEventListener('click', async () => {
      try {
        await api('/api/logout', { method: 'POST' });
      } catch {
        /* ignore */
      }
      window.location.href = '/';
    });

    /* Click en archivos / carpetas / menús */
    const area = $('#filesArea');
    area.addEventListener('click', (e) => {
      const menuBtn = e.target.closest('[data-menu]');
      if (menuBtn) {
        e.stopPropagation();
        const card = menuBtn.closest('[data-file-id]');
        const file = card && fileById(card.dataset.fileId);
        if (file) openFileMenu(menuBtn, file);
        return;
      }
      const folderMenuBtn = e.target.closest('[data-folder-menu]');
      if (folderMenuBtn) {
        e.stopPropagation();
        const card = folderMenuBtn.closest('[data-folder-id]');
        const folder = card && folderById(card.dataset.folderId);
        if (folder) openFolderMenu(folderMenuBtn, folder);
        return;
      }
      const uploadBtn = e.target.closest('[data-empty-upload]');
      if (uploadBtn) {
        $('#fileInput').click();
        return;
      }
      const folderCard = e.target.closest('[data-folder-id]');
      if (folderCard) {
        openFolder(folderCard.dataset.folderId);
        return;
      }
      const fileCardEl = e.target.closest('[data-file-id]');
      if (fileCardEl) {
        const file = fileById(fileCardEl.dataset.fileId);
        if (file) openPreview(file);
      }
    });
    area.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      if (e.target.closest('[data-menu], [data-folder-menu]')) return;
      const folderCard = e.target.closest('[data-folder-id]');
      if (folderCard) {
        e.preventDefault();
        openFolder(folderCard.dataset.folderId);
        return;
      }
      const fileCardEl = e.target.closest('[data-file-id]');
      if (fileCardEl) {
        e.preventDefault();
        const file = fileById(fileCardEl.dataset.fileId);
        if (file) openPreview(file);
      }
    });

    /* Cerrar menú flotante */
    document.addEventListener('click', (e) => {
      if (menuEl && !menuEl.contains(e.target) && !e.target.closest('[data-menu], [data-folder-menu]')) closeMenu();
    });
    window.addEventListener('scroll', closeMenu, true);
    window.addEventListener('resize', closeMenu);

    /* Drag & drop */
    const overlay = $('#dropOverlay');
    const hasFiles = (e) => e.dataTransfer && Array.from(e.dataTransfer.types || []).includes('Files');
    document.addEventListener('dragenter', (e) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      dragDepth += 1;
      overlay.hidden = false;
    });
    document.addEventListener('dragover', (e) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
    });
    document.addEventListener('dragleave', () => {
      if (!dragDepth) return;
      dragDepth = Math.max(0, dragDepth - 1);
      if (!dragDepth) overlay.hidden = true;
    });
    document.addEventListener('drop', (e) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      dragDepth = 0;
      overlay.hidden = true;
      uploadFiles(e.dataTransfer.files);
    });
  }
})();
