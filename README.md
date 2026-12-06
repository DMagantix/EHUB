# EHUB: Engage and Entertainment Hub

EHUB keeps people entertained while they wait: at restaurants, clinics and appointments. Businesses that run a waiting app connect to it through an API. Guests get a session page on their phone with games, learning, rewards and, later, news and music.

## What it covers

- **Games:** free, open-source games such as FreeCell, Solitaire and Ludo. Content comes from `content/games/catalogue.json`.
- **Waits:** receives wait events (started, ETA updated, ready, closed) from the host app and tracks a guest's session.
- **Rewards:** points earned in games, capped per game and per session. Points are calculated on the server.
- **News and music:** planned. Both use licensed providers only. No content is added until its license covers public use in India.

## Repository layout

- `content/games/catalogue.json`: the game list. Each entry gives the license, the license file, the points cap and whether the game is enabled.
- `README.md`: this file.

The game files themselves currently live in the EatStreetz repository under `public/games`. They will move here when the engine serves them.

## Status

Early stage. The catalogue is in place. The API and the session page are not built yet.

## Licenses

Each game lists its license in the catalogue. The license texts for now sit in the `LICENSES/` folder of the EatStreetz repository, and they will move here with the games.

## API (scaffold)

The wait-session API lives in `src/`. It uses only Node's built-in modules, so there is nothing to install. Node 18 or newer is required.

Run it:

```bash
EHUB_API_KEYS="k_test_a:venue_a,k_test_b:venue_b" PORT=3400 npm start
npm test
```

Each venue has one API key. Send it as `Authorization: Bearer <key>`.

| Method and path | What it does |
| --- | --- |
| `POST /v1/sessions` | Starts a wait session. Body: `external_ref`, optional `eta_minutes`. Needs `Idempotency-Key`. |
| `GET /v1/sessions/{id}` | Reads a session. Only the owning venue can read it. |
| `PATCH /v1/sessions/{id}` | Changes `eta_minutes` while the session is open. |
| `POST /v1/sessions/{id}/events` | Records a host event: `wait.started`, `wait.eta_updated`, `wait.ready`, `wait.closed`. Needs `Idempotency-Key`. |
| `GET /healthz` | Health check. No key needed. |

Repeating a POST with the same `Idempotency-Key` and body returns the first response. Reusing a key with a different body returns 422.

Webhook signing is in `src/webhook.js`. It is the contract for delivery, which is not wired up yet.

Limits of this scaffold: data lives in memory and is lost on restart, and games, points and rewards are not connected yet.
