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
