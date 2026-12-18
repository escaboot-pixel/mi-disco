'use strict';

/* ============================================================
   MI DISCO · Utilidades compartidas
   ============================================================ */

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (c) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  }[c]));
}

function formatBytes(bytes) {
  const n = Number(bytes) || 0;
  if (n < 1024) return `${n} B`;
  const units = ['KB', 'MB', 'GB', 'TB'];
  let value = n;
  let unit = -1;
  do {
    value /= 1024;
    unit += 1;
  } while (value >= 1024 && unit < units.length - 1);
  const digits = value >= 100 ? 0 : value >= 10 ? 1 : 2;
  let out = value.toFixed(digits);
  if (out.includes('.')) out = out.replace(/0+$/, '').replace(/\.$/, '');
  return `${out.replace('.', ',')} ${units[unit]}`;
}

const MONTHS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

function formatDate(iso, withTime = false) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const base = `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
  if (!withTime) return base;
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${base}, ${hh}:${mm}`;
}

function initials(name) {
  const clean = String(name || '?').trim();
  return (clean[0] || '?').toUpperCase();
}

async function api(path, options = {}) {
  const { method = 'GET', body, headers = {} } = options;
  const opts = { method, headers: { ...headers }, credentials: 'same-origin' };
  if (body instanceof FormData) {
    opts.body = body;
  } else if (body !== undefined) {
    opts.headers['Content-Type'] = 'application/json';
    opts.body = JSON.stringify(body);
  }
  const res = await fetch(path, opts);
  let data = null;
  const type = res.headers.get('content-type') || '';
  if (type.includes('application/json')) {
    try {
      data = await res.json();
    } catch {
      /* ignore */
    }
  }
  if (!res.ok) {
    const err = new Error((data && data.error) || 'Ocurrió un error inesperado.');
    err.status = res.status;
    err.code = data && data.code;
    throw err;
  }
  return data;
}

/* Sesión y configuración (cacheadas por página) */
let configPromise = null;
function getConfig() {
  if (!configPromise) {
    configPromise = api('/api/config').catch((err) => {
      configPromise = null;
      throw err;
    });
  }
  return configPromise;
}

let mePromise = null;
function getMe() {
  if (!mePromise) {
    mePromise = api('/api/me').catch((err) => {
      if (err.status === 401 || err.status === 403) return null;
      mePromise = null;
      throw err;
    });
  }
  return mePromise;
}

function waLink(number, text = '') {
  let digits = String(number || '').replace(/\D/g, '');
  if (digits.length === 9) digits = '51' + digits;
  return `https://wa.me/${digits}${text ? '?text=' + encodeURIComponent(text) : ''}`;
}

function debounce(fn, wait = 300) {
  let timer = null;
  return (...args) => {
    clearTimeout(timer);
    timer = setTimeout(() => fn(...args), wait);
  };
}

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    let ok = false;
    try {
      ok = document.execCommand('copy');
    } catch {
      ok = false;
    }
    ta.remove();
    return ok;
  }
}

/* ------------------------------- TOASTS ------------------------------- */
function toast(message, type = 'info', duration = 4200) {
  const root = $('#toastRoot');
  if (!root) return;
  const icons = { success: '✓', error: '!', warning: '!', info: 'i' };
  const el = document.createElement('div');
  el.className = `toast toast--${type}`;
  el.innerHTML = `<span class="toast-icon">${icons[type] || 'i'}</span><div>${escapeHtml(message)}</div>`;
  root.appendChild(el);
  setTimeout(() => {
    el.classList.add('is-leaving');
    setTimeout(() => el.remove(), 220);
  }, duration);
}

/* ------------------------------- MODALES ------------------------------ */
function openModal({ title = '', content = '', footer = null, size = '', onClose = null, closeOnBackdrop = true } = {}) {
  const root = $('#modalRoot') || $('#adminModalRoot') || document.body;

  const backdrop = document.createElement('div');
  backdrop.className = 'modal-backdrop';
  backdrop.innerHTML = `<div class="modal ${size}" role="dialog" aria-modal="true" aria-label="${escapeHtml(title || 'Diálogo')}">
      ${title ? `<div class="modal-head"><h2 class="modal-title">${escapeHtml(title)}</h2><button class="modal-close" type="button" aria-label="Cerrar">&times;</button></div>` : ''}
      <div class="modal-body"></div>
      ${footer !== null ? '<div class="modal-foot"></div>' : ''}
    </div>`;

  const modalEl = $('.modal', backdrop);
  const bodyEl = $('.modal-body', backdrop);
  if (typeof content === 'string') bodyEl.innerHTML = content;
  else if (content instanceof Node) bodyEl.appendChild(content);

  if (footer !== null) {
    const footEl = $('.modal-foot', backdrop);
    if (typeof footer === 'string') footEl.innerHTML = footer;
    else if (footer instanceof Node) footEl.appendChild(footer);
  }

  let closed = false;
  function close() {
    if (closed) return;
    closed = true;
    backdrop.remove();
    document.removeEventListener('keydown', onKey);
    if (root.children.length === 0) document.body.style.overflow = '';
    if (onClose) onClose();
  }
  function onKey(e) {
    if (e.key === 'Escape') close();
  }

  $('.modal-close', backdrop)?.addEventListener('click', close);
  if (closeOnBackdrop) {
    backdrop.addEventListener('mousedown', (e) => {
      if (e.target === backdrop) close();
    });
  }
  document.addEventListener('keydown', onKey);
  root.appendChild(backdrop);
  document.body.style.overflow = 'hidden';

  return { el: backdrop, modalEl, body: bodyEl, close };
}

function confirmDialog({
  title = '¿Estás seguro?',
  message = '',
  confirmText = 'Confirmar',
  cancelText = 'Cancelar',
  danger = false,
  extra = '',
} = {}) {
  return new Promise((resolve) => {
    const foot = document.createElement('div');
    foot.innerHTML = `
      <button class="btn btn-outline" type="button" data-cancel>${escapeHtml(cancelText)}</button>
      <button class="btn ${danger ? 'btn-danger' : 'btn-primary'}" type="button" data-confirm>${escapeHtml(confirmText)}</button>`;
    const modal = openModal({
      title,
      content: `<p class="modal-danger-text">${message}</p>${extra}`,
      footer: foot,
      onClose: () => resolve(false),
    });
    foot.querySelector('[data-cancel]').addEventListener('click', () => modal.close());
    foot.querySelector('[data-confirm]').addEventListener('click', () => {
      resolve(true);
      modal.close();
    });
  });
}

/* ------------------------------ ICONOS -------------------------------- */
const ICON = {
  folder: (size = 22) => `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/></svg>`,
  eye: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7z"/><circle cx="12" cy="12" r="3"/></svg>`,
  download: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 4v12m0 0 4-4m-4 4-4-4"/><path d="M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2"/></svg>`,
  share: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="m8.6 13.5 6.8 4M15.4 6.5l-6.8 4"/></svg>`,
  edit: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/></svg>`,
  move: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 9l-3 3 3 3M9 5l3-3 3 3M15 19l-3 3-3-3M19 9l3 3-3 3M2 12h20M12 2v20"/></svg>`,
  trash: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6M14 11v6"/></svg>`,
  restore: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/></svg>`,
  dots: `<svg width="17" height="17" viewBox="0 0 24 24" fill="currentColor"><circle cx="12" cy="5" r="1.8"/><circle cx="12" cy="12" r="1.8"/><circle cx="12" cy="19" r="1.8"/></svg>`,
  arrow: `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h14m-6-6 6 6-6 6"/></svg>`,
  check: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="m5 12 5 5L20 7"/></svg>`,
  cloud: (size = 24) => `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M17.5 19a4.5 4.5 0 0 0 1-8.9A6.5 6.5 0 0 0 6 8.5 5 5 0 0 0 6.5 19z"/></svg>`,
};

/* --------------------------- TIPOS DE ARCHIVO -------------------------- */
const EXT_CATEGORY = {
  pdf: 'pdf',
  doc: 'word', docx: 'word', odt: 'word', rtf: 'word',
  xls: 'excel', xlsx: 'excel', csv: 'excel', ods: 'excel',
  ppt: 'ppt', pptx: 'ppt', odp: 'ppt',
  jpg: 'image', jpeg: 'image', png: 'image', gif: 'image', webp: 'image', bmp: 'image',
  avif: 'image', svg: 'image', heic: 'image',
  mp4: 'video', webm: 'video', mov: 'video', avi: 'video', mkv: 'video', ogv: 'video', m4v: 'video',
  mp3: 'audio', wav: 'audio', m4a: 'audio', aac: 'audio', flac: 'audio', ogg: 'audio', oga: 'audio',
  zip: 'archive', rar: 'archive', '7z': 'archive', tar: 'archive', gz: 'archive', bz2: 'archive',
  txt: 'text', md: 'text', json: 'text', xml: 'text', html: 'text', css: 'text', js: 'text', log: 'text',
};

function fileCategory(ext) {
  return EXT_CATEGORY[String(ext || '').toLowerCase()] || 'generic';
}

const CATEGORY_LABEL = {
  pdf: 'PDF', word: 'DOC', excel: 'XLS', ppt: 'PPT', image: 'IMG',
  video: 'MP4', audio: 'MP3', archive: 'ZIP', text: 'TXT', generic: 'FILE',
};

function fileBadge(ext) {
  const category = fileCategory(ext);
  const label = String(ext || CATEGORY_LABEL[category]).toUpperCase().slice(0, 4);
  return `<span class="file-badge file-badge--${category}">${escapeHtml(label)}</span>`;
}

/* --------------------------- MENÚS FLOTANTES -------------------------- */
function positionMenu(menu, anchor) {
  const rect = anchor.getBoundingClientRect();
  menu.hidden = false;
  menu.style.visibility = 'hidden';
  menu.style.left = '0px';
  menu.style.top = '0px';
  const mw = menu.offsetWidth;
  const mh = menu.offsetHeight;
  let left = rect.right - mw;
  let top = rect.bottom + 6;
  if (left < 8) left = 8;
  if (left + mw > window.innerWidth - 8) left = window.innerWidth - mw - 8;
  if (top + mh > window.innerHeight - 8) top = rect.top - mh - 6;
  if (top < 8) top = 8;
  menu.style.left = `${left}px`;
  menu.style.top = `${top}px`;
  menu.style.visibility = '';
}

/* -------------------- MOSTRAR / OCULTAR CONTRASEÑAS ------------------- */
document.addEventListener('click', (e) => {
  const btn = e.target.closest('[data-toggle-password]');
  if (!btn) return;
  const wrap = btn.closest('.password-wrap');
  const input = wrap && wrap.querySelector('input');
  if (!input) return;
  const show = input.type === 'password';
  input.type = show ? 'text' : 'password';
  btn.textContent = show ? 'Ocultar' : 'Ver';
  btn.setAttribute('aria-label', show ? 'Ocultar contraseña' : 'Mostrar contraseña');
});

/* ------------------------------- PAGOS -------------------------------- */
async function openPaymentModal(planId, opts = {}) {
  const [config, me] = await Promise.all([getConfig(), getMe()]);
  const plan = config.plans[planId];
  if (!plan || plan.id === 'demo') return;

  const number = String(config.paymentNumber || '951729840');
  const pretty = number.replace(/(\d{3})(\d{3})(\d{3})/, '$1 $2 $3');
  const priceText = `${plan.priceText} ${plan.period}`;

  const planBox = `
    <div class="payment-plan">
      <span class="payment-plan-icon">${ICON.cloud(22)}</span>
      <div>
        <strong>${escapeHtml(plan.name)}</strong>
        <span>${plan.gb} GB de espacio · ${escapeHtml(priceText)}</span>
      </div>
    </div>`;

  if (!me) {
    const modal = openModal({
      title: 'Mejora tu plan',
      content: `${planBox}
        <div class="payment-guest">
          <p>Para elegir este plan primero crea tu cuenta o inicia sesión.</p>
          <a class="btn btn-primary btn-block" href="/registro?plan=${encodeURIComponent(plan.id)}">Crear cuenta gratis</a>
          <a class="btn btn-outline btn-block" href="/login">Iniciar sesión</a>
        </div>`,
    });
    return modal;
  }

  const waText = `Hola, quiero activar el plan ${plan.name} de MI DISCO (${priceText}). Ya realicé el pago por Yape/Plin al ${number}. Mi correo es ${me.user.email}. Envío mi comprobante.`;

  const content = `
    ${planBox}
    <div class="pay-box">
      <h3>Paga por Yape o Plin al <strong>${pretty}</strong>, luego manda tu comprobante por WhatsApp.</h3>
      <p>El mismo número para Yape y Plin. El plan se activa manualmente al revisar tu pago.</p>
      <div class="pay-number-row">
        <span class="pay-number-big">${pretty}</span>
        <button class="copy-btn" type="button" data-copy-number>Copiar</button>
      </div>
      <div class="pay-methods">
        <button class="pay-method pay-method--yape" type="button" data-method="yape"><span class="pay-method-dot"></span> Yape</button>
        <button class="pay-method pay-method--plin" type="button" data-method="plin"><span class="pay-method-dot"></span> Plin</button>
        <a class="pay-method pay-method--wa" href="${waLink(config.whatsappNumber, waText)}" target="_blank" rel="noopener">WhatsApp</a>
      </div>
      <p class="pay-instruction" data-instruction>Elige <strong>Yape</strong> o <strong>Plin</strong> para ver los pasos del pago.</p>
    </div>

    <div class="payment-form-wrap">
      <button class="btn btn-outline btn-block" type="button" data-show-receipt>Ya pagué, enviar comprobante</button>
      <form class="form payment-form" data-payment-form hidden>
        <div class="payment-form-grid">
          <label class="field">
            <span>Método de pago</span>
            <select name="method">
              <option value="yape">Yape</option>
              <option value="plin">Plin</option>
            </select>
          </label>
          <label class="field">
            <span>Comprobante <em class="optional">(imagen o PDF, opcional)</em></span>
            <input type="file" name="receipt" accept=".jpg,.jpeg,.png,.webp,.pdf">
          </label>
        </div>
        <label class="field">
          <span>Nota <em class="optional">(opcional)</em></span>
          <input type="text" name="note" maxlength="300" placeholder="Ej. Pagué desde el número 9xx...">
        </label>
        <p class="form-error" data-payment-error hidden></p>
        <button class="btn btn-primary btn-block" type="submit">Enviar comprobante</button>
      </form>
      <div class="payment-success" data-payment-success hidden>
        <span class="payment-success-icon">✓</span>
        <h3>Comprobante enviado</h3>
        <p>Tu plan queda <strong>pendiente de pago</strong> hasta que el Super Admin lo active.</p>
        <a class="btn btn-whatsapp btn-block" data-wa-after target="_blank" rel="noopener" href="${waLink(config.whatsappNumber, waText)}">Enviar comprobante por WhatsApp</a>
      </div>
    </div>
    <p class="payment-note">Solo aceptamos Yape o Plin. No tarjetas, no PayPal.</p>`;

  const modal = openModal({
    title: 'Mejorar mi plan',
    content,
    onClose: () => {
      if (opts.onDone) opts.onDone();
    },
  });
  const root = modal.el;

  const instruction = $('[data-instruction]', root);
  $$('.pay-method[data-method]', root).forEach((btn) => {
    btn.addEventListener('click', () => {
      $$('.pay-method[data-method]', root).forEach((b) => b.classList.toggle('is-active', b === btn));
      const method = btn.dataset.method === 'yape' ? 'Yape' : 'Plin';
      instruction.innerHTML = `Abre tu app <strong>${method}</strong>, envía <strong>${escapeHtml(priceText)}</strong> al <strong>${pretty}</strong> y guarda tu comprobante. Luego envíalo por WhatsApp o súbelo aquí abajo.`;
    });
  });

  $('[data-copy-number]', root).addEventListener('click', async () => {
    const ok = await copyText(number);
    toast(ok ? 'Número copiado' : 'No se pudo copiar el número', ok ? 'success' : 'error');
  });

  const form = $('[data-payment-form]', root);
  const receiptBtn = $('[data-show-receipt]', root);
  receiptBtn.addEventListener('click', () => {
    form.hidden = !form.hidden;
    receiptBtn.textContent = form.hidden ? 'Ya pagué, enviar comprobante' : 'Ocultar formulario';
    if (!form.hidden) form.querySelector('select')?.focus();
  });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const errorEl = $('[data-payment-error]', root);
    const submitBtn = form.querySelector('[type="submit"]');
    errorEl.hidden = true;
    submitBtn.disabled = true;
    submitBtn.textContent = 'Enviando...';
    try {
      const fd = new FormData();
      fd.append('plan', plan.id);
      fd.append('method', form.elements.method.value);
      fd.append('note', form.elements.note.value);
      const receipt = form.elements.receipt.files[0];
      if (receipt) fd.append('receipt', receipt);
      const data = await api('/api/payments', { method: 'POST', body: fd });
      form.hidden = true;
      receiptBtn.hidden = true;
      $('[data-payment-success]', root).hidden = false;
      $('.pay-box', root).style.display = 'none';
      $('[data-wa-after]', root).href = waLink(config.whatsappNumber, data.whatsappText || waText);
      toast('Comprobante enviado. Queda pendiente de aprobación.', 'success', 5200);
      if (opts.onDone) opts.onDone();
    } catch (err) {
      errorEl.textContent = err.message;
      errorEl.hidden = false;
    } finally {
      submitBtn.disabled = false;
      submitBtn.textContent = 'Enviar comprobante';
    }
  });

  return modal;
}

window.MIDISCO = {
  $, $$, escapeHtml, formatBytes, formatDate, api, getConfig, getMe, waLink, debounce,
  copyText, toast, openModal, confirmDialog, ICON, fileCategory, fileBadge, positionMenu,
  openPaymentModal, initials,
};
