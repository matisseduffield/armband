# Fantasy Sidekick

A companion for Fantasy Premier League: your squad, fixtures, prices, live points and your mini-league, with charts.

Fantasy Sidekick is unofficial. It is not affiliated with or endorsed by the Premier League or Fantasy Premier League. It reads FPL's data. Signing in happens on FPL's own page, and Sidekick never changes a team.

## Layout

- `web/` the whole app: one page, plain JavaScript, no build step. `fpl.js` holds the football sums and has no page or network in it; `app.js` fetches and keeps FPL's data and picks the screen; `screens.js`, `more.js`, `weeks.js`, `season.js`, `squads.js` and `choose.js` are the screens; `predict.js` plays a gameweek 50,000 times for the forecast and `report.js` works out the report on a finished one and `chips.js` the best week and squad for each chip (none of them has a page or network in it); `charts.js` and `kits.js` draw the charts and shirts.
- `worker/` the Cloudflare Worker: a small cache in front of the public FPL API, at sidekick.teloone.au.
- `app/` the Android app: a small Kotlin shell around `web/`, the deadline reminders and three home screen widgets. `web/native.js` is the page's side of the talk between them.
- `ios/` the iPhone app: the same in Swift, with the widgets in SwiftUI. The Xcode project is made from `ios/project.yml` by XcodeGen.
- `tests/` run with `node --test tests/*.test.js`.
- `dev.mjs` the app on this computer: `node dev.mjs`, then http://localhost:5190.
- `scripts/demo.mjs` makes a made-up league for screenshots from answers saved with `node dev.mjs --save`; `node dev.mjs --demo` then serves it with no network. Saved answers (`fixtures-local/`) and the demo (`demo/`) are never committed, because the saved ones carry real managers' names.
