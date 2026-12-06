'use strict';

// Host events and the status each one moves a session to.
// wait.eta_updated keeps the status and changes the estimate instead, so it maps to null.
const EVENT_TYPES = {
  'wait.started': 'waiting',
  'wait.eta_updated': null,
  'wait.ready': 'ready',
  'wait.closed': 'closed',
};

// Allowed moves between statuses. A status may always "move" to itself, so a repeated event is harmless.
const ALLOWED = {
  waiting: ['ready', 'closed'],
  ready: ['closed'],
  closed: [],
};

function canTransition(from, to) {
  return from === to || (ALLOWED[from] || []).includes(to);
}

module.exports = { EVENT_TYPES, canTransition };
