'use strict';

/**
 * Respaldo consistente de MI DISCO.
 * Copia la base de datos (usando VACUUM INTO para no corromperla si el
 * servidor está corriendo) y todos los archivos subidos.
 *
 * Uso:  node scripts/backup.js
 * Conserva los últimos 10 respaldos (configurable con BACKUP_KEEP).
 */

const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { ROOT, DATA_DIR, STORAGE_DIR } = require('../src/config');

const KEEP = Math.max(1, Number(process.env.BACKUP_KEEP || 10));
const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
const backupRoot = path.join(ROOT, 'backups');
const target = path.join(backupRoot, `midisco-${stamp}`);
fs.mkdirSync(target, { recursive: true });

const dbPath = path.join(DATA_DIR, 'midisco.db');
if (fs.existsSync(dbPath)) {
  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA busy_timeout = 5000;');
  const dest = path.join(target, 'midisco.db');
  db.exec(`VACUUM INTO '${dest.replace(/'/g, "''")}'`);
  db.close();
  console.log('Base de datos respaldada:', dest);
} else {
  console.log('Todavía no existe base de datos:', dbPath);
}

if (fs.existsSync(STORAGE_DIR)) {
  fs.cpSync(STORAGE_DIR, path.join(target, 'storage'), { recursive: true });
  console.log('Archivos respaldados en:', path.join(target, 'storage'));
}

const dirs = fs.readdirSync(backupRoot).filter((d) => d.startsWith('midisco-')).sort();
while (dirs.length > KEEP) {
  const old = dirs.shift();
  fs.rmSync(path.join(backupRoot, old), { recursive: true, force: true });
  console.log('Respaldo antiguo eliminado:', old);
}

console.log(`\nRespaldo listo: ${target}`);
