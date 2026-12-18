'use strict';

const fs = require('node:fs');
const crypto = require('node:crypto');
const config = require('./config');
const db = require('./db');
const auth = require('./auth');
const http = require('./http');
const filesLib = require('./files');
const util = require('./util');
const mailer = require('./mailer');
const { parseMultipart } = require('./multipart');

const GB = config.GB;

function userOnly(handler) {
  return (req, res, params) => {
    if (!req.user) return http.sendJson(res, 401, { error: 'Debes iniciar sesión.' });
    if (req.user.blocked) {
      return http.sendJson(res, 403, { error: 'Tu cuenta está bloqueada. Contacta a soporte.' });
    }
    return handler(req, res, params);
  };
}

function ownFile(req, res, id) {
  const file = db.getFile(String(id), req.user.id);
  if (!file) {
    http.sendJson(res, 404, { error: 'Archivo no encontrado.' });
    return null;
  }
  return file;
}

function folderIsDescendant(userId, candidateId, ancestorId) {
  let id = candidateId;
  const seen = new Set();
  while (id != null && !seen.has(id)) {
    seen.add(id);
    if (Number(id) === Number(ancestorId)) return true;
    const folder = db.getFolder(id, userId);
    if (!folder) return false;
    id = folder.parent_id;
  }
  return false;
}

function collectFolderIds(userId, rootId) {
  const all = db.listFolders(userId);
  const ids = new Set([Number(rootId)]);
  let changed = true;
  while (changed) {
    changed = false;
    for (const folder of all) {
      if (folder.parent_id != null && ids.has(Number(folder.parent_id)) && !ids.has(Number(folder.id))) {
        ids.add(Number(folder.id));
        changed = true;
      }
    }
  }
  return ids;
}

function usageOf(user) {
  const limit = config.planLimitBytes(user);
  const used = db.usedBytes(user.id);
  return { used, limit, percent: util.usagePercent(used, limit), files: db.countFiles(user.id) };
}

function registerApi(route) {
  /* ------------------------------ PÚBLICO ------------------------------ */
  route('GET', '/health', (req, res) => {
    http.sendJson(res, 200, { ok: true, app: 'MI DISCO' });
  });

  route('GET', '/api/config', (req, res) => {
    http.sendJson(res, 200, {
      appName: 'MI DISCO',
      plans: config.PLANS,
      paymentNumber: config.PAYMENT_NUMBER,
      whatsappNumber: config.WHATSAPP_NUMBER,
      gb: GB,
    });
  });

  route('POST', '/api/register', async (req, res) => {
    if (!auth.rateLimit('reg:' + http.clientIp(req), 30, 60 * 60 * 1000)) {
      return http.sendJson(res, 429, { error: 'Demasiados intentos. Intenta más tarde.' });
    }
    const body = await http.readJson(req, 64 * 1024);
    const name = util.str(body.name, 80);
    const email = util.str(body.email, 190).toLowerCase();
    const password = typeof body.password === 'string' ? body.password : '';
    const dni = util.str(body.dni, 12);

    if (name.length < 2) return http.sendJson(res, 400, { error: 'Ingresa tu nombre completo.' });
    if (!util.emailValid(email)) return http.sendJson(res, 400, { error: 'Ingresa un correo válido.' });
    if (password.length < 8) {
      return http.sendJson(res, 400, { error: 'La contraseña debe tener al menos 8 caracteres.' });
    }
    if (dni && !/^\d{8}$/.test(dni)) {
      return http.sendJson(res, 400, { error: 'El DNI debe tener 8 dígitos.' });
    }
    if (db.getUserByEmail(email)) {
      return http.sendJson(res, 409, { error: 'Este correo ya está registrado.' });
    }
    const user = db.createUser({
      name,
      email,
      passwordHash: auth.hashPassword(password),
      dni: dni || null,
      plan: 'demo',
    });
    auth.startSession(req, res, user.id);
    return http.sendJson(res, 201, {
      ok: true,
      user: util.publicUser(user),
      redirect: '/panel',
    });
  });

  route('POST', '/api/login', async (req, res) => {
    if (!auth.rateLimit('login:' + http.clientIp(req), 40, 10 * 60 * 1000)) {
      return http.sendJson(res, 429, { error: 'Demasiados intentos. Espera unos minutos.' });
    }
    const body = await http.readJson(req, 64 * 1024);
    const email = util.str(body.email, 190).toLowerCase();
    const password = typeof body.password === 'string' ? body.password : '';
    const user = db.getUserByEmail(email);
    if (!user || user.role !== 'user' || !auth.verifyPassword(password, user.password_hash)) {
      return http.sendJson(res, 401, { error: 'Correo o contraseña incorrectos.' });
    }
    if (user.blocked) {
      return http.sendJson(res, 403, { error: 'Tu cuenta está bloqueada. Contacta a soporte.' });
    }
    auth.startSession(req, res, user.id);
    return http.sendJson(res, 200, {
      ok: true,
      user: util.publicUser(user),
      redirect: '/panel',
    });
  });

  route('POST', '/api/logout', (req, res) => {
    auth.endSession(req, res);
    http.sendJson(res, 200, { ok: true });
  });

  route('GET', '/api/me', (req, res) => {
    if (!req.user) return http.sendJson(res, 401, { error: 'Debes iniciar sesión.' });
    if (req.user.blocked) {
      return http.sendJson(res, 403, { error: 'Tu cuenta está bloqueada. Contacta a soporte.' });
    }
    http.sendJson(res, 200, util.mePayload(req.user));
  });

  route('POST', '/api/forgot', async (req, res) => {
    if (!auth.rateLimit('forgot:' + http.clientIp(req), 10, 15 * 60 * 1000)) {
      return http.sendJson(res, 429, { error: 'Demasiados intentos. Intenta más tarde.' });
    }
    const body = await http.readJson(req, 16 * 1024);
    const email = util.str(body.email, 190).toLowerCase();
    const user = email ? db.getUserByEmail(email) : null;
    let devLink = null;
    if (user && user.role === 'user') {
      const token = crypto.randomBytes(32).toString('base64url');
      db.deletePasswordResets(user.id);
      db.createPasswordReset(
        auth.sha256(token),
        user.id,
        new Date(Date.now() + 60 * 60 * 1000).toISOString()
      );
      devLink = `${config.APP_URL}/reset?token=${token}`;
      let sent = false;
      try {
        sent = await mailer.sendResetEmail({ to: email, name: user.name, resetUrl: devLink });
      } catch (err) {
        console.error('[MI DISCO] No se pudo enviar el correo de recuperación:', err.message);
      }
      if (sent) {
        console.log(`[MI DISCO] Correo de recuperación enviado a ${email}`);
      } else if (config.SHOW_RESET_LINK) {
        console.log(`[MI DISCO] Enlace de recuperación para ${email}: ${devLink}`);
      }
    }
    const payload = {
      ok: true,
      message: 'Si el correo está registrado, podrás restablecer tu contraseña con el enlace generado.',
    };
    if (devLink && config.SHOW_RESET_LINK) payload.devLink = devLink;
    http.sendJson(res, 200, payload);
  });

  route('POST', '/api/reset', async (req, res) => {
    if (!auth.rateLimit('reset:' + http.clientIp(req), 20, 15 * 60 * 1000)) {
      return http.sendJson(res, 429, { error: 'Demasiados intentos. Intenta más tarde.' });
    }
    const body = await http.readJson(req, 16 * 1024);
    const token = util.str(body.token, 200);
    const password = typeof body.password === 'string' ? body.password : '';
    if (password.length < 8) {
      return http.sendJson(res, 400, { error: 'La contraseña debe tener al menos 8 caracteres.' });
    }
    const row = token ? db.getPasswordReset(auth.sha256(token)) : null;
    if (!row || row.used || row.expires_at < new Date().toISOString()) {
      return http.sendJson(res, 400, { error: 'El enlace no es válido o ya expiró. Solicita uno nuevo.' });
    }
    const user = db.getUserById(row.user_id);
    if (!user) return http.sendJson(res, 400, { error: 'El enlace no es válido.' });
    db.updateUserPassword(user.id, auth.hashPassword(password));
    db.deleteUserSessions(user.id);
    db.usePasswordReset(row.token_hash);
    db.deletePasswordResets(user.id);
    return http.sendJson(res, 200, { ok: true, message: 'Contraseña actualizada. Ya puedes iniciar sesión.' });
  });

  /* ------------------------------ ARCHIVOS ----------------------------- */
  route('GET', '/api/files', userOnly((req, res) => {
    const section = req.query.section;
    if (section === 'trash') {
      return http.sendJson(res, 200, { files: db.listTrash(req.user.id).map(util.fileDto) });
    }
    if (section === 'shared') {
      return http.sendJson(res, 200, { files: db.listShared(req.user.id).map(util.fileDto) });
    }
    let folderId = null;
    if (req.query.folder !== undefined && req.query.folder !== '') {
      folderId = Number(req.query.folder);
      if (!Number.isInteger(folderId) || !db.getFolder(folderId, req.user.id)) {
        return http.sendJson(res, 404, { error: 'Carpeta no encontrada.' });
      }
    }
    const search = util.str(req.query.search, 100);
    const files = db.listFiles(req.user.id, { folderId, search });
    return http.sendJson(res, 200, { files: files.map(util.fileDto) });
  }));

  route('POST', '/api/files/upload', userOnly(async (req, res) => {
    const user = req.user;
    const used = db.usedBytes(user.id);
    const limit = config.planLimitBytes(user);
    const remaining = limit - used;
    if (remaining <= 0) {
      req.resume();
      return http.sendJson(res, 413, {
        error: 'No tienes espacio suficiente, mejora tu plan',
        code: 'NO_SPACE',
      });
    }

    /* Carpeta y estrategia de duplicados (por query, antes de leer el archivo) */
    let folderId = null;
    let folderKnown = false;
    if (req.query.folder !== undefined && req.query.folder !== '') {
      folderId = Number(req.query.folder);
      folderKnown = true;
      if (!Number.isInteger(folderId) || !db.getFolder(folderId, user.id)) {
        req.resume();
        return http.sendJson(res, 404, { error: 'Carpeta no encontrada.' });
      }
    }

    const duplicateAction = req.query.duplicate_action === 'replace' ? 'replace' : 'copy';
    const replaceNames = new Set();
    if (duplicateAction === 'replace' && req.query.replace_names) {
      try {
        const list = JSON.parse(String(req.query.replace_names));
        if (Array.isArray(list)) {
          for (const name of list) {
            if (typeof name === 'string') replaceNames.add(name.toLowerCase());
          }
        }
      } catch {
        /* lista inválida: se sube como copia */
      }
    }

    /* Al reemplazar se puede usar el espacio que liberan los archivos reemplazados */
    let maxFileBytes = remaining;
    if (folderKnown && replaceNames.size) {
      const active = db.listFiles(user.id, { folderId });
      const freed = active
        .filter((file) => replaceNames.has(file.name.toLowerCase()))
        .reduce((acc, file) => acc + Number(file.size), 0);
      maxFileBytes = remaining + freed;
    }

    const parsed = await parseMultipart(req, {
      maxFileBytes,
      maxFiles: config.MAX_UPLOAD_FILES,
    });

    if (!parsed.files.some((part) => part.filename)) {
      for (const part of parsed.files) fs.rmSync(part.tempPath, { force: true });
      return http.sendJson(res, 400, { error: 'No se recibió ningún archivo.' });
    }

    const moved = [];
    try {
      if (!folderKnown && parsed.fields.folder_id) {
        folderId = Number(parsed.fields.folder_id);
        if (!Number.isInteger(folderId) || !db.getFolder(folderId, user.id)) {
          return http.sendJson(res, 404, { error: 'Carpeta no encontrada.' });
        }
      }

      const existingFiles = db.listFiles(user.id, { folderId });
      const allNames = existingFiles.map((file) => file.name);
      const byName = new Map(existingFiles.map((file) => [file.name.toLowerCase(), file]));
      const replacedKeys = new Set();
      const toDelete = [];
      const prepared = [];

      for (const part of parsed.files) {
        if (!part.filename) {
          fs.rmSync(part.tempPath, { force: true });
          continue;
        }
        const original = filesLib.sanitizeFilename(part.filename);
        const ext = filesLib.extOf(original);
        const stored = filesLib.storedNameFor(ext);
        filesLib.storeUpload(part.tempPath, user.id, stored);
        moved.push(stored);

        let name = original;
        const key = original.toLowerCase();
        const existing = byName.get(key);
        if (duplicateAction === 'replace' && existing && !replacedKeys.has(key)) {
          replacedKeys.add(key);
          toDelete.push(existing);
        } else {
          name = filesLib.uniqueName(allNames, original);
        }
        allNames.push(name);

        prepared.push({
          id: crypto.randomUUID(),
          userId: user.id,
          folderId,
          name,
          storedName: stored,
          size: part.size,
          mime: filesLib.mimeFor(ext, part.mime),
          ext,
        });
      }

      if (!prepared.length) {
        return http.sendJson(res, 400, { error: 'No se recibió ningún archivo.' });
      }

      const freedActual = toDelete.reduce((acc, file) => acc + Number(file.size), 0);
      const incoming = prepared.reduce((acc, item) => acc + item.size, 0);
      if (used - freedActual + incoming > limit) {
        const err = new Error('No tienes espacio suficiente, mejora tu plan');
        err.status = 413;
        err.code = 'NO_SPACE';
        throw err;
      }

      db.db.exec('BEGIN');
      try {
        for (const old of toDelete) db.deleteFileRow(old.id, user.id);
        for (const item of prepared) db.insertFile(item);
        db.db.exec('COMMIT');
      } catch (err) {
        db.db.exec('ROLLBACK');
        throw err;
      }
      for (const old of toDelete) filesLib.removeStoredFile(old.user_id, old.stored_name);

      const created = prepared
        .map((item) => util.fileDto(db.getFile(item.id, user.id)))
        .filter(Boolean);
      return http.sendJson(res, 201, {
        ok: true,
        files: created,
        replaced: toDelete.length,
        usage: usageOf(user),
      });
    } catch (err) {
      for (const stored of moved) filesLib.removeStoredFile(user.id, stored);
      throw err;
    } finally {
      for (const part of parsed.files) fs.rmSync(part.tempPath, { force: true });
    }
  }));

  route('GET', '/api/files/:id/download', userOnly((req, res, params) => {
    const file = ownFile(req, res, params.id);
    if (!file) return;
    filesLib.serveStoredFile(req, res, {
      filePath: filesLib.storedPath(file.user_id, file.stored_name),
      name: file.name,
      ext: file.ext,
      inline: false,
    });
  }));

  route('GET', '/api/files/:id/preview', userOnly((req, res, params) => {
    const file = ownFile(req, res, params.id);
    if (!file) return;
    const kind = filesLib.previewKind(file.ext);
    if (!kind) {
      return http.sendJson(res, 415, { error: 'Este tipo de archivo no se puede previsualizar.' });
    }
    filesLib.serveStoredFile(req, res, {
      filePath: filesLib.storedPath(file.user_id, file.stored_name),
      name: file.name,
      ext: file.ext,
      inline: true,
    });
  }));

  route('PATCH', '/api/files/:id', userOnly(async (req, res, params) => {
    const file = ownFile(req, res, params.id);
    if (!file) return;
    const body = await http.readJson(req, 16 * 1024);
    if (body.name !== undefined) {
      const name = filesLib.sanitizeFilename(util.str(body.name, 180));
      if (!name) return http.sendJson(res, 400, { error: 'El nombre no puede estar vacío.' });
      db.renameFile(file.id, req.user.id, name);
    }
    if (body.folder_id !== undefined) {
      let folderId = null;
      if (body.folder_id !== null && body.folder_id !== '') {
        folderId = Number(body.folder_id);
        if (!Number.isInteger(folderId) || !db.getFolder(folderId, req.user.id)) {
          return http.sendJson(res, 404, { error: 'Carpeta destino no encontrada.' });
        }
      }
      db.moveFile(file.id, req.user.id, folderId);
    }
    return http.sendJson(res, 200, { ok: true, file: util.fileDto(db.getFile(file.id, req.user.id)) });
  }));

  route('DELETE', '/api/files/:id', userOnly((req, res, params) => {
    const file = ownFile(req, res, params.id);
    if (!file) return;
    if (req.query.permanent === '1') {
      filesLib.removeStoredFile(file.user_id, file.stored_name);
      db.deleteFileRow(file.id, req.user.id);
      return http.sendJson(res, 200, { ok: true, usage: usageOf(req.user) });
    }
    db.softDeleteFile(file.id, req.user.id);
    return http.sendJson(res, 200, { ok: true });
  }));

  route('POST', '/api/files/:id/restore', userOnly((req, res, params) => {
    const file = ownFile(req, res, params.id);
    if (!file) return;
    db.restoreFile(file.id, req.user.id);
    http.sendJson(res, 200, { ok: true, file: util.fileDto(db.getFile(file.id, req.user.id)) });
  }));

  route('POST', '/api/files/:id/share', userOnly((req, res, params) => {
    const file = ownFile(req, res, params.id);
    if (!file) return;
    if (file.deleted_at) return http.sendJson(res, 400, { error: 'Restaura el archivo antes de compartirlo.' });
    let share = db.getShareByFile(file.id);
    if (!share) {
      const token = crypto.randomBytes(12).toString('base64url');
      db.createShare(token, file.id, req.user.id);
      share = { token };
    }
    return http.sendJson(res, 200, {
      ok: true,
      token: share.token,
      url: `${http.requestOrigin(req)}/s/${share.token}`,
    });
  }));

  route('DELETE', '/api/files/:id/share', userOnly((req, res, params) => {
    const file = ownFile(req, res, params.id);
    if (!file) return;
    db.deleteShare(file.id, req.user.id);
    http.sendJson(res, 200, { ok: true });
  }));

  /* ------------------------------ CARPETAS ----------------------------- */
  route('GET', '/api/folders', userOnly((req, res) => {
    http.sendJson(res, 200, { folders: db.listFolders(req.user.id) });
  }));

  route('POST', '/api/folders', userOnly(async (req, res) => {
    const body = await http.readJson(req, 16 * 1024);
    const name = util.str(body.name, 80);
    if (!name) return http.sendJson(res, 400, { error: 'Escribe un nombre para la carpeta.' });
    let parentId = null;
    if (body.parent_id !== undefined && body.parent_id !== null && body.parent_id !== '') {
      parentId = Number(body.parent_id);
      if (!Number.isInteger(parentId) || !db.getFolder(parentId, req.user.id)) {
        return http.sendJson(res, 404, { error: 'Carpeta padre no encontrada.' });
      }
    }
    const siblings = db.listFolders(req.user.id).filter((f) => f.parent_id === parentId);
    if (siblings.some((f) => f.name.toLowerCase() === name.toLowerCase())) {
      return http.sendJson(res, 409, { error: 'Ya existe una carpeta con ese nombre aquí.' });
    }
    const folder = db.createFolder(req.user.id, name, parentId);
    http.sendJson(res, 201, { ok: true, folder });
  }));

  route('PATCH', '/api/folders/:id', userOnly(async (req, res, params) => {
    const folder = db.getFolder(Number(params.id), req.user.id);
    if (!folder) return http.sendJson(res, 404, { error: 'Carpeta no encontrada.' });
    const body = await http.readJson(req, 16 * 1024);
    if (body.name !== undefined) {
      const name = util.str(body.name, 80);
      if (!name) return http.sendJson(res, 400, { error: 'El nombre no puede estar vacío.' });
      db.renameFolder(folder.id, req.user.id, name);
    }
    if (body.parent_id !== undefined) {
      let parentId = null;
      if (body.parent_id !== null && body.parent_id !== '') {
        parentId = Number(body.parent_id);
        if (!Number.isInteger(parentId) || !db.getFolder(parentId, req.user.id)) {
          return http.sendJson(res, 404, { error: 'Carpeta destino no encontrada.' });
        }
        if (folderIsDescendant(req.user.id, parentId, folder.id)) {
          return http.sendJson(res, 400, { error: 'No puedes mover una carpeta dentro de sí misma.' });
        }
      }
      db.moveFolder(folder.id, req.user.id, parentId);
    }
    http.sendJson(res, 200, { ok: true, folder: db.getFolder(folder.id, req.user.id) });
  }));

  route('DELETE', '/api/folders/:id', userOnly((req, res, params) => {
    const folder = db.getFolder(Number(params.id), req.user.id);
    if (!folder) return http.sendJson(res, 404, { error: 'Carpeta no encontrada.' });
    const ids = collectFolderIds(req.user.id, folder.id);
    let deletedFiles = 0;
    for (const id of ids) {
      for (const file of db.listFiles(req.user.id, { folderId: id })) {
        db.softDeleteFile(file.id, req.user.id);
        deletedFiles += 1;
      }
    }
    db.deleteFolder(folder.id, req.user.id);
    http.sendJson(res, 200, { ok: true, deletedFiles });
  }));

  /* -------------------------------- PAGOS ------------------------------ */
  route('POST', '/api/payments', userOnly(async (req, res) => {
    const isMultipart = /multipart\/form-data/i.test(String(req.headers['content-type'] || ''));
    let fields = {};
    let receipt = null;
    let parsed = null;
    if (isMultipart) {
      parsed = await parseMultipart(req, { maxFileBytes: 10 * 1024 * 1024, maxFiles: 1 });
      fields = parsed.fields;
      receipt = parsed.files.find((p) => p.filename) || null;
    } else {
      fields = await http.readJson(req, 16 * 1024);
    }

    let receiptName = null;
    let receiptPath = null;
    try {
      const plan = config.PLANS[util.str(fields.plan, 40)];
      const method = util.str(fields.method, 10).toLowerCase();
      const note = util.str(fields.note, 300);
      if (!plan || plan.id === 'demo') {
        return http.sendJson(res, 400, { error: 'Selecciona un plan premium válido.' });
      }
      if (!['yape', 'plin'].includes(method)) {
        return http.sendJson(res, 400, { error: 'Método de pago inválido.' });
      }
      if (receipt) {
        const original = filesLib.sanitizeFilename(receipt.filename);
        const ext = filesLib.extOf(original);
        if (!['jpg', 'jpeg', 'png', 'webp', 'pdf'].includes(ext)) {
          return http.sendJson(res, 400, { error: 'El comprobante debe ser una imagen o PDF.' });
        }
        receiptName = original;
        receiptPath = filesLib.storedNameFor(ext);
        filesLib.storeReceipt(receipt.tempPath, req.user.id, receiptPath);
      }
      const payment = db.createPayment({
        userId: req.user.id,
        plan: plan.id,
        amount: plan.price,
        method,
        receiptName,
        receiptPath,
        note,
      });
      return http.sendJson(res, 201, {
        ok: true,
        payment: util.paymentDto(payment),
        whatsappText: `Hola, soy ${req.user.name}. Ya realicé el pago del plan ${plan.name} (${plan.priceText}) por ${method.toUpperCase()}. Mi correo es ${req.user.email}. Envío mi comprobante.`,
      });
    } finally {
      if (parsed) for (const part of parsed.files) fs.rmSync(part.tempPath, { force: true });
    }
  }));

  route('GET', '/api/payments/mine', userOnly((req, res) => {
    http.sendJson(res, 200, {
      payments: db.listMyPayments(req.user.id).map(util.paymentDto),
      pending: util.paymentDto(db.pendingPaymentForUser(req.user.id)),
    });
  }));

  /* --------------------------- LINKS PÚBLICOS -------------------------- */
  route('GET', '/api/share/:token', (req, res, params) => {
    const share = db.getShareByToken(String(params.token));
    if (!share) return http.sendJson(res, 404, { error: 'Enlace no válido o archivo eliminado.' });
    http.sendJson(res, 200, {
      file: {
        name: share.name,
        size: Number(share.size),
        ext: share.ext,
        preview: filesLib.previewKind(share.ext),
        created_at: share.file_created_at,
        owner: share.owner_name,
      },
      downloads: Number(share.downloads),
    });
  });

  route('GET', '/api/share/:token/preview', (req, res, params) => {
    const share = db.getShareByToken(String(params.token));
    if (!share) return http.sendJson(res, 404, { error: 'Enlace no válido o archivo eliminado.' });
    if (!filesLib.previewKind(share.ext)) {
      return http.sendJson(res, 415, { error: 'Este archivo no se puede previsualizar.' });
    }
    const file = db.getFileAny(share.file_id);
    if (!file) return http.sendJson(res, 404, { error: 'Archivo no encontrado.' });
    filesLib.serveStoredFile(req, res, {
      filePath: filesLib.storedPath(file.user_id, file.stored_name),
      name: file.name,
      ext: file.ext,
      inline: true,
    });
  });

  route('GET', '/api/share/:token/download', (req, res, params) => {
    const share = db.getShareByToken(String(params.token));
    if (!share) return http.sendJson(res, 404, { error: 'Enlace no válido o archivo eliminado.' });
    const file = db.getFileAny(share.file_id);
    if (!file) return http.sendJson(res, 404, { error: 'Archivo no encontrado.' });
    db.incrementShareDownload(share.token);
    filesLib.serveStoredFile(req, res, {
      filePath: filesLib.storedPath(file.user_id, file.stored_name),
      name: file.name,
      ext: file.ext,
      inline: false,
    });
  });
}

module.exports = { registerApi, userOnly, usageOf };
