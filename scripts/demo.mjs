// Makes demo/, the made-up league that `node dev.mjs --demo` serves with no
// network: real FPL answers saved by `node dev.mjs --save` (in fixtures-local/),
// with every manager, team and league renamed. Used for screenshots and for
// working on screens without asking FPL.
//
//   node scripts/demo.mjs <entry id> <league id>          the saved gameweek as it ended
//   node scripts/demo.mjs <entry id> <league id> --live   the same gameweek part-way through:
//                                                         two matches on, two still to kick off
//   node scripts/demo.mjs <entry id> <league id> --kickoff the same gameweek before a ball is kicked
//   node scripts/demo.mjs <entry id> <league id> --locked the next gameweek just after its deadline:
//                                                         everyone keeps last week's squad, nothing kicked off
//
// <entry id> is the saved manager who becomes "you" (Alex). More ids after the
// league id name the rivals to track, in order; with none, every other saved
// manager is tracked, in the order of their ids.
//
// Neither folder is committed: fixtures-local/ holds real people's names, and
// demo/ is rebuilt from it in a second.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const from = path.join(root, 'fixtures-local'), to = path.join(root, 'demo');
const kickoff = process.argv.includes('--kickoff'), live = process.argv.includes('--live') || kickoff, locked = process.argv.includes('--locked');

const ids = process.argv.slice(2).filter(a => /^\d+$/.test(a)).map(Number), ME = ids[0], LEAGUE = ids[1];
if (!ME || !LEAGUE) { console.error('Use: node scripts/demo.mjs <entry id> <league id> [rival ids] [--live | --kickoff | --locked]'); process.exit(1); }
// The managers the demo follows: [first name, surname, team]. The first is "you".
const ROLES = [['Alex', 'Reid', 'Reid It And Weep'], ['Tom', 'Harker', 'Harker’s Heroes'], ['Priya', 'Shah', 'Shah Thing'], ['Jack', 'Dunn', 'Dunn Deal'], ['Sam', 'Okoro', 'Okoro Blimey'], ['Elle', 'Marsh', 'Marsh Madness'], ['Ben', 'Castle', 'Castle Rovers'], ['Mia', 'Vance', 'Vance Versa']];
const CAST = {};
const FIRST = ['Ben', 'Mia', 'Leo', 'Zoe', 'Finn', 'Ruby', 'Omar', 'Isla', 'Noah', 'Tess', 'Kai', 'Nina', 'Hugo', 'Lena', 'Ravi', 'Cleo', 'Jude', 'Anya', 'Milo', 'Faye'];
const LAST = ['Castle', 'Vance', 'Morrow', 'Lindqvist', 'Abara', 'Pike', 'Soto', 'Brandt', 'Ito', 'Keane', 'Faulkner', 'Diaz', 'Hale', 'Novak', 'Quinn', 'Osei', 'Rowe', 'Tan'];
const made = {};
function person(id) {
  if (CAST[id]) return CAST[id];
  // Start past the names the followed managers already have, so nobody appears twice.
  if (!made[id]) { const n = Object.keys(made).length + 2; made[id] = [FIRST[n % FIRST.length], LAST[(n * 7) % LAST.length], `${LAST[(n * 7) % LAST.length]} ${['Rovers', 'United', 'Athletic', 'Wanderers', 'Town', 'City'][n % 6]}`]; }
  return made[id];
}

fs.rmSync(to, { recursive: true, force: true });
fs.mkdirSync(to);
const names = fs.readdirSync(from).filter(f => f.endsWith('.json'));
const saved = names.map(f => f.match(/^entry_(\d+)\.json$/)).filter(Boolean).map(m => Number(m[1])).sort((a, b) => (b === ME) - (a === ME) || a - b);
const cast = ids.length > 2 ? [ME, ...ids.slice(2).filter(id => saved.includes(id))] : saved;
cast.forEach((id, i) => { if (ROLES[i]) CAST[id] = ROLES[i]; });
const read = f => JSON.parse(fs.readFileSync(path.join(from, f), 'utf8'));

// Which matches the --live version leaves unfinished: the last four of the gameweek.
let gw = null, on = new Set(), todo = new Set(), teamsOn = new Set(), teamsTodo = new Set();
if (live) {
  const b = read('bootstrap_static.json');
  gw = b.events.find(e => e.is_current).id;
  const games = read('fixtures.json').filter(f => f.event === gw).sort((a, c) => Date.parse(a.kickoff_time) - Date.parse(c.kickoff_time));
  for (const f of kickoff ? [] : games.slice(-4, -2)) { on.add(f.id); teamsOn.add(f.team_h); teamsOn.add(f.team_a); }
  for (const f of kickoff ? games : games.slice(-2)) { todo.add(f.id); teamsTodo.add(f.team_h); teamsTodo.add(f.team_a); }
}

// --locked: the gameweek the saved answers ended on, so the one after it can be made current.
const was = locked ? read('bootstrap_static.json').events.find(e => e.is_current).id : null;

for (const name of names) {
  let data = read(name), m;
  if ((m = name.match(/^entry_(\d+)\.json$/))) {
    const [first, last, team] = person(Number(m[1]));
    Object.assign(data, { player_first_name: first, player_last_name: last, name: team, player_region_name: '', player_region_iso_code_short: '', player_region_iso_code_long: '', favourite_team: null });
    data.leagues.classic = data.leagues.classic.filter(l => l.id === LEAGUE || l.name === 'Overall').map(l => l.id === LEAGUE ? { ...l, name: 'Sunday League' } : l);
    data.leagues.h2h = []; data.leagues.cup_matches = [];
  } else if (/^leagues_classic_\d+_standings/.test(name)) {
    data.league.name = 'Sunday League';
    for (const r of data.standings.results) { const [first, last, team] = person(r.entry); r.player_name = `${first} ${last}`; r.entry_name = team; }
  } else if (live && name === 'bootstrap_static.json') {
    const e = data.events.find(x => x.id === gw); e.finished = false; e.data_checked = false;
  } else if (live && name === 'fixtures.json') {
    for (const f of data) {
      if (on.has(f.id)) Object.assign(f, { finished: false, finished_provisional: false, minutes: 67 });
      if (todo.has(f.id)) Object.assign(f, { started: false, finished: false, finished_provisional: false, minutes: 0, team_h_score: null, team_a_score: null, stats: [] });
    }
  } else if (live && name === `event_${gw}_live.json`) {
    const teamOf = {}; for (const e of read('bootstrap_static.json').elements) teamOf[e.id] = e.team;
    for (const e of data.elements) {
      if (teamsTodo.has(teamOf[e.id])) { for (const k in e.stats) if (typeof e.stats[k] === 'number') e.stats[k] = 0; e.explain = []; }
      else if (teamsOn.has(teamOf[e.id])) { // bonus is not handed out until the match is over
        e.stats.total_points -= e.stats.bonus; e.stats.bonus = 0;
        for (const x of e.explain) x.stats = x.stats.filter(st => st.identifier !== 'bonus');
      }
    }
  } else if (live && /_picks\.json$/.test(name)) data.automatic_subs = [];
  else if (locked && name === 'bootstrap_static.json') {
    for (const e of data.events) Object.assign(e, { is_previous: e.id === was, is_current: e.id === was + 1, is_next: e.id === was + 2 });
  } else if (locked && name === `event_${was}_live.json`) {
    // The new gameweek's sheet: everybody on nothing.
    const blank = JSON.parse(JSON.stringify(data));
    for (const e of blank.elements) { for (const k in e.stats) e.stats[k] = typeof e.stats[k] === 'number' ? 0 : '0.0'; e.explain = []; }
    fs.writeFileSync(path.join(to, `event_${was + 1}_live.json`), JSON.stringify(blank));
  } else if (locked && (m = name.match(/^entry_(\d+)_event_(\d+)_picks\.json$/)) && Number(m[2]) === was) {
    // The same fifteen again; one of them has paid for an extra transfer.
    const h = data.entry_history, hit = cast.indexOf(Number(m[1])) === 2 ? 4 : 0;
    const again = { ...data, active_chip: null, automatic_subs: [], entry_history: { ...h, event: was + 1, points: 0, total_points: h.total_points, event_transfers: hit ? 2 : 0, event_transfers_cost: hit, points_on_bench: 0 } };
    fs.writeFileSync(path.join(to, `entry_${m[1]}_event_${was + 1}_picks.json`), JSON.stringify(again));
  }
  if (locked && /^entry_\d+\.json$/.test(name)) Object.assign(data, { current_event: was + 1, summary_event_points: 0 });
  fs.writeFileSync(path.join(to, name), JSON.stringify(data));
}
// What to paste into the browser so the app opens on the demo league.
const state = { entry: ME, me: { player: CAST[ME].slice(0, 2).join(' '), team: CAST[ME][2] }, league: { id: LEAGUE, name: 'Sunday League' }, tracked: cast.filter(id => id !== ME && CAST[id]).slice(0, 7), people: {}, nick: {}, tz: '', theme: 'system' };
for (const id of state.tracked) state.people[id] = { player: CAST[id].slice(0, 2).join(' '), team: CAST[id][2] };
fs.writeFileSync(path.join(to, 'state.json'), JSON.stringify(state));
console.log(`demo/ made from ${names.length} saved answers${live ? ', part-way through Gameweek ' + gw : locked ? ', just after the Gameweek ' + (was + 1) + ' deadline' : ''}.\nTo open the app on it, run this in the browser console and reload:\n  localStorage.setItem('sidekick.v1', ${JSON.stringify(JSON.stringify(state))})`);
