'use strict';

const path = require('node:path');

const ROOT = path.join(__dirname, '..');
try {
  process.loadEnvFile(path.join(ROOT, '.env'));
} catch {
  /* .env opcional */
}

const PUBLIC_DIR = path.join(ROOT, 'public');
// STORAGE_DIR y DATA_DIR se pueden apuntar a un disco persistente en producción.
const STORAGE_DIR = process.env.STORAGE_DIR ? path.resolve(process.env.STORAGE_DIR) : path.join(ROOT, 'storage');
const FILES_DIR = path.join(STORAGE_DIR, 'files');
const RECEIPTS_DIR = path.join(STORAGE_DIR, 'receipts');
const TMP_DIR = path.join(STORAGE_DIR, 'tmp');
const DATA_DIR = process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : path.join(ROOT, 'data');

const GB = 1024 ** 3;

const PLANS = {
  demo: {
    id: 'demo',
    name: 'DEMO GRATIS',
    gb: 20,
    price: 0,
    priceText: 'Gratis',
    period: 'para siempre',
    tagline: 'Para probar MI DISCO',
  },
  premium100: {
    id: 'premium100',
    name: 'PREMIUM 100 GB',
    gb: 100,
    price: 20,
    priceText: 'S/ 20',
    period: 'por año',
    tagline: 'Ideal para tus documentos y fotos',
  },
  premium200: {
    id: 'premium200',
    name: 'PREMIUM 200 GB',
    gb: 200,
    price: 40,
    priceText: 'S/ 40',
    period: 'por año',
    tagline: 'El más popular',
  },
  premium500: {
    id: 'premium500',
    name: 'PREMIUM 500 GB',
    gb: 500,
    price: 50,
    priceText: 'S/ 50',
    period: 'por año',
    tagline: 'Máximo espacio para todo',
  },
};

const PORT = Number(process.env.PORT || 3000);
const APP_URL = process.env.APP_URL || `http://localhost:${PORT}`;
const ADMIN_USERNAME = process.env.SUPER_ADMIN_USERNAME || '45912331';
const ADMIN_PASSWORD = process.env.SUPER_ADMIN_PASSWORD || '';
const PAYMENT_NUMBER = process.env.PAYMENT_NUMBER || '951729840';
const WHATSAPP_NUMBER = process.env.WHATSAPP_NUMBER || '951729840';
const SESSION_DAYS = Math.max(1, Number(process.env.SESSION_DAYS || 30));
const SHOW_RESET_LINK = String(process.env.SHOW_RESET_LINK ?? 'false') === 'true';
const MAX_UPLOAD_FILES = 20;

// Envío de correos (opcional). Compatible con Resend y APIs similares.
const EMAIL_API_URL = process.env.EMAIL_API_URL || 'https://api.resend.com/emails';
const EMAIL_API_KEY = process.env.EMAIL_API_KEY || '';
const EMAIL_FROM = process.env.EMAIL_FROM || '';

function planFor(id) {
  return PLANS[id] || PLANS.demo;
}

function planLimitBytes(user) {
  const plan = planFor(user.plan);
  return plan.gb * GB + Number(user.extra_space || 0);
}

module.exports = {
  ROOT,
  PUBLIC_DIR,
  STORAGE_DIR,
  FILES_DIR,
  RECEIPTS_DIR,
  TMP_DIR,
  DATA_DIR,
  GB,
  PLANS,
  PORT,
  APP_URL,
  ADMIN_USERNAME,
  ADMIN_PASSWORD,
  PAYMENT_NUMBER,
  WHATSAPP_NUMBER,
  SESSION_DAYS,
  SHOW_RESET_LINK,
  MAX_UPLOAD_FILES,
  EMAIL_API_URL,
  EMAIL_API_KEY,
  EMAIL_FROM,
  planFor,
  planLimitBytes,
};
