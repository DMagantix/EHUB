'use strict';
const fs = require('node:fs');
const path = require('node:path');

const DEFAULT_PATH = path.join(__dirname, '..', 'content', 'games', 'catalogue.json');

// Reads the game list and keeps only enabled entries that have the fields the points rules need.
// Returns a Map of game id -> game. Throws on a broken entry so a bad catalogue never starts the server.
function loadCatalogue(file = DEFAULT_PATH) {
  const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
  const games = new Map();
  for (const g of raw.games || []) {
    if (typeof g.id !== 'string' || !g.id) throw new Error('catalogue: game without id');
    if (!Number.isInteger(g.points_win) || g.points_win < 0) throw new Error(`catalogue: ${g.id} has bad points_win`);
    if (!Number.isInteger(g.points_cap) || g.points_cap < 0) throw new Error(`catalogue: ${g.id} has bad points_cap`);
    if (g.enabled !== true) continue;
    games.set(g.id, {
      id: g.id,
      title: String(g.title || g.id),
      license: g.license || null,
      expected_minutes: Number.isInteger(g.expected_minutes) ? g.expected_minutes : null,
      points_win: g.points_win,
      points_cap: g.points_cap,
    });
  }
  return games;
}

module.exports = { loadCatalogue, DEFAULT_PATH };
