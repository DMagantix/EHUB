'use strict';

// An error that carries the HTTP status and a short code for the response body.
function fail(status, code) {
  return Object.assign(new Error(code), { status, code });
}

module.exports = { fail };
