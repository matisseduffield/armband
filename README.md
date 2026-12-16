# Armband

A companion for Fantasy Premier League: your squad, fixtures, prices, live points and your mini-league, with charts.

Armband is unofficial. It is not affiliated with or endorsed by the Premier League or Fantasy Premier League. It reads the public FPL data and never asks for a password or changes a team.

## Layout

- `web/` the whole app: one page, plain JavaScript, no build step. `web/fpl.js` holds the football sums and has no page or network in it.
- `worker/` the Cloudflare Worker: a small cache in front of the public FPL API.
- `tests/` run with `node --test tests/*.test.js`.
- `dev.mjs` the app on this computer: `node dev.mjs`, then http://localhost:5190.
