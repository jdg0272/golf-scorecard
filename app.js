import * as core from './core.js';
import * as ground from './ground.js';
import { db, save, findRound, snapshot, absorb } from './store.js';
import { syncNow, queueSync, connect, disconnect } from './sync.js';
import * as caddie from './caddie.js';
import { cardSvg, FONT } from './card.js';
import { coursesNear, loadCourses, findPlace, whereAmI, loadWeather, enrich } from './api.js';

const app = document.getElementById('app');
const esc = v => String(v ?? '').replace(/[&<>"']/g, c =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const enc = encodeURIComponent;

// Things worth keeping between screens but not between visits.
const session = { results: null, options: null, status: '', error: '', busy: false, filter: '' };
let gps = null, watch = null;

const metric = () => db.settings.unit === 'm';
const dist = yds => yds == null ? null : Math.round(metric() ? yds / core.YARD : yds);
const unit = () => metric() ? 'm' : 'yd';
const niceDate = d => new Date(d + 'T12:00').toLocaleDateString('en-GB',
  { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
const today = () => {
  const d = new Date();
  return new Date(d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
};

const daysAhead = date => Math.round((new Date(date + 'T12:00') - new Date(today() + 'T12:00')) / 864e5);
const clock = () => new Date().toTimeString().slice(0, 5);

function toast(text) {
  const el = document.getElementById('toast');
  el.textContent = text;
  el.classList.add('on');
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => el.classList.remove('on'), 3500);
}

function store(key) {
  if (!save(key)) toast('This phone has no storage left for the app. Export a backup, then delete old rounds.');
}

function storeRound(r) {
  r.updated = Date.now();
  store('rounds');
  if (r.finished) queueSync();
}

function storeSettings(changes) {
  Object.assign(db.settings, changes, { updated: Date.now() });
  store('settings');
  queueSync();
}

const go = hash => { location.hash = hash; };

// ---------- Home ----------

function home() {
  const open = db.rounds.filter(r => !r.finished);
  const saved = Object.values(db.courses);
  app.innerHTML = `
  <header class="top">
    <nav><a href="#/history">Past rounds</a><a href="#/settings">Settings</a></nav>
    <h1>Where are you playing?</h1>
    <div style="margin-top:16px">
      <button class="main" data-act="near" ${session.busy ? 'disabled' : ''}>Find courses near me</button>
    </div>
    <form class="search" data-form="search">
      <input name="q" type="search" enterkeyhint="search" aria-label="Club, town or postcode" placeholder="Club, town or postcode" required>
      <button ${session.busy ? 'disabled' : ''}>Search</button>
    </form>
  </header>
  <div class="body">
    ${db.sync?.error ? `<p class="note">Your rounds are not being backed up. ${esc(db.sync.error)} <a href="#/backup">Fix backup</a></p>` : ''}
    ${session.status ? `<p class="quiet" role="status">${esc(session.status)}</p>` : ''}
    ${session.error ? `<p class="error" role="alert">${esc(session.error)}</p>` : ''}
    ${session.options ? `<section><h2>Which course?</h2><ul class="list">${session.options.map((c, i) => `
      <li><button data-act="option" data-i="${i}"><span><strong>${esc(c.name)}</strong>
      <span class="quiet">${c.mapped} holes, par ${sumPar(c.holes)}</span></span></button></li>`).join('')}</ul></section>` : ''}
    ${session.results && !session.options ? `<section><h2>Courses nearby</h2>${session.results.length ? `<ul class="list">${session.results.map((c, i) => `
      <li><button data-act="club" data-i="${i}" ${session.busy ? 'disabled' : ''}><span><strong>${esc(c.name)}</strong>
      <span class="quiet">${esc(c.place)}</span></span>
      <span class="quiet">${(c.metres / 1609.34).toFixed(1)} mi</span></button></li>`).join('')}</ul>`
      : '<p class="quiet">No golf courses are mapped within 30 miles. Search a different place, or set the course up yourself below.</p>'}</section>` : ''}
    ${open.length ? `<section><h2>Still playing</h2><ul class="list">${open.map(r => {
      const t = core.totals(r, r.players[0]);
      return `<li><a href="#/round/${r.id}/${Math.min(nextHole(r), r.holes.length)}"><span><strong>${esc(r.courseName)}</strong>
      <span class="quiet">${niceDate(r.date)}, ${t.played} of ${r.holes.length} holes</span></span>
      <span class="num">${t.played ? core.signed(t.toPar) : ''}</span></a></li>`;
    }).join('')}</ul></section>` : ''}
    ${saved.length ? `<section><h2>Your courses</h2><ul class="list">${saved.map(c => `
      <li><a href="#/course/${enc(c.id)}"><span><strong>${esc(c.name)}</strong>
      <span class="quiet">${c.holes.length} holes, par ${sumPar(c.holes)}</span></span></a></li>`).join('')}</ul></section>` : ''}
    <div class="links"><button class="plain" data-act="manual">Set up a course by hand</button></div>
    <p class="quiet">Course data © <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>. Weather by <a href="https://open-meteo.com/">Open-Meteo</a>.</p>
  </div>`;
}

const sumPar = holes => holes.reduce((a, h) => a + h.par, 0);
const nextHole = r => {
  const i = r.players[0].scores.findIndex(s => !s);
  return i < 0 ? r.holes.length : i + 1;
};

async function lookUp(getPlace) {
  Object.assign(session, { busy: true, error: '', results: null, options: null, status: 'Finding your location…' });
  if (route()[0] === '') home();
  try {
    const at = await getPlace();
    if (!at) throw new Error('No place matches that. Check the spelling, or try the nearest town.');
    session.status = 'Looking for courses…';
    if (route()[0] === '') home();
    session.results = await coursesNear(at.lat, at.lon);
  } catch (e) { session.error = e.message; }
  Object.assign(session, { busy: false, status: '' });
  if (route()[0] === '') home();
}

async function openClub(club) {
  const id = `${club.type}/${club.osmId}`;
  if (db.courses[id]) return go(`#/course/${enc(id)}`);
  Object.assign(session, { busy: true, error: '', status: `Loading holes for ${club.name}…` });
  home();
  scrollTo(0, 0);
  try {
    const options = await loadCourses(club);
    if (options.length === 1) keepCourse(options[0]);
    else session.options = options;
  } catch (e) { session.error = e.message; }
  Object.assign(session, { busy: false, status: '' });
  if (route()[0] === '') home();
}

function keepCourse(course) {
  // Never overwrite a course the player has already corrected.
  if (!db.courses[course.id]) { db.courses[course.id] = course; store('courses'); }
  session.options = null;
  go(`#/course/${enc(course.id)}`);
}

// ---------- Course set-up ----------

function courseNotes(c) {
  const notes = [];
  if (!c.mapped && !c.checked) notes.push('No holes are mapped for this course yet. Enter them once from the card and they are saved for next time.');
  else if (c.holes.some(h => h.guess)) notes.push('Shaded pars are estimates from the hole length. Check them against the card.');
  if (c.listedPar && c.listedPar !== sumPar(c.holes) && !c.checked) notes.push(`The map lists this course as par ${c.listedPar}, but its holes add up to ${sumPar(c.holes)}. Check the pars against the card.`);
  if (!c.holes.every(h => h.si)) notes.push('Some stroke indexes are missing. Add them to get Stableford points.');
  return notes;
}

function courseScreen(id) {
  const c = db.courses[id];
  if (!c) return go('#/');
  const s = db.settings, mates = core.partners(db.rounds, s.name).slice(0, 8);
  const tee = Math.min(c.lastTee || 0, c.tees.length - 1);
  app.innerHTML = `
  <header class="top"><nav><a href="#/">Back</a></nav>
    <h1>${esc(c.name)}</h1>
    <p class="quiet">${c.holes.length} holes, par ${sumPar(c.holes)}${total(c, tee)}</p></header>
  <form class="body" data-form="start" data-id="${esc(id)}">
    ${courseNotes(c).map(n => `<p class="note">${esc(n)}</p>`).join('')}
    <div class="fields">
      <div class="half"><label>Date<input type="date" name="date" data-act="when" value="${today()}" required></label>
      <label>Tee time<input type="time" name="time" data-act="when" value="${clock()}" required></label></div>
      <div id="forecast"></div>
      <label>Holes<select name="layout">${core.layoutsFor(c.holes.length).map(k =>
        `<option value="${k}">${core.LAYOUTS[k].label(c.holes.length)}</option>`).join('')}</select></label>
      <label>Distances<select name="tee" data-act="tee">${c.tees.map((t, i) =>
        `<option value="${i}" ${i === tee ? 'selected' : ''}>${esc(t.name)}</option>`).join('')}</select></label>
      <label>Club suggestions<select name="advice"><option value="on">On</option>
        <option value="off">Off, for a competition or handicap round</option></select></label>
      <p class="quiet">The Rules of Golf do not allow club suggestions in competitions.</p>
    </div>
    <section class="fields"><h2>Players</h2>
      <div class="pair"><label>Your name<input name="p0" value="${esc(s.name)}" maxlength="40" required></label>
      <label>Handicap<input name="h0" type="number" inputmode="numeric" min="0" max="54" value="${s.handicap || ''}"></label></div>
      ${mates.length ? `<div class="partners" role="group" aria-label="People you have played with">${mates.map(p =>
        `<button type="button" aria-pressed="false" data-act="partner" data-name="${esc(p.name)}" data-handicap="${p.handicap}">${esc(p.name)}${p.handicap ? ` <small>${p.handicap}</small>` : ''}</button>`).join('')}</div>` : ''}
      ${[1, 2, 3].map(i => `<div class="pair"><input name="p${i}" maxlength="40" placeholder="Player ${i + 1} (optional)" aria-label="Player ${i + 1} name">
      <input name="h${i}" type="number" inputmode="numeric" min="0" max="54" placeholder="Hcp" aria-label="Player ${i + 1} handicap"></div>`).join('')}
    </section>
    <button class="main">Start round</button>
    <section><h2>Holes</h2>${holeTable(c, tee)}
      <div class="links"><a class="plain" href="#/edit/${enc(id)}">Edit course</a>
      <button type="button" class="plain danger" data-act="drop" data-id="${esc(id)}">Remove course</button></div></section>
  </form>`;
  showForecast();
  fillIn(c);
}

// ---------- Weather ----------

const placeOf = c => c?.at || c?.holes.find(h => h.line)?.line[0] || null;

const weatherLine = w => `${w.temp}°C, ${caddie.sky(w.code).toLowerCase()}, ${w.wind} mph wind from the ${caddie.compass(w.from)}`;

const weatherPanel = (w, time) => `<div class="weather"><p><strong>${w.temp}°C</strong> ${esc(caddie.sky(w.code))}</p>
  <p>Wind ${w.wind} mph from the ${caddie.compass(w.from)}${w.gust > w.wind + 5 ? `, gusts of ${w.gust}` : ''}.
  ${w.feels != null && Math.abs(w.feels - w.temp) >= 2 ? `Feels like ${w.feels}°C.` : ''}
  ${w.chance != null ? `${w.chance}% chance of rain.` : ''}</p><p class="quiet">At tee off, ${esc(time)}</p></div>`;

let forecast = null; // the last day fetched on the set-up screen

async function showForecast() {
  const form = app.querySelector('[data-form="start"]');
  const box = document.getElementById('forecast');
  if (!form || !box) return;
  const { date, time } = Object.fromEntries(new FormData(form));
  const c = db.courses[form.dataset.id], at = placeOf(c), ahead = daysAhead(date);
  const say = text => { box.innerHTML = `<p class="quiet">${esc(text)}</p>`; };
  if (!date || !time) return say('Pick a date and tee time to see the weather.');
  if (!at) return say('The weather is added when you start the round at the course.');
  if (ahead > caddie.FORECAST_DAYS) return say(`The forecast appears ${caddie.FORECAST_DAYS} days before you play.`);
  if (ahead < -caddie.PAST_DAYS) return say('Weather is not available for rounds this old.');
  const key = `${c.id} ${date}`;
  if (forecast?.key !== key) {
    say('Loading the weather…');
    try { forecast = { key, hours: await loadWeather(at, date), fetched: Date.now() }; }
    catch { if (box.isConnected) say('The weather did not load. It is added to the round when you have signal.'); return; }
    if (box.isConnected) showForecast();
    return;
  }
  const w = caddie.atHour(forecast.hours, caddie.teeHour(time));
  if (w) box.innerHTML = weatherPanel(w, time);
  else say('No forecast for that time.');
}

const loading = new Set();
// Fills in a round's weather, and refreshes it during play so the wind stays current.
async function keepWeather(r) {
  const ahead = daysAhead(r.date);
  const stale = !r.finished && ahead >= 0 && Date.now() - (r.weatherAt || 0) > 36e5;
  if (!r.teeTime || (r.weather && !stale) || loading.has(r.id) ||
      ahead > caddie.FORECAST_DAYS || ahead < -caddie.PAST_DAYS) return;
  loading.add(r.id);
  try {
    const c = db.courses[r.courseId];
    let at = placeOf(c);
    if (!at && ahead === 0 && !r.finished) {
      const here = await whereAmI();
      at = [here.lat, here.lon];
      if (c) { c.at = at; store('courses'); }
    }
    if (!at) return;
    const hours = await loadWeather(at, r.date);
    const tee = caddie.teeHour(r.teeTime);
    if (!caddie.atHour(hours, tee)) return;
    r.weather = r.finished ? hours.filter(h => h.hour === tee) : hours;
    r.weatherAt = Date.now();
    store('rounds');
    const [name, id] = route();
    if (id === r.id && name === 'round') refreshGps();
    if (id === r.id && name === 'card') cardScreen(id);
  } catch { /* tried again on the next hole */ }
  finally { setTimeout(() => loading.delete(r.id), 60000); }
}

function total(c, tee) {
  const y = c.tees[tee].yds;
  return y.every(Boolean) ? `, ${dist(y.reduce((a, b) => a + b, 0)).toLocaleString('en-GB')} ${unit()}` : '';
}

const holeTable = (c, tee) => `<table><thead><tr><th>Hole</th><th>Par</th><th>${metric() ? 'Metres' : 'Yards'}</th><th>Index</th></tr></thead><tbody>
  ${c.holes.map((h, i) => `<tr><td>${h.n}</td><td ${h.guess ? 'style="background:#FFF3C2"' : ''}>${h.par}</td><td>${dist(c.tees[tee].yds[i]) ?? '–'}</td><td>${h.si ?? '–'}</td></tr>`).join('')}</tbody></table>`;

function editCourse(id) {
  const c = db.courses[id];
  if (!c) return go('#/');
  const tee = Math.min(c.lastTee || 0, c.tees.length - 1);
  app.innerHTML = `
  <header class="top"><nav><a href="#/course/${enc(id)}">Cancel</a></nav><h1>Edit course</h1>
  <p class="quiet">Copy the figures from the club's card. ${esc(c.tees[tee].name)} are shown.</p></header>
  <form class="body" data-form="edit" data-id="${esc(id)}" data-tee="${tee}">
    <label>Course name<input name="name" value="${esc(c.name)}" maxlength="120" required></label>
    <table class="edit"><thead><tr><th>Hole</th><th>Par</th><th>${metric() ? 'Metres' : 'Yards'}</th><th>Index</th></tr></thead><tbody>
    ${c.holes.map((h, i) => `<tr><td>${h.n}</td>
      <td><input class="${h.guess ? 'guess' : ''}" name="par${i}" type="number" inputmode="numeric" min="2" max="7" value="${h.par}" aria-label="Hole ${h.n} par" required></td>
      <td><input name="yds${i}" type="number" inputmode="numeric" min="20" max="999" value="${dist(c.tees[tee].yds[i]) ?? ''}" aria-label="Hole ${h.n} distance"></td>
      <td><input name="si${i}" type="number" inputmode="numeric" min="1" max="18" value="${h.si ?? ''}" aria-label="Hole ${h.n} stroke index"></td></tr>`).join('')}
    </tbody></table>
    <button class="main">Save course</button>
  </form>`;
}

// ---------- Playing ----------

function holeMap(hole, here, mark, fromYou) {
  const line = hole?.line;
  if (!line) return '<div></div>';
  const { place } = ground.holeView(line);
  const at = line.map(place);
  const path = 'M' + at.map(p => p.map(n => n.toFixed(1)).join(' ')).join('L');
  const [fx, fy] = at.at(-1);
  let you = '';
  if (here) {
    const [x, y] = place(here);
    if (x > 0 && x < 160 && y > 0 && y < 320) you = `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="7" fill="#fff" stroke="#10231C" stroke-width="3"/>`;
  }
  let aim = '';
  if (mark) {
    const [x, y] = place(mark).map(n => n.toFixed(1)), [sx, sy] = (fromYou ? place(here) : at[0]).map(n => n.toFixed(1));
    aim = `<path d="M${sx} ${sy}L${x} ${y}L${fx} ${fy}" fill="none" stroke="#fff" stroke-width="2" stroke-dasharray="5 4"/>
    <circle cx="${x}" cy="${y}" r="11" fill="#10231C" fill-opacity=".35" stroke="#FFD23F" stroke-width="4"/><circle cx="${x}" cy="${y}" r="2.5" fill="#FFD23F"/>`;
  }
  const area = shape => 'M' + shape.map(p => place(p).map(n => n.toFixed(1)).join(' ')).join('L') + 'Z';
  return `<svg class="map" viewBox="0 0 160 320" role="img" aria-label="Shape of the hole from tee to green">
    <path d="${path}" fill="none" stroke="#0A3A2C" stroke-width="62" stroke-linecap="round" stroke-linejoin="round"/>
    <path d="${path}" fill="none" stroke="#4E9F6B" stroke-width="34" stroke-linecap="round" stroke-linejoin="round"/>
    ${(hole.hazards || []).map(z => `<path d="${area(z.shape)}" fill="${z.kind === 'water' ? '#4FA8D8' : '#F0DFA8'}"/>`).join('')}
    ${hole.green ? `<path d="${area(hole.green)}" fill="#A9E2B4" stroke="#0A3A2C"/>` : `<circle cx="${fx}" cy="${fy}" r="14" fill="#A9E2B4"/>`}
    <rect x="${at[0][0] - 8}" y="${at[0][1] - 5}" width="16" height="10" rx="2" fill="#fff"/>
    <path d="M${fx} ${fy}v-38" stroke="#fff" stroke-width="3"/><path d="M${fx} ${fy - 38}l24 8-24 8z" fill="#FFD23F"/>${aim}${you}</svg>`;
}

const holeOf = (r, h) => db.courses[r.courseId]?.holes[h.k] || {};
const Y = core.YARD;

// Fetches greens, hazards and heights once per course, trying again later if a server is busy.
const filling = new Set();
async function fillIn(c) {
  if (!c || (c.hasFeatures && c.hasHeights) || filling.has(c.id)) return;
  filling.add(c.id);
  if (await enrich(c)) {
    store('courses');
    refreshGps();
  }
  setTimeout(() => filling.delete(c.id), 60000);
}

// Where the next shot is from: your GPS position once you are out on the hole, otherwise the tee.
function standing(h, hole) {
  const { line } = hole;
  const tee = { onHole: false, yards: h.yds, from: 0, direction: null, finish: null, near: false };
  if (!line) return tee;
  const green = line.at(-1), length = ground.lineLength(line);
  tee.direction = caddie.bearing(line[0], line[1]);
  tee.finish = caddie.bearing(line.at(-2), green);
  if (!gps || gps.accuracy > 50) return tee;
  const toGreen = core.metres(gps.at, green);
  tee.near = core.metres(gps.at, line[0]) < length + 300;
  if (core.metres(gps.at, line[0]) < 40 || toGreen > length + 30) return tee;
  return { onHole: true, near: true, yards: Math.round(toGreen * Y), from: Math.max(0, ground.project(line, gps.at).along),
    direction: caddie.bearing(gps.at, green), finish: tee.finish };
}

function weatherNow(r) {
  const hour = r.date === today() && !r.finished ? new Date().getHours() : caddie.teeHour(r.teeTime);
  return caddie.atHour(r.weather, hour) || caddie.atHour(r.weather, caddie.teeHour(r.teeTime));
}

function advice(r, h) {
  const hole = holeOf(r, h), at = standing(h, hole), weather = weatherNow(r);
  const climb = hole.line ? ground.riseFrom(hole, at.from) : () => 0;
  const rise = d => climb(d / Y) * Y;
  const hazards = ground.hazardsAhead(hole, at.from).map(z => ({ ...z, near: z.near * Y, far: z.far * Y, gap: z.gap * Y }));
  const pick = r.advice === false ? null : caddie.chooseClub({
    ...at, weather, bag: caddie.bagInUse(db.settings, db.rounds), fromTee: !at.onHole, rise, hazards
  });
  return { pick, weather, hazards, at, climb: at.yards ? Math.round(rise(at.yards)) : 0 };
}

const hazardText = list => {
  const text = list.slice(0, 3).map(z => `${z.kind} ${z.where} ${dist(z.near)} to ${dist(z.far)}`).join(', ');
  return text ? `${text[0].toUpperCase()}${text.slice(1)} ${unit()}.` : '';
};

function adviceHtml(r, h) {
  const { pick, weather, hazards, at, climb } = advice(r, h);
  const ahead = hazardText(hazards);
  if (r.advice === false) {
    return `${ahead ? `<p>${esc(ahead)}</p>` : ''}${weather ? `<p class="quiet">${esc(weatherLine(weather))}</p>` : ''}`;
  }
  const title = pick ? pick.clubs.map((c, i, all) => i ? `${i === all.length - 1 ? ', then ' : ', '}${c.toLowerCase()}` : c).join('')
    : h.yds ? 'Add your clubs to get a suggestion' : 'Add this hole\'s distance to get a club';
  const parts = pick ? [
    `${at.onHole ? 'From here' : 'From the tee'}${Math.abs(pick.plays - at.yards) >= 3 ? `, plays ${dist(pick.plays)} ${unit()}` : ''}`,
    Math.abs(climb) >= 3 ? `${dist(Math.abs(climb))} ${unit()} ${climb > 0 ? 'uphill' : 'downhill'}` : '',
    caddie.windText(at.direction, weather), weather ? `${weather.temp}°C` : ''] : [];
  const risk = pick?.risk && `${pick.risk.club} would finish near the ${pick.risk.hazard.kind} at ${dist(pick.risk.hazard.near)}.`;
  const why = parts.filter(Boolean).join(', ') + (pick ? '.' : '') + (pick?.left ? ` Leaves about ${dist(pick.left)} ${unit()}.` : '') + (risk ? ` ${risk}` : '');
  return `<p class="club">${esc(title)}</p>${why ? `<p>${esc(why)}</p>` : ''}
    ${ahead ? `<p>${esc(ahead)}</p>` : ''}
    ${db.settings.ownBag ? '' : '<p><a href="#/clubs">Set your own club distances</a></p>'}`;
}

// The point tapped on the hole map. It lasts until you change hole and is never saved.
let marked = null;
const markOn = (r, h) => marked?.round === r.id && marked.hole === r.holes.indexOf(h) ? marked.at : null;
const mapHtml = (r, h) => {
  const hole = holeOf(r, h);
  return holeMap(hole, gps?.at, markOn(r, h), standing(h, hole).onHole);
};

function markHtml(r, h) {
  const hole = holeOf(r, h), mark = markOn(r, h);
  if (!hole.line) return '';
  if (!mark) return '<p class="from">Tap the map to measure</p>';
  const { onHole } = standing(h, hole);
  const d = ground.markDistances(hole.line, mark, onHole ? gps.at : null, h.yds / Y);
  return `<dl class="live"><div><dt>Marker</dt><dd>${dist(d.to * Y)}</dd></div><div><dt>To green</dt><dd>${dist(d.left * Y)}</dd></div></dl>
    <p class="from">From ${onHole ? 'you' : 'the tee'}, then to green</p>`;
}

function tapMap(svg, e) {
  const { r, i } = current(), h = r.holes[i], view = ground.holeView(holeOf(r, h).line);
  const toScreen = svg.getScreenCTM(), old = markOn(r, h);
  const near = old && new DOMPoint(...view.place(old)).matrixTransform(toScreen);
  // A tap on the marker clears it.
  if (near && Math.hypot(near.x - e.clientX, near.y - e.clientY) < 22) marked = null;
  else {
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(toScreen.inverse());
    marked = { round: r.id, hole: i, at: view.locate([p.x, p.y]) };
  }
  refreshGps();
}

// Front, middle and back of the green, or one distance where no green is mapped.
function gpsHtml(r, h) {
  const hole = holeOf(r, h), at = standing(h, hole);
  const waiting = watch != null && !gps ? 'Finding you…' : '';
  if (!hole.line || !at.yards) return `<p class="from">${hole.line ? waiting : ''}</p>`;
  if (!hole.green) {
    return at.onHole ? `<p class="one">${dist(at.yards)} ${unit()} to the green</p>` : `<p class="from">${waiting}</p>`;
  }
  const d = ground.greenDepth(hole.green, at.onHole ? gps.at : hole.line.at(-2));
  // From the tee, hang the green's depth on the hole's own distance.
  const shift = at.onHole ? 0 : at.yards / Y - d.middle;
  const cell = (label, m) => `<div><dt>${label}</dt><dd>${dist((m + shift) * Y)}</dd></div>`;
  return `<dl class="${at.onHole ? 'live' : ''}">${cell('Front', d.front)}${cell('Middle', d.middle)}${cell('Back', d.back)}</dl>
    <p class="from">${at.onHole ? `Green, from you${gps.accuracy > 25 ? ' (weak signal)' : ''}` : `Green, from the tee${waiting ? `. ${waiting}` : ''}`}</p>`;
}

// ---------- Measuring shots ----------

const MAX_ERROR = 20; // metres of GPS uncertainty that still gives a useful distance
const soFar = r => gps ? Math.round(core.metres(r.open.at, gps.at) * Y) : null;

function trackHtml(r, i) {
  const h = r.holes[i];
  if (r.open?.hole === i) {
    return `<p><strong>${esc(r.open.club)}</strong> <span id="sofar">${soFarText(r)}</span></p>
      <button class="mini go" data-act="measure">At my ball</button><button class="mini" data-act="unhit">Cancel</button>`;
  }
  const pick = r.advice === false ? null : advice(r, h).pick?.clubs[0];
  const clubs = caddie.CLUBS.map(([n]) => n).filter(n => db.settings.bag[n]);
  const last = (r.shots || []).findLast(s => s.hole === i);
  return `<select id="club" aria-label="Club you are hitting"><option value="">Pick club</option>${clubs.map(n =>
    `<option ${n === pick ? 'selected' : ''}>${n}</option>`).join('')}</select>
    <button class="mini go" data-act="hit">Hit from here</button>
    ${last ? `<p class="last">Last: ${esc(last.club.toLowerCase())}, ${dist(last.yds)} ${unit()} <button data-act="unshot">Remove</button></p>` : ''}`;
}

const soFarText = r => {
  const d = soFar(r);
  return d == null ? 'Walk to your ball' : `${dist(d)} ${unit()} so far`;
};

const current = () => {
  const [, id, number] = route(), r = findRound(id);
  return { r, i: Math.min(Math.max(1, +number || 1), r.holes.length) - 1 };
};
const redrawTrack = (r, i) => { app.querySelector('.track').innerHTML = trackHtml(r, i); };

function goodFix() {
  if (gps && gps.accuracy <= MAX_ERROR) return true;
  toast(gps ? `GPS is only accurate to ${Math.round(gps.accuracy)} m. Wait a few seconds, then try again.`
    : watch == null ? 'Allow location for this site to measure shots.' : 'Still finding you. Try again in a few seconds.');
  startGps();
  return false;
}

const shotActions = {
  hit: () => {
    const { r, i } = current(), club = document.getElementById('club').value;
    if (!club) return toast('Pick the club first');
    if (!goodFix()) return;
    r.open = { hole: i, club, at: gps.at };
    store('rounds');
    redrawTrack(r, i);
  },
  measure: () => {
    const { r, i } = current();
    if (!goodFix()) return;
    const yds = soFar(r), hole = holeOf(r, r.holes[i]);
    if (yds < 10) return toast('You have not moved far enough yet. Tap this when you reach your ball.');
    if (yds > 400) return toast('That is over 400 yards, so it was not saved. Tap Cancel and start again.');
    // Store what the shot was worth on a calm, level, mild day, so rounds compare fairly.
    const start = hole.line ? Math.max(0, ground.project(hole.line, r.open.at).along) : 0;
    const climb = hole.line ? ground.riseFrom(hole, start)(yds / Y) * Y : 0;
    const calm = Math.round(caddie.playsLike(yds, caddie.bearing(r.open.at, gps.at), weatherNow(r)) + (Math.abs(climb) < 3 ? 0 : climb));
    (r.shots ||= []).push({ hole: i, club: r.open.club, yds, calm });
    toast(`${r.open.club}: ${dist(yds)} ${unit()}`);
    delete r.open;
    storeRound(r);
    redrawTrack(r, i);
  },
  unhit: () => { const { r, i } = current(); delete r.open; store('rounds'); redrawTrack(r, i); },
  unshot: () => {
    const { r, i } = current();
    r.shots.splice(r.shots.findLastIndex(s => s.hole === i), 1);
    storeRound(r);
    redrawTrack(r, i);
  }
};

function roundScreen(id, number) {
  const r = findRound(id);
  if (!r) return go('#/');
  const i = Math.min(Math.max(1, +number || 1), r.holes.length) - 1;
  const h = r.holes[i], last = i === r.holes.length - 1;
  const stableford = core.hasStrokeIndex(r.holes);
  const you = r.players[0];
  app.innerHTML = `
  <section class="hole">
    <nav><a href="#/">Home</a><a href="#/card/${r.id}">Scorecard</a></nav>
    <div class="facts"><h1>Hole ${h.n}</h1>
      ${h.name ? `<p class="name">${esc(h.name.replace(/^\d+\s+/, ''))}</p>` : ''}
      <p class="dist">${dist(h.yds) ?? '–'} <small>${unit()}</small></p>
      <p class="par">Par ${h.par}${h.si ? `, index ${h.si}` : ''}</p>
      <div class="gps">${gpsHtml(r, h)}</div><div class="gps mark" aria-live="polite">${markHtml(r, h)}</div></div>
    <div id="map">${mapHtml(r, h)}</div>
  </section>
  <section class="advice" aria-label="Club suggestion">${adviceHtml(r, h)}</section>
  ${r.finished ? '' : `<section class="track" aria-label="Measure a shot">${trackHtml(r, i)}</section>`}
  <section class="scores">
    ${r.players.map((p, k) => {
      const t = core.totals(r, p), shots = core.shotsOn(p.handicap, h.si);
      const info = [t.played ? core.signed(t.toPar) : '', p.handicap && stableford && t.played ? `${t.points} pts` : '',
        shots ? `${shots} shot${shots > 1 ? 's' : ''} here` : ''].filter(Boolean).join(', ');
      return stepper(p.name, info, p.scores[i], 'score', k, 'score', core.scoreName(p.scores[i], h.par));
    }).join('')}
    ${stepper('Putts', r.players.length > 1 ? you.name : '', you.putts[i], 'putts', 0, 'putts')}
  </section>
  <div class="turn">
    ${core.needsWatch(r, db.settings, today()) ? `<div class="remind" role="note"><p><strong>Start your Apple Watch</strong>
      Open Workout, choose Golf.</p><button class="mini" data-act="watchdone" data-id="${r.id}">Done</button></div>` : ''}
    ${i ? `<a class="prev" href="#/round/${r.id}/${i}">Hole ${r.holes[i - 1].n}</a>` : '<span></span>'}
    ${last ? `<button class="main" data-act="finish" data-id="${r.id}">${r.finished ? 'Save round' : 'Finish round'}</button>`
      : `<a class="main" href="#/round/${r.id}/${i + 2}">Hole ${r.holes[i + 1].n}</a>`}
  </div>`;
  if (!r.finished) startGps();
  keepWeather(r);
  fillIn(db.courses[r.courseId]);
}

const stepper = (label, info, value, what, k, cls, term = '') => `
  <div class="row ${cls}"><strong>${esc(label)}${term ? `<span class="term">${term}</span>` : ''}${info ? `<small>${esc(info)}</small>` : ''}</strong>
  <button class="step" data-act="step" data-what="${what}" data-k="${k}" data-by="-1" aria-label="${esc(label)}, one fewer">−</button>
  <span class="value ${value ? '' : 'empty'}" aria-live="polite">${value || '–'}</span>
  <button class="step" data-act="step" data-what="${what}" data-k="${k}" data-by="1" aria-label="${esc(label)}, one more">+</button></div>`;

function step({ what, k, by }) {
  const [, id, number] = route();
  const r = findRound(id), i = Math.min(Math.max(1, +number || 1), r.holes.length) - 1;
  const p = r.players[k], list = what === 'putts' ? p.putts : p.scores;
  const now = list[i];
  // The first tap lands on par (or one under), so most holes take one or two taps.
  if (!now) list[i] = what === 'putts' ? (by > 0 ? 1 : null) : r.holes[i].par + (by > 0 ? 0 : -1);
  else list[i] = Math.min(19, now + +by) || null;
  storeRound(r);
  roundScreen(id, number);
  app.querySelector(`[data-what="${what}"][data-k="${k}"][data-by="${by}"]`)?.focus({ preventScroll: true });
}

function startGps() {
  if (watch != null || !navigator.geolocation || document.hidden) return;
  watch = navigator.geolocation.watchPosition(p => {
    gps = { at: [p.coords.latitude, p.coords.longitude], accuracy: p.coords.accuracy };
    refreshGps();
  }, e => { if (e.code === 1) stopGps(); refreshGps(); }, { enableHighAccuracy: true, maximumAge: 5000 });
  refreshGps();
}
function stopGps() {
  if (watch != null) navigator.geolocation.clearWatch(watch);
  watch = null;
  gps = null;
}
function refreshGps() {
  const [name, id, number] = route();
  const r = name === 'round' && findRound(id);
  if (!r || !app.querySelector('.gps')) return;
  const h = r.holes[Math.min(Math.max(1, +number || 1), r.holes.length) - 1];
  app.querySelector('.advice').innerHTML = adviceHtml(r, h);
  app.querySelector('.gps').innerHTML = gpsHtml(r, h);
  document.getElementById('map').innerHTML = mapHtml(r, h);
  const mark = markHtml(r, h), box = app.querySelector('.mark');
  if (box.innerHTML !== mark) box.innerHTML = mark;
  const far = document.getElementById('sofar');
  if (far && r.open) far.textContent = soFarText(r);
}

// ---------- Scorecard ----------

const ruler = document.createElement('canvas').getContext('2d');
const measure = (text, size, weight) => {
  ruler.font = `${weight} ${size}px ${FONT}`;
  return ruler.measureText(text).width;
};

function drawCard(r, width, height, links) {
  const w = r.teeTime && caddie.atHour(r.weather, caddie.teeHour(r.teeTime));
  return cardSvg(r, {
    width, height, links, dist, unit: unit(), date: niceDate(r.date), measure,
    weather: w ? `Tee off ${r.teeTime}: ${weatherLine(w)}${w.gust > w.wind + 5 ? `, gusts of ${w.gust}` : ''}${
      w.feels != null && Math.abs(w.feels - w.temp) >= 2 ? `, feels like ${w.feels}°C` : ''}${
      w.chance != null ? `, ${w.chance}% chance of rain` : ''} (Open-Meteo).` : ''
  });
}

let picture = null; // drawn with the screen, because iPhones only share straight after a tap

async function makePicture(r) {
  const card = drawCard(r, 390, 0, false);
  const img = new Image();
  img.src = 'data:image/svg+xml,' + enc(card.svg);
  await img.decode();
  const canvas = Object.assign(document.createElement('canvas'), { width: card.width * 3, height: Math.round(card.height * 3) });
  canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
  const blob = await new Promise(done => canvas.toBlob(done, 'image/png'));
  if (!blob) throw new Error('No picture');
  return new File([blob], `scorecard-${r.date}.png`, { type: 'image/png' });
}

async function sharePicture() {
  let file;
  try { file = await picture; } catch { return toast('The picture could not be made. Take a screenshot instead.'); }
  if (navigator.canShare?.({ files: [file] })) {
    try { return await navigator.share({ files: [file] }); }
    catch (e) { if (e.name === 'AbortError') return; }
  }
  download(file.name, file, 'image/png');
  toast('Picture saved to your downloads');
}

function cardScreen(id) {
  const r = findRound(id);
  if (!r) return go('#/');
  app.innerHTML = `
  <header class="top slim"><h1 class="unseen">Scorecard</h1><nav><a href="#/${r.finished ? 'history' : ''}">Back</a><a href="#/round/${r.id}/${nextHole(r)}">${r.finished ? 'Edit scores' : 'Keep scoring'}</a></nav></header>
  <div id="card"></div>
  <div class="cardbar"><button class="main" data-act="share">Share picture</button>
    ${r.finished ? '' : `<button class="plain" data-act="finish" data-id="${r.id}">Finish round</button>`}
    <button class="plain danger" data-act="delete" data-id="${r.id}" aria-label="Delete round">Delete</button></div>`;
  fitCard();
  picture = makePicture(r);
  picture.catch(() => {});
  if (!r.weather) keepWeather(r);
}

// Measured while empty, so the card takes exactly the space left between the two bars.
function fitCard() {
  const box = document.getElementById('card'), r = findRound(route()[1]);
  if (!box || !r) return;
  box.innerHTML = '';
  box.innerHTML = drawCard(r, box.clientWidth, box.clientHeight, true).svg;
}
addEventListener('resize', fitCard);

// ---------- Past rounds ----------

function historyScreen() {
  const done = db.rounds.filter(r => r.finished).sort((a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id));
  const names = [...new Set(done.map(r => r.courseName))].sort();
  if (!names.includes(session.filter)) session.filter = '';
  const shown = done.filter(r => !session.filter || r.courseName === session.filter);
  const stats = core.summarise(shown);
  app.innerHTML = `
  <header class="top"><nav><a href="#/">Home</a></nav><h1>Past rounds</h1></header>
  <div class="body">
    ${done.length ? `
    ${names.length > 1 ? `<label>Course<select data-act="filter"><option value="">All courses</option>${names.map(c =>
      `<option ${c === session.filter ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select></label>` : ''}
    ${stats.length ? `<table><thead><tr><th>Full rounds</th><th>Played</th><th>Best</th><th>Average</th></tr></thead><tbody>${stats.map(s =>
      `<tr><td>${s.count} holes</td><td>${s.rounds}</td><td>${s.best} (${core.signed(s.bestToPar)})</td><td>${s.average.toFixed(1)}</td></tr>`).join('')}</tbody></table>` : ''}
    <ul class="list">${shown.map(r => {
      const t = core.totals(r, r.players[0]), w = r.teeTime && caddie.atHour(r.weather, caddie.teeHour(r.teeTime));
      return `<li><a href="#/card/${r.id}"><span><strong>${esc(r.courseName)}</strong><span class="quiet">${niceDate(r.date)}${t.played < 18 ? `, ${t.played} holes` : ''}${w ? `<br>${w.temp}°C, ${esc(caddie.sky(w.code).toLowerCase())}, wind ${w.wind} mph` : ''}</span></span>
      <span class="num">${t.strokes || '–'}<small>${t.played ? core.signed(t.toPar) : ''}</small></span></a></li>`;
    }).join('')}</ul>` : '<p class="quiet">Finish a round and it is kept here, with your best and average scores.</p>'}
    <div class="links"><a class="plain" href="#/backup">Back up or restore rounds</a></div>
  </div>`;
}

// ---------- Settings ----------

function settingsScreen() {
  const s = db.settings;
  app.innerHTML = `
  <header class="top"><nav><a href="#/">Home</a></nav><h1>Settings</h1></header>
  <div class="body">
    <form class="fields" data-form="settings">
      <label>Your name<input name="name" value="${esc(s.name)}" maxlength="40" required></label>
      <label>Handicap (18 holes)<input name="handicap" type="number" inputmode="numeric" min="0" max="54" value="${s.handicap || ''}"></label>
      <label>Distances in<select name="unit"><option value="yd">Yards</option><option value="m" ${metric() ? 'selected' : ''}>Metres</option></select></label>
      <label>Apple Watch reminder<select name="watch"><option value="on">Remind me when I start a round</option>
        <option value="off" ${s.watch === false ? 'selected' : ''}>Off</option></select></label>
      <button class="main">Save settings</button>
    </form>
    <section><h2>Your clubs</h2><p class="quiet">Suggestions on each hole use how far you hit each club.</p>
      <div class="links"><a class="plain" href="#/clubs">${s.ownBag ? 'Edit your clubs' : 'Set your clubs'}</a></div></section>
    <section><h2>Backup</h2><p class="quiet">${esc(syncStatus())}</p>
      <div class="links"><a class="plain" href="#/backup">Backup and restore</a></div></section>
  </div>`;
}

function syncStatus() {
  const { sync } = db;
  if (!sync) return 'Your rounds are only on this phone. Set up automatic backup to keep a private copy.';
  if (sync.error) return `Not backing up. ${sync.error}`;
  return sync.last ? `Last backed up ${new Date(sync.last).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })}.`
    : 'Waiting to back up when you have signal.';
}

function backupScreen() {
  const { sync } = db;
  const owner = location.hostname.endsWith('.github.io') ? location.hostname.split('.')[0] : '';
  const repo = sync?.repo || (owner ? `${owner}/golf-scorecard-data` : '');
  const key = 'https://github.com/settings/personal-access-tokens/new?name=Golf+Scorecard&description=Backs+up+golf+rounds&expires_in=366&contents=write';
  app.innerHTML = `
  <header class="top"><nav><a href="#/settings">Settings</a></nav><h1>Backup</h1><p class="quiet">${esc(syncStatus())}</p></header>
  <div class="body">
    ${sync ? `<section><h2>Automatic backup</h2><p class="quiet">Finished rounds, your clubs and courses you corrected are copied to ${esc(sync.repo)} each time they change.</p>
      <div class="links"><button class="plain" data-act="syncnow">Back up now</button><button class="plain danger" data-act="unsync">Stop backing up</button></div></section>` : ''}
    ${!sync || sync.error ? `<form class="fields" data-form="backup"><h2>${sync ? 'Connect again' : 'Automatic backup'}</h2>
      <p class="quiet">Keeps a copy in a private GitHub repository after every round. Connect a new phone the same way and your rounds come back.</p>
      <ol class="quiet"><li><a href="${key}" target="_blank" rel="noopener">Create an access key on GitHub</a>. The name and permission are filled in.</li>
      <li>Under Repository access, choose Only select repositories, then pick your backup repository.</li>
      <li>Generate the key, copy it, and paste it here.</li></ol>
      <label>Private repository<input name="repo" value="${esc(repo)}" placeholder="owner/name" autocapitalize="off" autocorrect="off" spellcheck="false" required></label>
      <label>Access key<input name="token" type="password" autocomplete="off" required></label>
      <button class="main">Connect backup</button>
      <p class="quiet">The key is stored on this phone only. Keys last up to a year; the app tells you when it needs a new one.</p></form>` : ''}
    <section><h2>Backup file</h2>
      <div class="links"><button class="plain" data-act="backup">Export backup</button>
      <button class="plain" data-act="csv">Export for a spreadsheet</button>
      <button class="plain" data-act="pick">Restore a backup</button></div>
      <input type="file" id="file" accept=".json,application/json" hidden></section>
  </div>`;
}

function clubsScreen() {
  const known = caddie.learned(db.rounds);
  const { bag, ownBag } = db.settings;
  app.innerHTML = `
  <header class="top"><nav><button type="button" data-act="back">Back</button></nav><h1>Your clubs</h1>
  <p class="quiet">${ownBag ? 'Leave a club blank if you do not carry it.' : 'These are typical for a 15 handicap. Change them to your own.'}</p></header>
  <form class="body" data-form="clubs">
    <section><h2>Quick start</h2><p class="quiet">Enter how far you hit a 7 iron and the rest are estimated from it.</p>
      <div class="search"><input id="seven" type="number" inputmode="numeric" min="50" max="230" aria-label="7 iron distance in ${metric() ? 'metres' : 'yards'}" placeholder="7 iron, ${metric() ? 'metres' : 'yards'}">
      <button type="button" data-act="scale">Fill in</button></div></section>
    <section><h2>Distances in ${metric() ? 'metres' : 'yards'}</h2><p class="quiet">Use a normal shot on a calm, mild day. Leave a club blank if you do not carry it.</p>
    <div class="bag">${caddie.CLUBS.map(([name], i) => `<label>${name}<input name="c${i}" type="number" inputmode="numeric" min="20" max="400" value="${dist(bag[name]) ?? ''}">${known[name] ? `<small>Measured ${dist(known[name].yds)} (${known[name].count} shot${known[name].count > 1 ? 's' : ''})</small>` : ''}</label>`).join('')}</div></section>
    <section><label>Measured distances<select name="learn"><option value="on">Use mine after ${caddie.ENOUGH} shots with a club</option>
      <option value="off" ${db.settings.learn === false ? 'selected' : ''}>Always use the figures above</option></select></label>
      <p class="quiet" style="margin-top:8px">On each hole, tap Hit from here, then At my ball. Measure full shots only. Distances are adjusted to a calm, level, mild day.</p></section>
    <button class="main">Save clubs</button>
  </form>`;
}

function download(name, text, type) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}

async function restore(file) {
  try {
    const added = absorb(JSON.parse(await file.text()), { bringBack: true });
    queueSync();
    toast(added ? `Restored ${added} round${added > 1 ? 's' : ''}` : 'Every round in that file is already here');
  } catch { toast('That file is not a Golf Scorecard backup. Pick the .json file you exported.'); }
}

// ---------- Events ----------

const actions = {
  ...shotActions,
  syncnow: () => syncNow().then(() => toast('Backed up'), e => toast(e.message)),
  unsync: () => {
    if (!confirm('Stop backing up from this phone? The copy on GitHub stays.')) return;
    disconnect();
    backupScreen();
  },
  near: () => lookUp(whereAmI),
  club: d => openClub(session.results[d.i]),
  option: d => keepCourse(session.options[d.i]),
  manual: () => {
    const nine = !confirm('Does the course have 18 holes? Choose Cancel for 9.');
    const c = core.blankCourse('own-' + Date.now(), 'My course', nine ? 9 : 18);
    db.courses[c.id] = c;
    store('courses');
    go(`#/edit/${c.id}`);
  },
  partner: ({ name, handicap }) => {
    const boxes = [1, 2, 3].map(i => ['p', 'h'].map(k => app.querySelector(`[name="${k}${i}"]`)));
    const inUse = boxes.filter(([p]) => p.value.trim().toLowerCase() === name.toLowerCase());
    if (inUse.length) inUse.flat().forEach(el => { el.value = ''; });
    else {
      const free = boxes.find(([p]) => !p.value.trim());
      if (!free) return toast('You already have four players. Tap one to take them out.');
      free[0].value = name;
      free[1].value = +handicap || '';
    }
    tickPartners();
  },
  step,
  share: sharePicture,
  watchdone: d => {
    findRound(d.id).watchDone = true;
    store('rounds');
    app.querySelector('.remind').remove();
  },
  finish: d => {
    const r = findRound(d.id), t = core.totals(r, r.players[0]);
    if (!t.played) return toast('Enter at least one score first');
    if (!r.finished && t.played < r.holes.length &&
      !confirm(`You have scored ${t.played} of ${r.holes.length} holes. Finish anyway?`)) return;
    r.finished = true;
    // The hourly forecast has done its job; keep only tee off.
    const tee = r.teeTime && caddie.atHour(r.weather, caddie.teeHour(r.teeTime));
    if (tee) r.weather = [tee];
    delete r.open;
    delete r.watchDone;
    storeRound(r);
    toast('Round saved');
    go(`#/card/${r.id}`);
    if (location.hash === `#/card/${r.id}`) render();
  },
  delete: d => {
    if (!confirm('Delete this round? This cannot be undone.')) return;
    db.rounds = db.rounds.filter(r => r.id !== d.id);
    db.deleted.push(d.id);
    ['rounds', 'deleted'].forEach(store);
    queueSync();
    go('#/history');
  },
  drop: d => {
    if (!confirm('Remove this course and any edits to it? Your past rounds stay.')) return;
    delete db.courses[d.id];
    store('courses');
    go('#/');
  },
  backup: () => {
    download(`golf-rounds-${today()}.json`, JSON.stringify(snapshot()), 'application/json');
    db.settings.lastBackup = today();
    store('settings');
    backupScreen();
  },
  csv: () => download(`golf-rounds-${today()}.csv`, '\ufeff' + core.toCsv(db.rounds), 'text/csv'),
  back: () => history.length > 1 ? history.back() : go('#/settings'),
  scale: () => {
    const seven = +document.getElementById('seven').value;
    if (!seven) return toast('Enter your 7 iron distance first');
    const inputs = caddie.CLUBS.map(([name], i) => [name, app.querySelector(`[name="c${i}"]`)]);
    const carried = inputs.filter(([, el]) => el.value).map(([name]) => name);
    const filled = caddie.scaleBag(carried, seven);
    for (const [name, el] of inputs) if (filled[name]) el.value = filled[name];
    toast('Filled in. Check them, then save.');
  },
  pick: () => document.getElementById('file').click()
};

// Ticks the partners who are already in the player boxes.
function tickPartners() {
  const names = [1, 2, 3].map(i => app.querySelector(`[name="p${i}"]`).value.trim().toLowerCase());
  for (const b of app.querySelectorAll('.partners button')) b.setAttribute('aria-pressed', names.includes(b.dataset.name.toLowerCase()));
}

const handicapOf = v => Math.min(54, Math.max(0, Math.round(+v) || 0));

const forms = {
  search: f => { const q = f.get('q'); lookUp(() => findPlace(q)); },
  start: (f, el) => {
    const c = db.courses[el.dataset.id], tee = +f.get('tee');
    const holes = core.roundHoles(c, tee, f.get('layout'));
    const players = [0, 1, 2, 3].filter(i => f.get('p' + i).trim()).map(i => ({
      name: f.get('p' + i).trim(), handicap: handicapOf(f.get('h' + i)),
      scores: holes.map(() => null), putts: holes.map(() => null)
    }));
    if (!players.length) return toast('Enter your name first');
    const r = { id: Date.now().toString(36), date: f.get('date'), courseId: c.id, courseName: c.name, tee: c.tees[tee].name, teeTime: f.get('time'), weather: null, advice: f.get('advice') === 'on', finished: false, holes, players };
    if (forecast?.key === `${c.id} ${r.date}`) Object.assign(r, { weather: forecast.hours, weatherAt: forecast.fetched });
    db.rounds.push(r);
    c.lastTee = tee;
    ['rounds', 'courses'].forEach(store);
    if (players[0].name !== db.settings.name || players[0].handicap !== db.settings.handicap) {
      storeSettings({ name: players[0].name, handicap: players[0].handicap });
    }
    navigator.storage?.persist?.();
    go(`#/round/${r.id}/1`);
  },
  edit: (f, el) => {
    const c = db.courses[el.dataset.id], tee = c.tees[+el.dataset.tee];
    c.name = f.get('name').trim() || c.name;
    c.checked = true;
    c.holes.forEach((h, i) => {
      h.par = +f.get('par' + i);
      h.guess = false;
      h.si = +f.get('si' + i) || null;
      const typed = +f.get('yds' + i) || null;
      // Leave untouched distances alone so switching units never drifts them.
      if (typed !== dist(tee.yds[i])) tee.yds[i] = typed && Math.round(metric() ? typed * core.YARD : typed);
    });
    c.updated = Date.now();
    store('courses');
    queueSync();
    toast('Course saved');
    go(`#/course/${enc(c.id)}`);
  },
  clubs: f => {
    const bag = {};
    caddie.CLUBS.forEach(([name], i) => {
      const typed = +f.get('c' + i);
      if (!typed) return;
      const old = db.settings.bag[name];
      bag[name] = typed === dist(old) ? old : Math.round(metric() ? typed * core.YARD : typed);
    });
    if (!Object.keys(bag).length) return toast('Enter a distance for at least one club');
    storeSettings({ bag, ownBag: true, learn: f.get('learn') === 'on' });
    toast('Clubs saved');
    actions.back();
  },
  backup: async (f, el) => {
    const button = el.querySelector('button');
    const repo = f.get('repo').trim().replace(/^https:\/\/github\.com\//, '').replace(/(\.git)?\/?$/, '');
    if (!/^[\w.-]+\/[\w.-]+$/.test(repo)) return toast('Enter the repository as owner/name');
    button.disabled = true;
    try {
      const added = await connect(repo, f.get('token').trim());
      toast(added ? `Connected. ${added} round${added > 1 ? 's' : ''} restored.` : 'Connected. Your rounds are backed up.');
    } catch (e) { toast(e.message); }
    button.disabled = false;
    if (db.sync && route()[0] === 'backup') backupScreen();
  },
  settings: f => {
    storeSettings({ name: f.get('name').trim() || 'Me', handicap: handicapOf(f.get('handicap')), unit: f.get('unit'), watch: f.get('watch') === 'on' });
    toast('Settings saved');
    settingsScreen();
  }
};

app.addEventListener('click', e => {
  const el = e.target.closest('button[data-act]');
  if (el) return actions[el.dataset.act]?.(el.dataset);
  const map = e.target.closest('svg.map');
  if (map) tapMap(map, e);
});
app.addEventListener('submit', e => {
  e.preventDefault();
  forms[e.target.dataset.form]?.(new FormData(e.target), e.target);
});
app.addEventListener('input', e => {
  if (/^p[1-3]$/.test(e.target.name) && e.target.form?.dataset.form === 'start') tickPartners();
});
app.addEventListener('change', e => {
  const el = e.target;
  if (el.id === 'file' && el.files[0]) { restore(el.files[0]); el.value = ''; }
  if (el.dataset.act === 'when') showForecast();
  if (el.dataset.act === 'filter') { session.filter = el.value; historyScreen(); }
  if (el.dataset.act === 'tee') {
    const c = db.courses[el.form.dataset.id];
    c.lastTee = +el.value;
    store('courses');
    // Swap only the figures, so names already typed stay put.
    app.querySelector('table').outerHTML = holeTable(c, c.lastTee);
    app.querySelector('.top .quiet').textContent = `${c.holes.length} holes, par ${sumPar(c.holes)}${total(c, c.lastTee)}`;
  }
});

const route = () => location.hash.replace(/^#\/?/, '').split('/').map(decodeURIComponent);

function render() {
  const [name, a, b] = route();
  if (name !== 'round') stopGps();
  marked = null;
  ({ course: courseScreen, edit: editCourse, round: roundScreen, card: cardScreen, history: historyScreen, settings: settingsScreen, clubs: clubsScreen, backup: backupScreen }[name] || home)(a, b);
  scrollTo(0, 0);
}

addEventListener('hashchange', render);
document.addEventListener('visibilitychange', () => {
  if (document.hidden) stopGps();
  else if (route()[0] === 'round') startGps();
});

// iPhones ignore SVG home-screen icons, so draw a PNG from the same file.
const icon = new Image();
icon.onload = () => {
  const canvas = Object.assign(document.createElement('canvas'), { width: 180, height: 180 });
  canvas.getContext('2d').drawImage(icon, 0, 0, 180, 180);
  document.head.append(Object.assign(document.createElement('link'), { rel: 'apple-touch-icon', href: canvas.toDataURL() }));
};
icon.src = 'icon.svg';

// A backup can bring in rounds from another phone, so refresh screens that list them.
addEventListener('synced', () => {
  const [name] = route();
  if (name === 'history') historyScreen();
  if (name === 'settings' && !app.contains(document.activeElement?.closest('form'))) settingsScreen();
  if (name === 'backup' && db.sync && !db.sync.error) backupScreen();
});
addEventListener('online', queueSync);
queueSync();

if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
render();
