'use strict';
const crypto = require('node:crypto');

// Webhook signing. The header is "t=<unix seconds>,v1=<hex HMAC-SHA256 of "<t>.<body>">".
// Receivers recompute the HMAC with the shared secret and reject old timestamps to block replays.
// Delivery is not wired up yet; this module is the contract for it.

function signWebhook(secret, body, timestamp = Math.floor(Date.now() / 1000)) {
  const v1 = crypto.createHmac('sha256', secret).update(`${timestamp}.${body}`).digest('hex');
  return `t=${timestamp},v1=${v1}`;
}

function verifyWebhook(secret, body, header, { toleranceSec = 300, now = Math.floor(Date.now() / 1000) } = {}) {
  const parts = Object.fromEntries(String(header || '').split(',').map((kv) => kv.split('=')));
  const t = Number(parts.t);
  if (!Number.isInteger(t) || typeof parts.v1 !== 'string') return false;
  if (Math.abs(now - t) > toleranceSec) return false;
  const expected = crypto.createHmac('sha256', secret).update(`${t}.${body}`).digest('hex');
  const a = Buffer.from(expected);
  const b = Buffer.from(parts.v1);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

module.exports = { signWebhook, verifyWebhook };
