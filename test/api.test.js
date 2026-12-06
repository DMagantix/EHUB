'use strict';
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { createApp } = require('../src/app');
const { parseKeys } = require('../src/server');

const KEYS = parseKeys('key_a:venue_a,key_b:venue_b');
let server;
let base;

before(async () => {
  server = http.createServer(createApp({ keys: KEYS }));
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});

after(() => new Promise((resolve) => server.close(resolve)));

function call(method, path, { key = 'key_a', body, idem, headers = {} } = {}) {
  const h = { ...headers };
  if (key) h.authorization = `Bearer ${key}`;
  if (idem) h['idempotency-key'] = idem;
  if (body !== undefined) h['content-type'] = 'application/json';
  return fetch(base + path, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body) });
}

let n = 0;
const uniq = (p) => `${p}-${Date.now()}-${++n}`;

async function newSession(extra = {}) {
  const res = await call('POST', '/v1/sessions', { idem: uniq('create'), body: { external_ref: 'table-12', ...extra } });
  assert.equal(res.status, 201);
  return res.json();
}

async function event(id, type, { key = 'key_a', ...extra } = {}) {
  return call('POST', `/v1/sessions/${id}/events`, { key, idem: uniq('evt'), body: { type, ...extra } });
}

test('health check is open', async () => {
  const res = await fetch(`${base}/healthz`);
  assert.equal(res.status, 200);
});

test('requests without a valid key are refused', async () => {
  assert.equal((await call('POST', '/v1/sessions', { key: null, idem: 'x', body: {} })).status, 401);
  assert.equal((await call('POST', '/v1/sessions', { key: 'wrong', idem: 'x', body: {} })).status, 401);
});

test('creating a session needs an Idempotency-Key', async () => {
  const res = await call('POST', '/v1/sessions', { body: { external_ref: 'a' } });
  assert.equal(res.status, 400);
  assert.equal((await res.json()).error, 'idempotency_key_required');
});

test('creating a session returns a waiting session', async () => {
  const s = await newSession({ eta_minutes: 20 });
  assert.match(s.id, /^ses_[a-f0-9]{32}$/);
  assert.equal(s.status, 'waiting');
  assert.equal(s.eta_minutes, 20);
  assert.equal(s.venue_id, 'venue_a');
});

test('a repeated create with the same key replays the first response', async () => {
  const idem = uniq('replay');
  const first = await call('POST', '/v1/sessions', { idem, body: { external_ref: 'same' } });
  const firstBody = await first.json();
  const second = await call('POST', '/v1/sessions', { idem, body: { external_ref: 'same' } });
  assert.equal(second.status, 201);
  assert.equal(second.headers.get('idempotent-replayed'), 'true');
  assert.equal((await second.json()).id, firstBody.id);
});

test('reusing a key with a different body is refused', async () => {
  const idem = uniq('conflict');
  await call('POST', '/v1/sessions', { idem, body: { external_ref: 'one' } });
  const res = await call('POST', '/v1/sessions', { idem, body: { external_ref: 'two' } });
  assert.equal(res.status, 422);
});

test('invalid input is rejected', async () => {
  assert.equal((await call('POST', '/v1/sessions', { idem: uniq('v'), body: { external_ref: '' } })).status, 400);
  assert.equal((await call('POST', '/v1/sessions', { idem: uniq('v'), body: { external_ref: 'x', eta_minutes: -1 } })).status, 400);
  assert.equal((await call('POST', '/v1/sessions', { idem: uniq('v'), body: { external_ref: 'x', eta_minutes: 1.5 } })).status, 400);
  assert.equal((await call('POST', '/v1/sessions', { idem: uniq('v'), body: { external_ref: 'x', eta_minutes: '20' } })).status, 400);
});

test('a venue cannot read another venue session', async () => {
  const s = await newSession();
  assert.equal((await call('GET', `/v1/sessions/${s.id}`)).status, 200);
  assert.equal((await call('GET', `/v1/sessions/${s.id}`, { key: 'key_b' })).status, 404);
  assert.equal((await event(s.id, 'wait.ready', { key: 'key_b' })).status, 404);
});

test('a session walks waiting, ready, closed', async () => {
  const s = await newSession();
  let res = await event(s.id, 'wait.ready');
  assert.equal(res.status, 201);
  assert.equal((await res.json()).session.status, 'ready');
  res = await event(s.id, 'wait.closed');
  assert.equal((await res.json()).session.status, 'closed');
});

test('an event that moves the session backwards is refused', async () => {
  const s = await newSession();
  await event(s.id, 'wait.ready');
  const res = await event(s.id, 'wait.started');
  assert.equal(res.status, 409);
});

test('repeating the current status is allowed', async () => {
  const s = await newSession();
  assert.equal((await event(s.id, 'wait.started')).status, 201);
});

test('nothing changes after a session is closed', async () => {
  const s = await newSession();
  await event(s.id, 'wait.closed');
  assert.equal((await event(s.id, 'wait.ready')).status, 409);
  assert.equal((await event(s.id, 'wait.eta_updated', { eta_minutes: 5 })).status, 409);
  assert.equal((await call('PATCH', `/v1/sessions/${s.id}`, { body: { eta_minutes: 5 } })).status, 409);
});

test('an ETA update changes the estimate and keeps the status', async () => {
  const s = await newSession({ eta_minutes: 10 });
  const res = await event(s.id, 'wait.eta_updated', { eta_minutes: 25 });
  const body = await res.json();
  assert.equal(body.session.eta_minutes, 25);
  assert.equal(body.session.status, 'waiting');
});

test('an unknown event type is refused', async () => {
  const s = await newSession();
  assert.equal((await event(s.id, 'wait.teleported')).status, 400);
});

test('PATCH updates the ETA while the session is open', async () => {
  const s = await newSession({ eta_minutes: 10 });
  const res = await call('PATCH', `/v1/sessions/${s.id}`, { body: { eta_minutes: 15 } });
  assert.equal(res.status, 200);
  assert.equal((await res.json()).eta_minutes, 15);
  assert.equal((await call('PATCH', `/v1/sessions/${s.id}`, { body: {} })).status, 400);
});

test('unknown routes and methods get the right error', async () => {
  assert.equal((await call('GET', '/v1/nothing')).status, 404);
  assert.equal((await call('DELETE', '/v1/sessions')).status, 405);
});

test('malformed JSON is a 400, not a crash', async () => {
  const res = await fetch(`${base}/v1/sessions`, {
    method: 'POST',
    headers: { authorization: 'Bearer key_a', 'idempotency-key': uniq('bad'), 'content-type': 'application/json' },
    body: '{not json',
  });
  assert.equal(res.status, 400);
});
