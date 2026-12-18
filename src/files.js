'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { FILES_DIR, RECEIPTS_DIR, TMP_DIR } = require('./config');

function ensureDirs() {
  for (const dir of [FILES_DIR, RECEIPTS_DIR, TMP_DIR]) fs.mkdirSync(dir, { recursive: true });
}

function cleanTmp() {
  try {
    for (const name of fs.readdirSync(TMP_DIR)) {
      fs.rmSync(path.join(TMP_DIR, name), { force: true, recursive: true });
    }
  } catch {
    /* ignore */
  }
}

function sanitizeFilename(name) {
  let base = path.basename(String(name || 'archivo'));
  base = base.replace(/[\u0000-\u001f\u007f<>:"/\\|?*]/g, '_').trim();
  base = base.replace(/\s+/g, ' ');
  if (!base || base === '.' || base === '..') base = 'archivo';
  return base.slice(0, 180);
}

function extOf(name) {
  const m = /\.([a-z0-9]{1,10})$/i.exec(String(name || ''));
  return m ? m[1].toLowerCase() : '';
}

function storedNameFor(ext) {
  return crypto.randomUUID() + (ext ? '.' + ext : '');
}

const EXT_MIME = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  gif: 'image/gif',
  webp: 'image/webp',
  bmp: 'image/bmp',
  avif: 'image/avif',
  svg: 'image/svg+xml',
  pdf: 'application/pdf',
  mp4: 'video/mp4',
  webm: 'video/webm',
  ogg: 'video/ogg',
  ogv: 'video/ogg',
  mov: 'video/quicktime',
  mp3: 'audio/mpeg',
  wav: 'audio/wav',
  m4a: 'audio/mp4',
  aac: 'audio/aac',
  flac: 'audio/flac',
  zip: 'application/zip',
  rar: 'application/vnd.rar',
  '7z': 'application/x-7z-compressed',
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xls: 'application/vnd.ms-excel',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  ppt: 'application/vnd.ms-powerpoint',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  txt: 'text/plain',
  csv: 'text/csv',
  json: 'application/json',
  xml: 'application/xml',
};

function mimeFor(ext, fallback) {
  return EXT_MIME[String(ext || '').toLowerCase()] || fallback || 'application/octet-stream';
}

const IMAGE_EXT = new Set(['jpg', 'jpeg', 'png', 'gif', 'webp', 'bmp', 'avif']);
const VIDEO_EXT = new Set(['mp4', 'webm', 'ogg', 'ogv', 'mov']);
const AUDIO_EXT = new Set(['mp3', 'wav', 'm4a', 'aac', 'flac', 'oga']);

function previewKind(ext) {
  const e = String(ext || '').toLowerCase();
  if (IMAGE_EXT.has(e)) return 'image';
  if (e === 'pdf') return 'pdf';
  if (VIDEO_EXT.has(e)) return 'video';
  if (AUDIO_EXT.has(e)) return 'audio';
  return null;
}

function storedPath(userId, storedName) {
  return path.join(FILES_DIR, String(userId), storedName);
}

function receiptPath(userId, storedName) {
  return path.join(RECEIPTS_DIR, String(userId), storedName);
}

function moveFile(from, to) {
  fs.mkdirSync(path.dirname(to), { recursive: true });
  try {
    fs.renameSync(from, to);
  } catch {
    fs.copyFileSync(from, to);
    fs.rmSync(from, { force: true });
  }
}

function storeUpload(tempPath, userId, storedName) {
  moveFile(tempPath, storedPath(userId, storedName));
}

function storeReceipt(tempPath, userId, storedName) {
  moveFile(tempPath, receiptPath(userId, storedName));
}

function removeStoredFile(userId, storedName) {
  try {
    fs.rmSync(storedPath(userId, storedName), { force: true });
  } catch {
    /* ignore */
  }
}

function removeReceipt(userId, storedName) {
  try {
    fs.rmSync(receiptPath(userId, storedName), { force: true });
  } catch {
    /* ignore */
  }
}

function removeUserStorage(userId) {
  fs.rmSync(path.join(FILES_DIR, String(userId)), { recursive: true, force: true });
  fs.rmSync(path.join(RECEIPTS_DIR, String(userId)), { recursive: true, force: true });
}

function uniqueName(existingNames, desired) {
  const taken = new Set(existingNames.map((n) => n.toLowerCase()));
  if (!taken.has(desired.toLowerCase())) return desired;
  const ext = extOf(desired);
  const base = ext ? desired.slice(0, -(ext.length + 1)) : desired;
  for (let i = 1; i < 1000; i++) {
    const candidate = `${base} (${i})${ext ? '.' + ext : ''}`;
    if (!taken.has(candidate.toLowerCase())) return candidate;
  }
  return `${base}-${Date.now()}${ext ? '.' + ext : ''}`;
}

function contentDisposition(type, name) {
  const fallback = String(name).replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_');
  return `${type}; filename="${fallback}"; filename*=UTF-8''${encodeURIComponent(name)}`;
}

/**
 * Sirve un archivo desde disco con soporte de Range (video/audio/PDF).
 */
function serveStoredFile(req, res, { filePath, name, ext, inline = false }) {
  let stat;
  try {
    stat = fs.statSync(filePath);
  } catch {
    res.writeHead(404, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ error: 'Archivo no encontrado en el almacenamiento.' }));
    return;
  }
  const mime = mimeFor(ext);
  const disposition = contentDisposition(inline ? 'inline' : 'attachment', name);
  const headers = {
    'Content-Type': mime,
    'Content-Disposition': disposition,
    'Accept-Ranges': 'bytes',
    'Cache-Control': 'private, no-store',
    'X-Content-Type-Options': 'nosniff',
  };

  const range = req.headers.range;
  if (range) {
    const m = /^bytes=(\d*)-(\d*)$/.exec(String(range));
    if (m) {
      let start;
      let end;
      if (m[1] === '') {
        const suffix = Number(m[2]);
        start = Math.max(0, stat.size - suffix);
        end = stat.size - 1;
      } else {
        start = Number(m[1]);
        end = m[2] ? Math.min(Number(m[2]), stat.size - 1) : stat.size - 1;
      }
      if (Number.isFinite(start) && Number.isFinite(end) && start <= end && start < stat.size) {
        headers['Content-Range'] = `bytes ${start}-${end}/${stat.size}`;
        headers['Content-Length'] = end - start + 1;
        res.writeHead(206, headers);
        fs.createReadStream(filePath, { start, end }).pipe(res);
        return;
      }
      res.writeHead(416, { 'Content-Range': `bytes */${stat.size}` });
      res.end();
      return;
    }
  }

  headers['Content-Length'] = stat.size;
  res.writeHead(200, headers);
  if (req.method === 'HEAD') {
    res.end();
    return;
  }
  fs.createReadStream(filePath).pipe(res);
}

module.exports = {
  ensureDirs,
  cleanTmp,
  sanitizeFilename,
  extOf,
  storedNameFor,
  mimeFor,
  previewKind,
  storedPath,
  receiptPath,
  storeUpload,
  storeReceipt,
  removeStoredFile,
  removeReceipt,
  removeUserStorage,
  uniqueName,
  serveStoredFile,
  contentDisposition,
};
