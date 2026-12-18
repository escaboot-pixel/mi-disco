'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { TMP_DIR } = require('./config');

const HEADERS_END = Buffer.from('\r\n\r\n');

function httpError(status, message, code) {
  const err = new Error(message);
  err.status = status;
  if (code) err.code = code;
  return err;
}

function parseHeaders(text) {
  const headers = {};
  for (const line of text.split('\r\n')) {
    const idx = line.indexOf(':');
    if (idx === -1) continue;
    headers[line.slice(0, idx).trim().toLowerCase()] = line.slice(idx + 1).trim();
  }
  return headers;
}

/**
 * Parser multipart/form-data por streaming (sin dependencias).
 * Guarda las partes de archivo en archivos temporales y devuelve sus rutas.
 */
function parseMultipart(req, opts = {}) {
  const maxFileBytes = opts.maxFileBytes ?? Infinity;
  const maxFiles = opts.maxFiles ?? 20;
  const maxFieldBytes = opts.maxFieldBytes ?? 64 * 1024;

  return new Promise((resolve, reject) => {
    const ctype = String(req.headers['content-type'] || '');
    const m = /boundary=(?:"([^"]+)"|([^;]+))/i.exec(ctype);
    if (!/multipart\/form-data/i.test(ctype) || !m) {
      reject(httpError(400, 'Se esperaba multipart/form-data'));
      return;
    }
    const boundary = (m[1] || m[2]).trim();
    if (!boundary || boundary.length > 200) {
      reject(httpError(400, 'Boundary inválido'));
      return;
    }

    const delimiter = Buffer.from('\r\n--' + boundary);
    const first = Buffer.from('--' + boundary);

    let buf = Buffer.alloc(0);
    let state = 'start';
    let current = null;
    let fileBytes = 0;
    let finished = false;
    const fields = {};
    const parts = [];
    const pendingStreams = [];

    function cleanup() {
      if (current && current.stream) current.stream.destroy();
      for (const part of parts) {
        try {
          fs.rmSync(part.tempPath, { force: true });
        } catch {
          /* ignore */
        }
      }
    }

    function fail(err) {
      if (finished) return;
      finished = true;
      cleanup();
      reject(err);
    }

    req.on('data', (chunk) => {
      if (finished) return;
      buf = buf.length ? Buffer.concat([buf, chunk]) : chunk;
      try {
        processBuffer();
      } catch (err) {
        fail(err);
      }
    });

    req.on('end', () => {
      if (finished) return;
      if (state !== 'end') {
        fail(httpError(400, 'Carga de archivo incompleta'));
        return;
      }
      finished = true;
      Promise.all(pendingStreams)
        .then(() => resolve({ fields, files: parts }))
        .catch(fail);
    });

    req.on('error', (err) => fail(err));

    function writeData(data) {
      if (!data.length) return;
      if (current.isField) {
        if (current.value.length + data.length > maxFieldBytes) {
          throw httpError(413, 'Campo de formulario demasiado grande');
        }
        current.value += data.toString('utf8');
        return;
      }
      fileBytes += data.length;
      if (fileBytes > maxFileBytes) {
        throw httpError(413, 'No tienes espacio suficiente, mejora tu plan', 'NO_SPACE');
      }
      current.size += data.length;
      const ok = current.stream.write(data);
      if (!ok) {
        req.pause();
        current.stream.once('drain', () => req.resume());
      }
    }

    function finishPart() {
      if (!current) return;
      if (current.isField) {
        fields[current.field] = current.value;
      } else {
        current.stream.end();
        parts.push({
          field: current.field,
          filename: current.filename,
          mime: current.mime,
          size: current.size,
          tempPath: current.tempPath,
        });
      }
      current = null;
    }

    function processBuffer() {
      while (!finished) {
        if (state === 'start') {
          const idx = buf.indexOf(first);
          if (idx === -1) {
            buf = buf.subarray(Math.max(0, buf.length - first.length));
            return;
          }
          buf = buf.subarray(idx + first.length);
          state = 'afterBoundary';
          continue;
        }

        if (state === 'afterBoundary') {
          if (buf.length < 2) return;
          if (buf[0] === 0x2d && buf[1] === 0x2d) {
            state = 'end';
            buf = buf.subarray(2);
            continue;
          }
          if (buf[0] === 0x0d && buf[1] === 0x0a) buf = buf.subarray(2);
          state = 'headers';
          continue;
        }

        if (state === 'headers') {
          const idx = buf.indexOf(HEADERS_END);
          if (idx === -1) {
            if (buf.length > 64 * 1024) throw httpError(400, 'Encabezados de formulario inválidos');
            return;
          }
          const headerText = buf.subarray(0, idx).toString('utf8');
          buf = buf.subarray(idx + HEADERS_END.length);
          const headers = parseHeaders(headerText);
          const dispo = headers['content-disposition'] || '';
          const nameMatch = /(?:^|;)\s*name="([^"]*)"/i.exec(dispo);
          const fileMatch = /(?:^|;)\s*filename="([^"]*)"/i.exec(dispo);
          const field = nameMatch ? nameMatch[1] : '';

          if (fileMatch !== null) {
            if (parts.length >= maxFiles) throw httpError(413, 'Demasiados archivos en una sola carga');
            const tempPath = path.join(TMP_DIR, crypto.randomUUID());
            const stream = fs.createWriteStream(tempPath);
            const done = new Promise((resolveStream, rejectStream) => {
              stream.on('finish', resolveStream);
              stream.on('error', rejectStream);
            });
            done.catch(() => {});
            pendingStreams.push(done);
            current = {
              field,
              filename: fileMatch[1],
              mime: headers['content-type'] || 'application/octet-stream',
              size: 0,
              tempPath,
              stream,
              isField: false,
            };
          } else {
            current = { field, value: '', isField: true };
          }
          state = 'body';
          continue;
        }

        if (state === 'body') {
          const idx = buf.indexOf(delimiter);
          if (idx === -1) {
            const keep = delimiter.length;
            if (buf.length > keep) {
              const data = buf.subarray(0, buf.length - keep);
              buf = buf.subarray(buf.length - keep);
              writeData(data);
            }
            return;
          }
          const data = buf.subarray(0, idx);
          buf = buf.subarray(idx + delimiter.length);
          writeData(data);
          finishPart();
          state = 'afterBoundary';
          continue;
        }

        if (state === 'end') {
          buf = Buffer.alloc(0);
          return;
        }

        return;
      }
    }
  });
}

module.exports = { parseMultipart, httpError };
