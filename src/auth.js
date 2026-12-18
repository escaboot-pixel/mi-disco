'use strict';

const crypto = require('node:crypto');
const { SESSION_DAYS } = require('./config');
const db = require('./db');
const { parseCookies, serializeCookie, appendCookie, isHttps, sendJson } = require('./http');

const COOKIE = 'midisco_session';

function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(String(password), salt, 64);
  return `scrypt$${salt.toString('hex')}$${hash.toString('hex')}`;
}

function verifyPassword(password, stored) {
  if (!stored || typeof stored !== 'string') return false;
  const parts = stored.split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  try {
    const salt = Buffer.from(parts[1], 'hex');
    const expected = Buffer.from(parts[2], 'hex');
    const actual = crypto.scryptSync(String(password), salt, expected.length);
    return crypto.timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}

function sha256(value) {
  return crypto.createHash('sha256').update(value).digest('hex');
}

function startSession(req, res, userId) {
  const token = crypto.randomBytes(32).toString('base64url');
  const days = SESSION_DAYS;
  const expires = new Date(Date.now() + days * 24 * 60 * 60 * 1000);
  db.createSession(
    sha256(token),
    userId,
    expires.toISOString(),
    req.socket.remoteAddress || null,
    String(req.headers['user-agent'] || '').slice(0, 200)
  );
  appendCookie(
    res,
    serializeCookie(COOKIE, token, {
      maxAge: days * 24 * 60 * 60,
      httpOnly: true,
      sameSite: 'Lax',
      secure: isHttps(req),
    })
  );
}

function endSession(req, res) {
  const token = parseCookies(req)[COOKIE];
  if (token) db.deleteSession(sha256(token));
  appendCookie(res, serializeCookie(COOKIE, '', { maxAge: 0 }));
}

function currentUser(req) {
  const token = parseCookies(req)[COOKIE];
  if (!token) return null;
  const user = db.getSessionUser(sha256(token));
  if (!user) return null;
  return user;
}

function attachUser(req, res, next) {
  req.user = currentUser(req);
  next();
}

function requireAuth(req, res, next) {
  if (!req.user) return sendJson(res, 401, { error: 'Debes iniciar sesión.' });
  if (req.user.blocked) {
    return sendJson(res, 403, { error: 'Tu cuenta está bloqueada. Contacta a soporte.' });
  }
  next();
}

function requireAdmin(req, res, next) {
  if (!req.user || req.user.role !== 'admin') {
    return sendJson(res, 403, { error: 'Acceso exclusivo del Super Admin.' });
  }
  next();
}

/* Rate limiting sencillo en memoria */
const buckets = new Map();
function rateLimit(key, max = 10, windowMs = 10 * 60 * 1000) {
  const now = Date.now();
  let bucket = buckets.get(key);
  if (!bucket || now > bucket.resetAt) {
    bucket = { count: 0, resetAt: now + windowMs };
    buckets.set(key, bucket);
  }
  bucket.count += 1;
  if (buckets.size > 5000) {
    for (const [k, v] of buckets) if (now > v.resetAt) buckets.delete(k);
  }
  return bucket.count <= max;
}

function safeEqual(a, b) {
  const bufA = Buffer.from(String(a));
  const bufB = Buffer.from(String(b));
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

module.exports = {
  COOKIE,
  hashPassword,
  verifyPassword,
  sha256,
  startSession,
  endSession,
  currentUser,
  attachUser,
  requireAuth,
  requireAdmin,
  rateLimit,
  safeEqual,
};
