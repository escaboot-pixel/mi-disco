'use strict';

(function () {
  const { $, escapeHtml, formatBytes, formatDate, api, fileBadge, ICON } = window.MIDISCO;

  const card = $('#shareCard');
  const match = /^\/s\/([^/]+)\/?$/.exec(window.location.pathname);
  const token = match ? decodeURIComponent(match[1]) : '';

  if (!token) {
    renderError('Enlace no válido.');
  } else {
    load();
  }

  function renderError(message) {
    card.innerHTML = `<div class="empty-state">
      <div class="empty-state-art">${ICON.eye}</div>
      <h3>No pudimos abrir este enlace</h3>
      <p>${escapeHtml(message)}</p>
      <a class="btn btn-primary" href="/">Ir a MI DISCO</a>
    </div>`;
  }

  async function load() {
    try {
      const data = await api(`/api/share/${encodeURIComponent(token)}`);
      const file = data.file;
      const title = file.name;
      document.title = `${title} · MI DISCO`;

      let preview = '';
      if (file.preview === 'image') {
        preview = `<img src="/api/share/${encodeURIComponent(token)}/preview" alt="${escapeHtml(title)}">`;
      } else if (file.preview === 'pdf') {
        preview = `<iframe src="/api/share/${encodeURIComponent(token)}/preview" title="${escapeHtml(title)}"></iframe>`;
      } else if (file.preview === 'video') {
        preview = `<video controls playsinline src="/api/share/${encodeURIComponent(token)}/preview"></video>`;
      } else if (file.preview === 'audio') {
        preview = `<audio controls src="/api/share/${encodeURIComponent(token)}/preview"></audio>`;
      } else {
        preview = `<div class="no-preview">${fileBadge(file.ext)}<span>Vista previa no disponible para este tipo de archivo.<br>Descárgalo para abrirlo.</span></div>`;
      }

      card.innerHTML = `
        <div class="share-file-head">
          ${fileBadge(file.ext)}
          <div>
            <h1>${escapeHtml(title)}</h1>
            <p>${formatBytes(file.size)} · Compartido por ${escapeHtml(file.owner || 'un usuario')} · ${formatDate(file.created_at)}</p>
          </div>
        </div>
        <div class="share-preview">${preview}</div>
        <div class="share-actions">
          <a class="btn btn-primary" href="/api/share/${encodeURIComponent(token)}/download">
            <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 4v12m0 0 4-4m-4 4-4-4"/><path d="M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2"/></svg>
            Descargar archivo
          </a>
          <a class="btn btn-outline" href="/registro">Crear mi MI DISCO gratis</a>
        </div>
        <p class="share-note">${data.downloads} descarga(s) · Compartido de forma segura desde MI DISCO.</p>`;
    } catch (err) {
      renderError(err.message);
    }
  }
})();
