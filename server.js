'use strict';

const http = require('node:http');
const config = require('./src/config');
const db = require('./src/db');
const auth = require('./src/auth');
const httpLib = require('./src/http');
const filesLib = require('./src/files');
const { registerApi } = require('./src/api');
const { registerAdmin } = require('./src/admin');

filesLib.ensureDirs();
filesLib.cleanTmp();
db.ensureAdminUser();
db.cleanExpiredSessions();
setInterval(() => db.cleanExpiredSessions(), 60 * 60 * 1000).unref();

const routes = [];

function route(method, pattern, handler) {
  const keys = [];
  const escaped = pattern.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const source = escaped.replace(/:([A-Za-z_][A-Za-z0-9_]*)/g, (_, key) => {
    keys.push(key);
    return '([^/]+)';
  });
  routes.push({ method, regex: new RegExp(`^${source}$`), keys, handler });
}

registerApi(route);
registerAdmin(route);

const PAGES = {
  '/': 'index.html',
  '/login': 'login.html',
  '/registro': 'register.html',
  '/recuperar': 'forgot.html',
  '/reset': 'reset.html',
  '/panel': 'dashboard.html',
  '/admin': 'admin.html',
  '/admin/login': 'admin-login.html',
};

async function run(handler, req, res, params) {
  try {
    await handler(req, res, params);
  } catch (err) {
    if (res.headersSent) {
      res.destroy();
      return;
    }
    const status = err.status || 500;
    if (status >= 500) console.error(err);
    httpLib.sendJson(res, status, {
      error: status >= 500 ? 'Error interno del servidor.' : err.message,
      ...(err.code ? { code: err.code } : {}),
    });
  }
}

const server = http.createServer(async (req, res) => {
  httpLib.securityHeaders(res);
  let url;
  let pathname;
  try {
    url = new URL(req.url, 'http://localhost');
    pathname = decodeURIComponent(url.pathname);
  } catch {
    return httpLib.sendText(res, 400, 'Solicitud inválida');
  }
  req.pathname = pathname;
  req.query = Object.fromEntries(url.searchParams.entries());
  req.user = auth.currentUser(req);

  for (const r of routes) {
    if (r.method !== req.method) continue;
    const match = r.regex.exec(pathname);
    if (!match) continue;
    const params = {};
    r.keys.forEach((key, i) => {
      params[key] = match[i + 1];
    });
    return run(r.handler, req, res, params);
  }

  if (pathname.startsWith('/api/')) {
    return httpLib.sendJson(res, 404, { error: 'Ruta no encontrada.' });
  }

  if (pathname.startsWith('/s/') && pathname.length > 3) {
    return httpLib.sendPage(res, 'share.html');
  }

  if (PAGES[pathname]) {
    const isAdminPanel = pathname === '/admin';
    const isAdminLogin = pathname === '/admin/login';
    const isPanel = pathname === '/panel';
    const isAuthPage = ['/login', '/registro'].includes(pathname);

    if (isPanel) {
      if (!req.user || req.user.blocked) return httpLib.sendRedirect(res, '/login');
      if (req.user.role === 'admin') return httpLib.sendRedirect(res, '/admin');
    }
    if (isAdminPanel && (!req.user || req.user.role !== 'admin')) {
      return httpLib.sendRedirect(res, '/admin/login');
    }
    if (isAdminLogin && req.user && req.user.role === 'admin') {
      return httpLib.sendRedirect(res, '/admin');
    }
    if (isAuthPage && req.user && !req.user.blocked) {
      return httpLib.sendRedirect(res, req.user.role === 'admin' ? '/admin' : '/panel');
    }
    return httpLib.sendPage(res, PAGES[pathname]);
  }

  if (pathname === '/favicon.ico') {
    return httpLib.serveStatic(req, res, '/img/favicon.svg');
  }

  if (httpLib.serveStatic(req, res, pathname)) return;
  return httpLib.sendPage(res, '404.html', 404);
});

server.requestTimeout = 24 * 60 * 60 * 1000;
server.headersTimeout = 60 * 1000;

server.on('error', (err) => {
  if (err.code === 'EADDRINUSE') {
    console.error(`\nEl puerto ${config.PORT} ya está en uso. Cambia PORT en .env o cierra la otra aplicación.\n`);
  } else {
    console.error(err);
  }
  process.exit(1);
});

server.listen(config.PORT, () => {
  console.log('');
  console.log('  ███ MI DISCO · Tu disco duro en la nube, siempre contigo');
  console.log(`  Servidor:      http://localhost:${config.PORT}`);
  console.log(`  Panel admin:   http://localhost:${config.PORT}/admin`);
  console.log(`  Super Admin:   usuario ${config.ADMIN_USERNAME} (contraseña en .env)`);
  console.log('');
});

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 2000).unref();
  });
}
