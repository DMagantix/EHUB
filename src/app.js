'use strict';
const crypto = require('node:crypto');
const { createStore } = require('./store');
const { EVENT_TYPES, canTransition } = require('./transitions');
const { fail } = require('./errors');
const { recordGameResult, pointsSummary } = require('./points');

const MAX_BODY_BYTES = 64 * 1024;
const ETA_MAX_MINUTES = 600;

function json(res, status, body, headers = {}) {
  const data = JSON.stringify(body);
  res.writeHead(status, { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data), ...headers });
  res.end(data);
}

function readJson(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        reject(fail(413, 'payload_too_large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (chunks.length === 0) return resolve({});
      try {
        const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) return reject(fail(400, 'invalid_json_object'));
        resolve(parsed);
      } catch {
        reject(fail(400, 'invalid_json'));
      }
    });
    req.on('error', reject);
  });
}

// keys: Map of API key -> venue id. Compared in constant time.
function venueFromAuth(keys, header) {
  const match = /^Bearer (.+)$/.exec(header || '');
  if (!match) return null;
  const given = Buffer.from(match[1]);
  for (const [key, venueId] of keys) {
    const k = Buffer.from(key);
    if (k.length === given.length && crypto.timingSafeEqual(k, given)) return venueId;
  }
  return null;
}

function requireIdempotencyKey(req) {
  const key = req.headers['idempotency-key'];
  if (typeof key !== 'string' || key.length === 0 || key.length > 255) throw fail(400, 'idempotency_key_required');
  return key;
}

function parseEta(value) {
  if (!Number.isInteger(value) || value < 0 || value > ETA_MAX_MINUTES) throw fail(400, 'invalid_eta_minutes');
  return value;
}

// Runs `run` once per (venue, key). A repeat with the same request returns the first response.
// A repeat with a different body is refused, so a key cannot quietly point at something else.
function runIdempotent(store, venueId, key, method, path, body, res, run) {
  const hash = crypto.createHash('sha256').update(`${method} ${path} ${JSON.stringify(body)}`).digest('hex');
  const slot = `${venueId}:${key}`;
  const seen = store.idem.get(slot);
  if (seen) {
    if (seen.hash !== hash) throw fail(422, 'idempotency_key_reused');
    return json(res, seen.status, seen.body, { 'Idempotent-Replayed': 'true' });
  }
  const { status, body: out } = run();
  store.idem.set(slot, { hash, status, body: out });
  return json(res, status, out);
}

function createSession(store, venueId, body) {
  const ref = body.external_ref;
  if (typeof ref !== 'string' || ref.trim() === '' || ref.length > 128) throw fail(400, 'invalid_external_ref');
  const eta = body.eta_minutes === undefined ? null : parseEta(body.eta_minutes);
  const now = new Date().toISOString();
  const session = {
    id: `ses_${crypto.randomUUID().replace(/-/g, '')}`,
    venue_id: venueId,
    external_ref: ref.trim(),
    status: 'waiting',
    eta_minutes: eta,
    created_at: now,
    updated_at: now,
  };
  store.sessions.set(session.id, session);
  store.events.set(session.id, []);
  return { status: 201, body: session };
}

function recordEvent(store, session, body) {
  const type = body.type;
  if (typeof type !== 'string' || !Object.prototype.hasOwnProperty.call(EVENT_TYPES, type)) {
    throw fail(400, 'invalid_event_type');
  }
  if (type === 'wait.eta_updated') {
    if (session.status === 'closed') throw fail(409, 'session_closed');
    session.eta_minutes = parseEta(body.eta_minutes);
  } else {
    const next = EVENT_TYPES[type];
    if (!canTransition(session.status, next)) throw fail(409, 'invalid_transition');
    session.status = next;
  }
  const now = new Date().toISOString();
  session.updated_at = now;
  const event = {
    id: `evt_${crypto.randomUUID().replace(/-/g, '')}`,
    session_id: session.id,
    type,
    created_at: now,
  };
  store.events.get(session.id).push(event);
  return { status: 201, body: { event, session } };
}

// games: Map of enabled game id -> game (see src/catalogue.js).
function createApp({ keys = new Map(), store = createStore(), games = new Map() } = {}) {
  return async function handle(req, res) {
    try {
      const url = new URL(req.url, 'http://localhost');
      const path = url.pathname;

      if (req.method === 'GET' && path === '/healthz') return json(res, 200, { ok: true });
      if (!path.startsWith('/v1/')) throw fail(404, 'not_found');

      const venueId = venueFromAuth(keys, req.headers.authorization);
      if (!venueId) throw fail(401, 'unauthorized');

      const isWrite = req.method === 'POST' || req.method === 'PATCH';
      const body = isWrite ? await readJson(req) : {};

      if (path === '/v1/games') {
        if (req.method !== 'GET') throw fail(405, 'method_not_allowed');
        return json(res, 200, { games: [...games.values()] });
      }

      if (!path.startsWith('/v1/sessions')) throw fail(404, 'not_found');

      if (path === '/v1/sessions') {
        if (req.method !== 'POST') throw fail(405, 'method_not_allowed');
        const key = requireIdempotencyKey(req);
        return runIdempotent(store, venueId, key, req.method, path, body, res, () => createSession(store, venueId, body));
      }

      const match = /^\/v1\/sessions\/(ses_[a-f0-9]{32})(\/events|\/game-results|\/points)?$/.exec(path);
      if (!match) throw fail(404, 'not_found');

      const session = store.sessions.get(match[1]);
      if (!session || session.venue_id !== venueId) throw fail(404, 'not_found');

      if (!match[2]) {
        if (req.method === 'GET') return json(res, 200, session);
        if (req.method === 'PATCH') {
          if (session.status === 'closed') throw fail(409, 'session_closed');
          if (body.eta_minutes === undefined) throw fail(400, 'nothing_to_update');
          session.eta_minutes = parseEta(body.eta_minutes);
          session.updated_at = new Date().toISOString();
          return json(res, 200, session);
        }
        throw fail(405, 'method_not_allowed');
      }

      if (match[2] === '/points') {
        if (req.method !== 'GET') throw fail(405, 'method_not_allowed');
        return json(res, 200, pointsSummary(store, session));
      }

      if (req.method !== 'POST') throw fail(405, 'method_not_allowed');
      const key = requireIdempotencyKey(req);
      if (match[2] === '/game-results') {
        return runIdempotent(store, venueId, key, req.method, path, body, res, () => recordGameResult(store, session, games, body));
      }
      return runIdempotent(store, venueId, key, req.method, path, body, res, () => recordEvent(store, session, body));
    } catch (err) {
      if (err.status) return json(res, err.status, { error: err.code });
      console.error(err);
      return json(res, 500, { error: 'internal_error' });
    }
  };
}

module.exports = { createApp };
