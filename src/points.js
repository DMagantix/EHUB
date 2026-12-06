'use strict';
const crypto = require('node:crypto');
const { fail } = require('./errors');

// Session-wide ceiling. A guest cannot earn more than this in one wait, whatever games they play.
// Placeholder value: confirm before the pilot.
const SESSION_POINTS_CAP = 500;

function sum(list) {
  return list.reduce((total, award) => total + award.points, 0);
}

// Awards points for a finished game. The client's score is not used: only completion counts,
// so a score sent from the browser cannot raise the total.
// A game pays points_win per completion until its own cap is reached, and the session total is also capped.
function recordGameResult(store, session, games, body) {
  const game = games.get(body.game_id);
  if (!game) throw fail(400, 'unknown_game');
  if (typeof body.completed !== 'boolean') throw fail(400, 'invalid_completed');
  if (session.status === 'closed') throw fail(409, 'session_closed');

  const ledger = store.points.get(session.id) || [];
  if (!body.completed) {
    return { status: 200, body: { awarded: 0, reason: 'not_completed', ...pointsSummary(store, session) } };
  }

  const gameTotal = sum(ledger.filter((a) => a.game_id === game.id));
  const sessionTotal = sum(ledger);
  const room = Math.min(game.points_cap - gameTotal, SESSION_POINTS_CAP - sessionTotal);
  const awarded = Math.max(0, Math.min(game.points_win, room));
  if (awarded > 0) {
    ledger.push({
      id: `pts_${crypto.randomUUID().replace(/-/g, '')}`,
      game_id: game.id,
      points: awarded,
      created_at: new Date().toISOString(),
    });
  }
  store.points.set(session.id, ledger);
  return {
    status: 201,
    body: { awarded, reason: awarded > 0 ? 'awarded' : 'cap_reached', ...pointsSummary(store, session) },
  };
}

function pointsSummary(store, session) {
  const ledger = store.points.get(session.id) || [];
  const perGame = {};
  for (const award of ledger) perGame[award.game_id] = (perGame[award.game_id] || 0) + award.points;
  return {
    session_id: session.id,
    total: sum(ledger),
    per_game: perGame,
    session_cap: SESSION_POINTS_CAP,
  };
}

module.exports = { recordGameResult, pointsSummary, SESSION_POINTS_CAP };
