'use strict';

// In-memory store. Data is lost when the process restarts.
// The database comes later; keep callers on these Maps so the swap stays small.
function createStore() {
  return {
    sessions: new Map(), // session id -> session
    events: new Map(), // session id -> [event, ...]
    points: new Map(), // session id -> [award, ...] where award = { id, game_id, points, created_at }
    idem: new Map(), // "<venue>:<idempotency key>" -> { hash, status, body }
  };
}

module.exports = { createStore };
