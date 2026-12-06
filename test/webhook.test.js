'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { signWebhook, verifyWebhook } = require('../src/webhook');

const SECRET = 'whsec_test';
const BODY = '{"type":"wait.ready"}';

test('a signed webhook verifies', () => {
  const now = 1_800_000_000;
  const header = signWebhook(SECRET, BODY, now);
  assert.equal(verifyWebhook(SECRET, BODY, header, { now }), true);
});

test('a changed body fails verification', () => {
  const now = 1_800_000_000;
  const header = signWebhook(SECRET, BODY, now);
  assert.equal(verifyWebhook(SECRET, '{"type":"wait.closed"}', header, { now }), false);
});

test('the wrong secret fails verification', () => {
  const now = 1_800_000_000;
  const header = signWebhook('whsec_other', BODY, now);
  assert.equal(verifyWebhook(SECRET, BODY, header, { now }), false);
});

test('an old timestamp is refused to block replays', () => {
  const t = 1_800_000_000;
  const header = signWebhook(SECRET, BODY, t);
  assert.equal(verifyWebhook(SECRET, BODY, header, { now: t + 301 }), false);
  assert.equal(verifyWebhook(SECRET, BODY, header, { now: t + 300 }), true);
});

test('a missing or garbled header fails cleanly', () => {
  assert.equal(verifyWebhook(SECRET, BODY, undefined), false);
  assert.equal(verifyWebhook(SECRET, BODY, 'nonsense'), false);
});
