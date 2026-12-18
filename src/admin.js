'use strict';

const config = require('./config');
const db = require('./db');
const auth = require('./auth');
const http = require('./http');
const filesLib = require('./files');
const util = require('./util');

function adminOnly(handler) {
  return (req, res, params) => {
    if (!req.user || req.user.role !== 'admin') {
      return http.sendJson(res, 403, { error: 'Acceso exclusivo del Super Admin.' });
    }
    return handler(req, res, params);
  };
}

function userSummary(user) {
  const limit = config.planLimitBytes(user);
  const used = db.usedBytes(user.id);
  const pending = db.pendingPaymentForUser(user.id);
  const latest = db.latestPaymentForUser(user.id);
  return {
    ...util.publicUser(user),
    limit,
    used,
    percent: util.usagePercent(used, limit),
    fileCount: db.countFiles(user.id),
    trashCount: db.countAllFiles(user.id) - db.countFiles(user.id),
    pendingPayment: pending ? util.paymentDto(pending) : null,
    lastPayment: latest ? util.paymentDto(latest) : null,
  };
}

function findUser(id) {
  const user = db.getUserById(Number(id));
  if (!user || user.role !== 'user') return null;
  return user;
}

function registerAdmin(route) {
  route('POST', '/api/admin/login', async (req, res) => {
    if (!auth.rateLimit('admin-login:' + http.clientIp(req), 10, 15 * 60 * 1000)) {
      return http.sendJson(res, 429, { error: 'Demasiados intentos. Espera unos minutos.' });
    }
    if (!config.ADMIN_PASSWORD) {
      return http.sendJson(res, 500, {
        error: 'El acceso del Super Admin no está configurado (SUPER_ADMIN_PASSWORD en .env).',
      });
    }
    const body = await http.readJson(req, 16 * 1024);
    const username = util.str(body.username, 40);
    const password = typeof body.password === 'string' ? body.password : '';
    const okUser = auth.safeEqual(username, config.ADMIN_USERNAME);
    const okPass = auth.safeEqual(password, config.ADMIN_PASSWORD);
    if (!okUser || !okPass) {
      return http.sendJson(res, 401, { error: 'Usuario o contraseña incorrectos.' });
    }
    const admin = db.getUserByUsername(config.ADMIN_USERNAME);
    if (!admin || admin.role !== 'admin') {
      return http.sendJson(res, 500, { error: 'No se encontró la cuenta del Super Admin.' });
    }
    auth.startSession(req, res, admin.id);
    return http.sendJson(res, 200, {
      ok: true,
      admin: util.publicUser(admin),
      redirect: '/admin',
    });
  });

  route('POST', '/api/admin/logout', (req, res) => {
    auth.endSession(req, res);
    http.sendJson(res, 200, { ok: true });
  });

  route('GET', '/api/admin/me', (req, res) => {
    if (!req.user || req.user.role !== 'admin') {
      return http.sendJson(res, 401, { error: 'No has iniciado sesión como Super Admin.' });
    }
    http.sendJson(res, 200, { admin: util.publicUser(req.user) });
  });

  route('GET', '/api/admin/stats', adminOnly((req, res) => {
    http.sendJson(res, 200, db.adminStats());
  }));

  route('POST', '/api/admin/users', adminOnly(async (req, res) => {
    const body = await http.readJson(req, 64 * 1024);
    const name = util.str(body.name, 80);
    const email = util.str(body.email, 190).toLowerCase();
    const password = typeof body.password === 'string' ? body.password : '';
    const dni = util.str(body.dni, 12);
    const planId = util.str(body.plan, 40) || 'demo';
    if (name.length < 2) return http.sendJson(res, 400, { error: 'Ingresa el nombre del usuario.' });
    if (!util.emailValid(email)) return http.sendJson(res, 400, { error: 'Ingresa un correo válido.' });
    if (password.length < 8) {
      return http.sendJson(res, 400, { error: 'La contraseña debe tener al menos 8 caracteres.' });
    }
    if (dni && !/^\d{8}$/.test(dni)) return http.sendJson(res, 400, { error: 'El DNI debe tener 8 dígitos.' });
    if (!config.PLANS[planId]) return http.sendJson(res, 400, { error: 'Plan inválido.' });
    if (db.getUserByEmail(email)) {
      return http.sendJson(res, 409, { error: 'Este correo ya está registrado.' });
    }
    const user = db.createUser({
      name,
      email,
      passwordHash: auth.hashPassword(password),
      dni: dni || null,
      plan: planId,
    });
    http.sendJson(res, 201, { ok: true, user: userSummary(user) });
  }));

  route('GET', '/api/admin/users', adminOnly((req, res) => {
    const search = util.str(req.query.search, 100).toLowerCase();
    let users = db.listUsers();
    if (search) {
      users = users.filter(
        (u) =>
          String(u.name || '').toLowerCase().includes(search) ||
          String(u.email || '').toLowerCase().includes(search)
      );
    }
    http.sendJson(res, 200, { users: users.map(userSummary) });
  }));

  route('GET', '/api/admin/users/:id/files', adminOnly((req, res, params) => {
    const user = findUser(params.id);
    if (!user) return http.sendJson(res, 404, { error: 'Usuario no encontrado.' });
    const byId = new Map();
    for (const file of db.listAllFiles(user.id)) byId.set(file.id, file);
    for (const file of db.listTrash(user.id)) byId.set(file.id, file);
    const files = [...byId.values()]
      .sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)))
      .map(util.fileDto);
    http.sendJson(res, 200, {
      user: userSummary(user),
      files,
      folders: db.listFolders(user.id),
    });
  }));

  route('POST', '/api/admin/users/:id/plan', adminOnly(async (req, res, params) => {
    const user = findUser(params.id);
    if (!user) return http.sendJson(res, 404, { error: 'Usuario no encontrado.' });
    const body = await http.readJson(req, 16 * 1024);
    const planId = util.str(body.plan, 40);
    if (!config.PLANS[planId]) return http.sendJson(res, 400, { error: 'Plan inválido.' });
    db.updateUserPlan(user.id, planId);
    http.sendJson(res, 200, { ok: true, user: userSummary(db.getUserById(user.id)) });
  }));

  route('POST', '/api/admin/users/:id/extra', adminOnly(async (req, res, params) => {
    const user = findUser(params.id);
    if (!user) return http.sendJson(res, 404, { error: 'Usuario no encontrado.' });
    const body = await http.readJson(req, 16 * 1024);
    const gb = Number(body.gb);
    if (!Number.isFinite(gb) || gb < 0 || gb > 100000) {
      return http.sendJson(res, 400, { error: 'Cantidad de espacio inválida.' });
    }
    db.updateUserExtraSpace(user.id, Math.round(gb * config.GB));
    http.sendJson(res, 200, { ok: true, user: userSummary(db.getUserById(user.id)) });
  }));

  route('POST', '/api/admin/users/:id/block', adminOnly(async (req, res, params) => {
    const user = findUser(params.id);
    if (!user) return http.sendJson(res, 404, { error: 'Usuario no encontrado.' });
    const body = await http.readJson(req, 16 * 1024);
    const blocked = !!body.blocked;
    db.updateUserBlocked(user.id, blocked);
    if (blocked) db.deleteUserSessions(user.id);
    http.sendJson(res, 200, { ok: true, user: userSummary(db.getUserById(user.id)) });
  }));

  route('DELETE', '/api/admin/users/:id', adminOnly((req, res, params) => {
    const user = findUser(params.id);
    if (!user) return http.sendJson(res, 404, { error: 'Usuario no encontrado.' });
    filesLib.removeUserStorage(user.id);
    db.deleteUser(user.id);
    http.sendJson(res, 200, { ok: true });
  }));

  route('GET', '/api/admin/payments', adminOnly((req, res) => {
    const status = util.str(req.query.status, 20);
    let payments = db.listAllPayments();
    if (status) payments = payments.filter((p) => p.status === status);
    http.sendJson(res, 200, { payments: payments.map(util.paymentDto) });
  }));

  route('POST', '/api/admin/payments/:id/review', adminOnly(async (req, res, params) => {
    const payment = db.getPayment(Number(params.id));
    if (!payment) return http.sendJson(res, 404, { error: 'Pago no encontrado.' });
    if (payment.status !== 'pending') {
      return http.sendJson(res, 400, { error: 'Este pago ya fue revisado.' });
    }
    const body = await http.readJson(req, 16 * 1024);
    const action = util.str(body.action, 20);
    const note = util.str(body.note, 300);
    if (!['approve', 'reject'].includes(action)) {
      return http.sendJson(res, 400, { error: 'Acción inválida.' });
    }
    if (action === 'approve') {
      const user = db.getUserById(payment.user_id);
      if (!user) return http.sendJson(res, 404, { error: 'El usuario ya no existe.' });
      db.updateUserPlan(user.id, payment.plan);
    }
    const ok = db.reviewPayment(
      payment.id,
      action === 'approve' ? 'approved' : 'rejected',
      note,
      req.user.id
    );
    if (!ok) return http.sendJson(res, 409, { error: 'El pago ya fue revisado.' });
    http.sendJson(res, 200, { ok: true, payment: util.paymentDto(db.getPayment(payment.id)) });
  }));

  route('GET', '/api/admin/payments/:id/receipt', adminOnly((req, res, params) => {
    const payment = db.getPayment(Number(params.id));
    if (!payment || !payment.receipt_path) {
      return http.sendJson(res, 404, { error: 'Comprobante no encontrado.' });
    }
    const ext = filesLib.extOf(payment.receipt_path);
    filesLib.serveStoredFile(req, res, {
      filePath: filesLib.receiptPath(payment.user_id, payment.receipt_path),
      name: payment.receipt_name || 'comprobante.' + ext,
      ext,
      inline: true,
    });
  }));

  route('GET', '/api/admin/files/:id/preview', adminOnly((req, res, params) => {
    const file = db.getFileAny(String(params.id));
    if (!file) return http.sendJson(res, 404, { error: 'Archivo no encontrado.' });
    if (!filesLib.previewKind(file.ext)) {
      return http.sendJson(res, 415, { error: 'Este archivo no se puede previsualizar.' });
    }
    filesLib.serveStoredFile(req, res, {
      filePath: filesLib.storedPath(file.user_id, file.stored_name),
      name: file.name,
      ext: file.ext,
      inline: true,
    });
  }));

  route('GET', '/api/admin/files/:id/download', adminOnly((req, res, params) => {
    const file = db.getFileAny(String(params.id));
    if (!file) return http.sendJson(res, 404, { error: 'Archivo no encontrado.' });
    filesLib.serveStoredFile(req, res, {
      filePath: filesLib.storedPath(file.user_id, file.stored_name),
      name: file.name,
      ext: file.ext,
      inline: false,
    });
  }));
}

module.exports = { registerAdmin, adminOnly };
