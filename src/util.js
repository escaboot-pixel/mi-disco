'use strict';

const { PLANS, planFor, planLimitBytes, GB } = require('./config');
const { previewKind } = require('./files');

function str(value, max = 500) {
  return typeof value === 'string' ? value.trim().slice(0, max) : '';
}

function emailValid(email) {
  return typeof email === 'string' && email.length <= 190 && /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email);
}

function publicUser(user) {
  if (!user) return null;
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    dni: user.dni,
    plan: user.plan,
    extra_space: Number(user.extra_space || 0),
    blocked: !!user.blocked,
    role: user.role,
    created_at: user.created_at,
  };
}

function fileDto(file) {
  if (!file) return null;
  return {
    id: file.id,
    name: file.name,
    size: Number(file.size),
    mime: file.mime,
    ext: file.ext,
    folder_id: file.folder_id,
    created_at: file.created_at,
    deleted_at: file.deleted_at,
    preview: previewKind(file.ext),
    share_token: file.share_token || null,
    share_downloads: file.share_downloads != null ? Number(file.share_downloads) : null,
  };
}

function paymentDto(payment) {
  if (!payment) return null;
  const plan = planFor(payment.plan);
  return {
    id: payment.id,
    plan: payment.plan,
    planName: plan.name,
    amount: Number(payment.amount),
    method: payment.method,
    status: payment.status,
    receipt_name: payment.receipt_name,
    has_receipt: !!payment.receipt_path,
    note: payment.note,
    admin_note: payment.admin_note,
    created_at: payment.created_at,
    reviewed_at: payment.reviewed_at,
    user_name: payment.user_name,
    user_email: payment.user_email,
    user_plan: payment.user_plan,
  };
}

function planPublic(id) {
  const plan = planFor(id);
  return { ...plan, limit: plan.gb * GB };
}

function usagePercent(used, limit) {
  if (!limit) return 0;
  return Math.min(100, Math.round((used / limit) * 1000) / 10);
}

function mePayload(user) {
  const limit = planLimitBytes(user);
  const used = require('./db').usedBytes(user.id);
  const files = require('./db').countFiles(user.id);
  const pending = require('./db').pendingPaymentForUser(user.id);
  return {
    user: publicUser(user),
    plan: planPublic(user.plan),
    limit,
    usage: { used, limit, percent: usagePercent(used, limit), files },
    pendingPayment: pending ? paymentDto(pending) : null,
  };
}

module.exports = {
  PLANS,
  str,
  emailValid,
  publicUser,
  fileDto,
  paymentDto,
  planPublic,
  usagePercent,
  mePayload,
};
