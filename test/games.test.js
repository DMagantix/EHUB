'use strict';
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');
const { createApp } = require('../src/app');
const { parseKeys } = require('../src/server');
const { loadCatalogue, DEFAULT_PATH } = require('../src/catalogue');

const KEYS = parseKeys('key_a:venue_a,key_b:venue_b');
const GAMES = new Map([
  ['alpha', { id: 'alpha', title: 'Alpha', license: 'MIT', expected_minutes: 8, points_win: 100, points_cap: 200 }],
  ['beta', { id: 'beta', title: 'Beta', license: 'MIT', expected_minutes: 8, points_win: 100, points_cap: 500 }],
]);
let server;
let base;

before(async () => {
  server = http.createServer(createApp({ keys: KEYS, games: GAMES }));
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});

after(() => new Promise((resolve) => server.close(resolve)));

let n = 0;
const uniq = (p) => `${p}-${Date.now()}-${++n}`;

function call(method, p, { key = 'key_a', body, idem } = {}) {
  const h = {};
  if (key) h.authorization = `Bearer ${key}`;
  if (idem) h['idempotency-key'] = idem;
  if (body !== undefined) h['content-type'] = 'application/json';
  return fetch(base + p, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body) });
}

async function newSession() {
  const res = await call('POST', '/v1/sessions', { idem: uniq('s'), body: { external_ref: 'table' } });
  return (await res.json()).id;
}

function result(id, body, idem = uniq('r')) {
  return call('POST', `/v1/sessions/${id}/game-results`, { idem, body });
}

test('the game list needs a key and shows the enabled games', async () => {
  assert.equal((await call('GET', '/v1/games', { key: null })).status, 401);
  const res = await call('GET', '/v1/games');
  assert.equal(res.status, 200);
  const { games } = await res.json();
  assert.deepEqual(games.map((g) => g.id).sort(), ['alpha', 'beta']);
});

test('a completed game awards its win points', async () => {
  const id = await newSession();
  const res = await result(id, { game_id: 'alpha', completed: true });
  assert.equal(res.status, 201);
  const body = await res.json();
  assert.equal(body.awarded, 100);
  assert.equal(body.reason, 'awarded');
  assert.equal(body.total, 100);
  assert.equal(body.per_game.alpha, 100);
});

test('a game that was not completed awards nothing', async () => {
  const id = await newSession();
  const body = await (await result(id, { game_id: 'alpha', completed: false })).json();
  assert.equal(body.awarded, 0);
  assert.equal(body.reason, 'not_completed');
  assert.equal(body.total, 0);
});

test('a game stops paying at its own cap', async () => {
  const id = await newSession();
  await result(id, { game_id: 'alpha', completed: true });
  await result(id, { game_id: 'alpha', completed: true });
  const third = await (await result(id, { game_id: 'alpha', completed: true })).json();
  assert.equal(third.awarded, 0);
  assert.equal(third.reason, 'cap_reached');
  assert.equal(third.per_game.alpha, 200);
});

test('a session stops paying at the session cap', async () => {
  const id = await newSession();
  // Five wins of 100 reach the 500 session cap; the sixth pays nothing.
  for (let i = 0; i < 5; i++) await result(id, { game_id: 'beta', completed: true });
  const sixth = await (await result(id, { game_id: 'beta', completed: true })).json();
  assert.equal(sixth.awarded, 0);
  assert.equal(sixth.reason, 'cap_reached');
  const summary = await (await call('GET', `/v1/sessions/${id}/points`)).json();
  assert.equal(summary.total, 500);
  assert.equal(summary.session_cap, 500);
});

test('a game not in the enabled list is refused', async () => {
  const id = await newSession();
  assert.equal((await result(id, { game_id: 'nope', completed: true })).status, 400);
});

test('completed must be true or false', async () => {
  const id = await newSession();
  assert.equal((await result(id, { game_id: 'alpha', completed: 'yes' })).status, 400);
});

test('no points after the session is closed', async () => {
  const id = await newSession();
  await call('POST', `/v1/sessions/${id}/events`, { idem: uniq('e'), body: { type: 'wait.closed' } });
  assert.equal((await result(id, { game_id: 'alpha', completed: true })).status, 409);
});

test('a repeated result with the same key is not paid twice', async () => {
  const id = await newSession();
  const idem = uniq('same');
  await result(id, { game_id: 'alpha', completed: true }, idem);
  const again = await result(id, { game_id: 'alpha', completed: true }, idem);
  assert.equal(again.headers.get('idempotent-replayed'), 'true');
  const summary = await (await call('GET', `/v1/sessions/${id}/points`)).json();
  assert.equal(summary.total, 100);
});

test("a venue cannot read another venue's points", async () => {
  const id = await newSession();
  assert.equal((await call('GET', `/v1/sessions/${id}/points`, { key: 'key_b' })).status, 404);
});

test('the catalogue loader keeps enabled games and rejects bad entries', () => {
  const real = loadCatalogue(DEFAULT_PATH);
  assert.deepEqual([...real.keys()].sort(), ['freecell', 'ludo', 'solitaire']);

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ehub-cat-'));
  const bad = path.join(dir, 'bad.json');
  fs.writeFileSync(bad, JSON.stringify({ games: [{ id: 'x', enabled: true, points_win: 'lots', points_cap: 10 }] }));
  assert.throws(() => loadCatalogue(bad), /bad points_win/);
  const off = path.join(dir, 'off.json');
  fs.writeFileSync(off, JSON.stringify({ games: [{ id: 'y', enabled: false, points_win: 1, points_cap: 1 }] }));
  assert.equal(loadCatalogue(off).size, 0);
});
