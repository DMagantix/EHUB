'use strict';
const http = require('node:http');
const { createApp } = require('./app');
const { loadCatalogue } = require('./catalogue');

// EHUB_API_KEYS: comma-separated "apiKey:venueId" pairs, one key per venue.
// Example: EHUB_API_KEYS="k_live_abc:venue_1,k_live_def:venue_2"
function parseKeys(raw) {
  const keys = new Map();
  for (const pair of String(raw || '').split(',')) {
    const [key, venueId] = pair.split(':').map((s) => s && s.trim());
    if (key && venueId) keys.set(key, venueId);
  }
  return keys;
}

if (require.main === module) {
  const keys = parseKeys(process.env.EHUB_API_KEYS);
  if (keys.size === 0) console.warn('EHUB_API_KEYS is empty: every request will be refused.');
  const port = Number(process.env.PORT || 3400);
  const games = loadCatalogue();
  http.createServer(createApp({ keys, games })).listen(port, () => {
    console.log(`EHUB listening on :${port} with ${games.size} enabled games`);
  });
}

module.exports = { parseKeys };
