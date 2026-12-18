'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { DATA_DIR, ADMIN_USERNAME } = require('./config');

fs.mkdirSync(DATA_DIR, { recursive: true });

const db = new DatabaseSync(path.join(DATA_DIR, 'midisco.db'));

db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA foreign_keys = ON;

  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    email TEXT UNIQUE,
    username TEXT UNIQUE,
    password_hash TEXT,
    dni TEXT,
    plan TEXT NOT NULL DEFAULT 'demo',
    extra_space INTEGER NOT NULL DEFAULT 0,
    blocked INTEGER NOT NULL DEFAULT 0,
    role TEXT NOT NULL DEFAULT 'user',
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS sessions (
    token_hash TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL,
    expires_at TEXT NOT NULL,
    ip TEXT,
    agent TEXT
  );

  CREATE TABLE IF NOT EXISTS folders (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    parent_id INTEGER REFERENCES folders(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS files (
    id TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    folder_id INTEGER REFERENCES folders(id) ON DELETE SET NULL,
    name TEXT NOT NULL,
    stored_name TEXT NOT NULL,
    size INTEGER NOT NULL,
    mime TEXT,
    ext TEXT,
    created_at TEXT NOT NULL,
    deleted_at TEXT
  );

  CREATE TABLE IF NOT EXISTS shares (
    token TEXT PRIMARY KEY,
    file_id TEXT NOT NULL REFERENCES files(id) ON DELETE CASCADE,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL,
    downloads INTEGER NOT NULL DEFAULT 0
  );

  CREATE TABLE IF NOT EXISTS payments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    plan TEXT NOT NULL,
    amount REAL NOT NULL,
    method TEXT NOT NULL,
    receipt_name TEXT,
    receipt_path TEXT,
    note TEXT,
    status TEXT NOT NULL DEFAULT 'pending',
    admin_note TEXT,
    created_at TEXT NOT NULL,
    reviewed_at TEXT,
    reviewed_by INTEGER
  );

  CREATE TABLE IF NOT EXISTS password_resets (
    token_hash TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL,
    expires_at TEXT NOT NULL,
    used INTEGER NOT NULL DEFAULT 0
  );

  CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);
  CREATE INDEX IF NOT EXISTS idx_files_user ON files(user_id);
  CREATE INDEX IF NOT EXISTS idx_files_folder ON files(folder_id);
  CREATE INDEX IF NOT EXISTS idx_folders_user ON folders(user_id);
  CREATE INDEX IF NOT EXISTS idx_payments_user ON payments(user_id);
  CREATE INDEX IF NOT EXISTS idx_payments_status ON payments(status);
`);

const now = () => new Date().toISOString();

/* ------------------------------- USERS -------------------------------- */
const q = {
  userById: db.prepare('SELECT * FROM users WHERE id = ?'),
  userByEmail: db.prepare('SELECT * FROM users WHERE email = ?'),
  userByUsername: db.prepare('SELECT * FROM users WHERE username = ?'),
  insertUser: db.prepare(
    'INSERT INTO users (name, email, username, password_hash, dni, plan, role, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
  ),
  updatePassword: db.prepare('UPDATE users SET password_hash = ? WHERE id = ?'),
  updatePlan: db.prepare('UPDATE users SET plan = ? WHERE id = ?'),
  updateExtra: db.prepare('UPDATE users SET extra_space = ? WHERE id = ?'),
  updateBlocked: db.prepare('UPDATE users SET blocked = ? WHERE id = ?'),
  deleteUser: db.prepare('DELETE FROM users WHERE id = ?'),
  allUsers: db.prepare("SELECT * FROM users WHERE role = 'user' ORDER BY created_at DESC"),
};

function getUserById(id) {
  return q.userById.get(id);
}
function getUserByEmail(email) {
  return q.userByEmail.get(email);
}
function getUserByUsername(username) {
  return q.userByUsername.get(username);
}
function createUser({ name, email, username = null, passwordHash, dni = null, plan = 'demo', role = 'user' }) {
  const res = q.insertUser.run(name, email, username, passwordHash, dni, plan, role, now());
  return getUserById(Number(res.lastInsertRowid));
}
function updateUserPassword(userId, hash) {
  q.updatePassword.run(hash, userId);
}
function updateUserPlan(userId, plan) {
  q.updatePlan.run(plan, userId);
}
function updateUserExtraSpace(userId, bytes) {
  q.updateExtra.run(bytes, userId);
}
function updateUserBlocked(userId, blocked) {
  q.updateBlocked.run(blocked ? 1 : 0, userId);
}
function deleteUser(userId) {
  q.deleteUser.run(userId);
}
function listUsers() {
  return q.allUsers.all();
}

/* ------------------------------ SESSIONS ------------------------------- */
const s = {
  insert: db.prepare(
    'INSERT INTO sessions (token_hash, user_id, created_at, expires_at, ip, agent) VALUES (?, ?, ?, ?, ?, ?)'
  ),
  get: db.prepare(
    'SELECT s.token_hash, s.expires_at, u.* FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ?'
  ),
  del: db.prepare('DELETE FROM sessions WHERE token_hash = ?'),
  delUser: db.prepare('DELETE FROM sessions WHERE user_id = ?'),
  delExpired: db.prepare('DELETE FROM sessions WHERE expires_at < ?'),
};

function createSession(tokenHash, userId, expiresAt, ip, agent) {
  s.insert.run(tokenHash, userId, now(), expiresAt, ip || null, agent || null);
}
function getSessionUser(tokenHash) {
  const row = s.get.get(tokenHash);
  if (!row) return null;
  if (row.expires_at < now()) {
    s.del.run(tokenHash);
    return null;
  }
  return row;
}
function deleteSession(tokenHash) {
  s.del.run(tokenHash);
}
function deleteUserSessions(userId) {
  s.delUser.run(userId);
}
function cleanExpiredSessions() {
  s.delExpired.run(now());
}

/* ------------------------------- FOLDERS ------------------------------- */
const fo = {
  list: db.prepare('SELECT * FROM folders WHERE user_id = ? ORDER BY name COLLATE NOCASE'),
  get: db.prepare('SELECT * FROM folders WHERE id = ? AND user_id = ?'),
  insert: db.prepare('INSERT INTO folders (user_id, name, parent_id, created_at) VALUES (?, ?, ?, ?)'),
  rename: db.prepare('UPDATE folders SET name = ? WHERE id = ? AND user_id = ?'),
  move: db.prepare('UPDATE folders SET parent_id = ? WHERE id = ? AND user_id = ?'),
  del: db.prepare('DELETE FROM folders WHERE id = ? AND user_id = ?'),
  children: db.prepare('SELECT * FROM folders WHERE parent_id = ? AND user_id = ?'),
};

function listFolders(userId) {
  return fo.list.all(userId);
}
function getFolder(id, userId) {
  return fo.get.get(id, userId);
}
function createFolder(userId, name, parentId = null) {
  const res = fo.insert.run(userId, name, parentId, now());
  return getFolder(Number(res.lastInsertRowid), userId);
}
function renameFolder(id, userId, name) {
  fo.rename.run(name, id, userId);
}
function moveFolder(id, userId, parentId) {
  fo.move.run(parentId, id, userId);
}
function deleteFolder(id, userId) {
  fo.del.run(id, userId);
}
function folderChildren(id, userId) {
  return fo.children.all(id, userId);
}

/* -------------------------------- FILES -------------------------------- */
const f = {
  insert: db.prepare(
    'INSERT INTO files (id, user_id, folder_id, name, stored_name, size, mime, ext, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
  ),
  get: db.prepare('SELECT * FROM files WHERE id = ? AND user_id = ?'),
  getAny: db.prepare('SELECT * FROM files WHERE id = ?'),
  listFolder: db.prepare(
    'SELECT * FROM files WHERE user_id = ? AND deleted_at IS NULL AND folder_id IS ? ORDER BY created_at DESC'
  ),
  listAll: db.prepare(
    'SELECT * FROM files WHERE user_id = ? AND deleted_at IS NULL ORDER BY created_at DESC'
  ),
  search: db.prepare(
    "SELECT * FROM files WHERE user_id = ? AND deleted_at IS NULL AND name LIKE ? ESCAPE '\\' ORDER BY created_at DESC"
  ),
  trash: db.prepare(
    'SELECT * FROM files WHERE user_id = ? AND deleted_at IS NOT NULL ORDER BY deleted_at DESC'
  ),
  rename: db.prepare('UPDATE files SET name = ? WHERE id = ? AND user_id = ?'),
  move: db.prepare('UPDATE files SET folder_id = ? WHERE id = ? AND user_id = ?'),
  softDelete: db.prepare('UPDATE files SET deleted_at = ? WHERE id = ? AND user_id = ?'),
  restore: db.prepare('UPDATE files SET deleted_at = NULL WHERE id = ? AND user_id = ?'),
  delete: db.prepare('DELETE FROM files WHERE id = ? AND user_id = ?'),
  used: db.prepare('SELECT COALESCE(SUM(size), 0) AS total FROM files WHERE user_id = ?'),
  count: db.prepare('SELECT COUNT(*) AS n FROM files WHERE user_id = ? AND deleted_at IS NULL'),
  countAll: db.prepare('SELECT COUNT(*) AS n FROM files WHERE user_id = ?'),
  shared: db.prepare(
    `SELECT fi.*, sh.token AS share_token, sh.created_at AS shared_at, sh.downloads AS share_downloads
     FROM shares sh JOIN files fi ON fi.id = sh.file_id
     WHERE sh.user_id = ? AND fi.deleted_at IS NULL ORDER BY sh.created_at DESC`
  ),
};

function insertFile(file) {
  f.insert.run(file.id, file.userId, file.folderId, file.name, file.storedName, file.size, file.mime, file.ext, now());
}
function getFile(id, userId) {
  return f.get.get(id, userId);
}
function getFileAny(id) {
  return f.getAny.get(id);
}
function listFiles(userId, { folderId = null, search = '' } = {}) {
  if (search) {
    const escaped = search.replace(/[\\%_]/g, (m) => '\\' + m);
    return f.search.all(userId, `%${escaped}%`);
  }
  return f.listFolder.all(userId, folderId);
}
function listAllFiles(userId) {
  return f.listAll.all(userId);
}
function listTrash(userId) {
  return f.trash.all(userId);
}
function listShared(userId) {
  return f.shared.all(userId);
}
function renameFile(id, userId, name) {
  f.rename.run(name, id, userId);
}
function moveFile(id, userId, folderId) {
  f.move.run(folderId, id, userId);
}
function softDeleteFile(id, userId) {
  f.softDelete.run(now(), id, userId);
}
function restoreFile(id, userId) {
  f.restore.run(id, userId);
}
function deleteFileRow(id, userId) {
  f.delete.run(id, userId);
}
function usedBytes(userId) {
  return Number(f.used.get(userId).total);
}
function countFiles(userId) {
  return Number(f.count.get(userId).n);
}
function countAllFiles(userId) {
  return Number(f.countAll.get(userId).n);
}

/* -------------------------------- SHARES ------------------------------- */
const sh = {
  byFile: db.prepare('SELECT * FROM shares WHERE file_id = ?'),
  insert: db.prepare('INSERT INTO shares (token, file_id, user_id, created_at) VALUES (?, ?, ?, ?)'),
  byToken: db.prepare(
    `SELECT sh.*, fi.name, fi.size, fi.mime, fi.ext, fi.created_at AS file_created_at,
            u.name AS owner_name
     FROM shares sh JOIN files fi ON fi.id = sh.file_id JOIN users u ON u.id = sh.user_id
     WHERE sh.token = ? AND fi.deleted_at IS NULL`
  ),
  incDownload: db.prepare('UPDATE shares SET downloads = downloads + 1 WHERE token = ?'),
  del: db.prepare('DELETE FROM shares WHERE file_id = ? AND user_id = ?'),
};
function getShareByFile(fileId) {
  return sh.byFile.get(fileId);
}
function createShare(token, fileId, userId) {
  sh.insert.run(token, fileId, userId, now());
}
function getShareByToken(token) {
  return sh.byToken.get(token);
}
function incrementShareDownload(token) {
  sh.incDownload.run(token);
}
function deleteShare(fileId, userId) {
  sh.del.run(fileId, userId);
}

/* ------------------------------- PAYMENTS ------------------------------ */
const p = {
  insert: db.prepare(
    'INSERT INTO payments (user_id, plan, amount, method, receipt_name, receipt_path, note, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
  ),
  get: db.prepare('SELECT * FROM payments WHERE id = ?'),
  mine: db.prepare(
    `SELECT p.*, u.name AS user_name, u.email AS user_email
     FROM payments p JOIN users u ON u.id = p.user_id WHERE p.user_id = ? ORDER BY p.created_at DESC`
  ),
  pendingByUser: db.prepare(
    "SELECT * FROM payments WHERE user_id = ? AND status = 'pending' ORDER BY created_at DESC LIMIT 1"
  ),
  latestByUser: db.prepare('SELECT * FROM payments WHERE user_id = ? ORDER BY created_at DESC LIMIT 1'),
  all: db.prepare(
    `SELECT p.*, u.name AS user_name, u.email AS user_email, u.plan AS user_plan
     FROM payments p JOIN users u ON u.id = p.user_id ORDER BY
     CASE p.status WHEN 'pending' THEN 0 ELSE 1 END, p.created_at DESC`
  ),
  review: db.prepare(
    "UPDATE payments SET status = ?, admin_note = ?, reviewed_at = ?, reviewed_by = ? WHERE id = ? AND status = 'pending'"
  ),
};
function createPayment(payment) {
  const res = p.insert.run(
    payment.userId,
    payment.plan,
    payment.amount,
    payment.method,
    payment.receiptName || null,
    payment.receiptPath || null,
    payment.note || null,
    now()
  );
  return p.get.get(Number(res.lastInsertRowid));
}
function getPayment(id) {
  return p.get.get(id);
}
function listMyPayments(userId) {
  return p.mine.all(userId);
}
function pendingPaymentForUser(userId) {
  return p.pendingByUser.get(userId);
}
function latestPaymentForUser(userId) {
  return p.latestByUser.get(userId);
}
function listAllPayments() {
  return p.all.all();
}
function reviewPayment(id, status, adminNote, adminId) {
  const res = p.review.run(status, adminNote || null, now(), adminId, id);
  return res.changes > 0;
}

/* --------------------------- PASSWORD RESETS --------------------------- */
const pr = {
  insert: db.prepare('INSERT INTO password_resets (token_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)'),
  get: db.prepare('SELECT * FROM password_resets WHERE token_hash = ?'),
  use: db.prepare('UPDATE password_resets SET used = 1 WHERE token_hash = ?'),
  delUser: db.prepare('DELETE FROM password_resets WHERE user_id = ?'),
};
function createPasswordReset(tokenHash, userId, expiresAt) {
  pr.insert.run(tokenHash, userId, now(), expiresAt);
}
function getPasswordReset(tokenHash) {
  return pr.get.get(tokenHash);
}
function usePasswordReset(tokenHash) {
  pr.use.run(tokenHash);
}
function deletePasswordResets(userId) {
  pr.delUser.run(userId);
}

/* ------------------------------- ADMIN --------------------------------- */
function adminStats() {
  const users = db.prepare("SELECT COUNT(*) AS n FROM users WHERE role = 'user'").get().n;
  const used = db.prepare(
    `SELECT COALESCE(SUM(size), 0) AS total FROM files
     WHERE user_id IN (SELECT id FROM users WHERE role = 'user')`
  ).get().total;
  const pending = db.prepare("SELECT COUNT(*) AS n FROM payments WHERE status = 'pending'").get().n;
  const premium = db.prepare(
    "SELECT COUNT(*) AS n FROM users WHERE role = 'user' AND plan LIKE 'premium%'"
  ).get().n;
  return { users: Number(users), usedBytes: Number(used), pendingPayments: Number(pending), premiumUsers: Number(premium) };
}

function ensureAdminUser() {
  const admin = db.prepare("SELECT * FROM users WHERE role = 'admin' LIMIT 1").get();
  if (!admin) {
    q.insertUser.run('Super Admin', null, ADMIN_USERNAME, null, null, 'demo', 'admin', now());
  } else if (admin.username !== ADMIN_USERNAME) {
    db.prepare('UPDATE users SET username = ? WHERE id = ?').run(ADMIN_USERNAME, admin.id);
  }
}

module.exports = {
  db,
  now,
  getUserById,
  getUserByEmail,
  getUserByUsername,
  createUser,
  updateUserPassword,
  updateUserPlan,
  updateUserExtraSpace,
  updateUserBlocked,
  deleteUser,
  listUsers,
  createSession,
  getSessionUser,
  deleteSession,
  deleteUserSessions,
  cleanExpiredSessions,
  listFolders,
  getFolder,
  createFolder,
  renameFolder,
  moveFolder,
  deleteFolder,
  folderChildren,
  insertFile,
  getFile,
  getFileAny,
  listFiles,
  listAllFiles,
  listTrash,
  listShared,
  renameFile,
  moveFile,
  softDeleteFile,
  restoreFile,
  deleteFileRow,
  usedBytes,
  countFiles,
  countAllFiles,
  getShareByFile,
  createShare,
  getShareByToken,
  incrementShareDownload,
  deleteShare,
  createPayment,
  getPayment,
  listMyPayments,
  pendingPaymentForUser,
  latestPaymentForUser,
  listAllPayments,
  reviewPayment,
  createPasswordReset,
  getPasswordReset,
  usePasswordReset,
  deletePasswordResets,
  adminStats,
  ensureAdminUser,
};
