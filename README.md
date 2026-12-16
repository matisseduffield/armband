# Armband

A companion for Fantasy Premier League: your squad, fixtures, prices, live points and your mini-league, with charts.

Armband is unofficial. It is not affiliated with or endorsed by the Premier League or Fantasy Premier League. It reads the public FPL data and never asks for a password or changes a team.

## Layout

- `web/` the whole app: one page, plain JavaScript, no build step. `fpl.js` holds the football sums and has no page or network in it; `app.js` fetches and keeps FPL's data and picks the screen; `screens.js` and `more.js` are the screens; `charts.js` and `kits.js` draw the charts and shirts.
- `worker/` the Cloudflare Worker: a small cache in front of the public FPL API.
- `tests/` run with `node --test tests/*.test.js`.
- `dev.mjs` the app on this computer: `node dev.mjs`, then http://localhost:5190.
- `scripts/demo.mjs` makes a made-up league for screenshots from answers saved with `node dev.mjs --save`; `node dev.mjs --demo` then serves it with no network. Saved answers (`fixtures-local/`) and the demo (`demo/`) are never committed, because the saved ones carry real managers' names.
