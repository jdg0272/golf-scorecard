import * as core from './core.js';
import { db, save, findRound } from './store.js';
import * as caddie from './caddie.js';
import { coursesNear, loadCourses, findPlace, whereAmI, loadWeather } from './api.js';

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
  const s = db.settings;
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
      ${[1, 2, 3].map(i => `<div class="pair"><input name="p${i}" maxlength="40" placeholder="Player ${i + 1} (optional)" aria-label="Player ${i + 1} name">
      <input name="h${i}" type="number" inputmode="numeric" min="0" max="54" placeholder="Hcp" aria-label="Player ${i + 1} handicap"></div>`).join('')}
    </section>
    <button class="main">Start round</button>
    <section><h2>Holes</h2>${holeTable(c, tee)}
      <div class="links"><a class="plain" href="#/edit/${enc(id)}">Edit course</a>
      <button type="button" class="plain danger" data-act="drop" data-id="${esc(id)}">Remove course</button></div></section>
  </form>`;
  showForecast();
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

function holeMap(line, here) {
  if (!line) return '<div></div>';
  const [tee, green] = [line[0], line.at(-1)];
  const kx = Math.cos(tee[0] * Math.PI / 180) * 111195, ky = 111195;
  const flat = ([lat, lon]) => [(lon - tee[1]) * kx, (lat - tee[0]) * ky];
  const [gx, gy] = flat(green);
  const angle = Math.atan2(gx, gy);
  // Turn the hole so you always play up the screen.
  const turn = p => {
    const [x, y] = flat(p);
    return [x * Math.cos(angle) - y * Math.sin(angle), -(x * Math.sin(angle) + y * Math.cos(angle))];
  };
  const pts = line.map(turn);
  const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
  const scale = Math.min(230 / (Math.max(...ys) - Math.min(...ys) || 1), 100 / (Math.max(...xs) - Math.min(...xs) || 1));
  const cx = (Math.max(...xs) + Math.min(...xs)) / 2, bottom = Math.max(...ys);
  const place = p => [80 + (p[0] - cx) * scale, 290 - (bottom - p[1]) * scale];
  const at = pts.map(place);
  const path = 'M' + at.map(p => p.map(n => n.toFixed(1)).join(' ')).join('L');
  const [fx, fy] = at.at(-1);
  let you = '';
  if (here) {
    const [x, y] = place(turn(here));
    if (x > 0 && x < 160 && y > 0 && y < 320) you = `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="7" fill="#fff" stroke="#10231C" stroke-width="3"/>`;
  }
  return `<svg class="map" viewBox="0 0 160 320" role="img" aria-label="Shape of the hole from tee to green">
    <path d="${path}" fill="none" stroke="#0A3A2C" stroke-width="62" stroke-linecap="round" stroke-linejoin="round"/>
    <path d="${path}" fill="none" stroke="#4E9F6B" stroke-width="34" stroke-linecap="round" stroke-linejoin="round"/>
    <circle cx="${fx}" cy="${fy}" r="21" fill="#8CCB9B"/>
    <rect x="${at[0][0] - 8}" y="${at[0][1] - 5}" width="16" height="10" rx="2" fill="#fff"/>
    <path d="M${fx} ${fy}v-38" stroke="#fff" stroke-width="3"/><path d="M${fx} ${fy - 38}l24 8-24 8z" fill="#FFD23F"/>${you}</svg>`;
}

// Works out where the next shot is from: your GPS position when you are on the hole, otherwise the tee.
function advice(r, h, line) {
  const hour = r.date === today() && !r.finished ? new Date().getHours() : caddie.teeHour(r.teeTime);
  const weather = caddie.atHour(r.weather, hour) || caddie.atHour(r.weather, caddie.teeHour(r.teeTime));
  let yards = h.yds, fromTee = true, direction = null, finish = null;
  if (line) {
    const green = line.at(-1);
    direction = caddie.bearing(line[0], line[1]);
    finish = caddie.bearing(line.at(-2), green);
    if (gps && gps.accuracy <= 50) {
      const toGreen = core.metres(gps.at, green) * core.YARD;
      const toTee = core.metres(gps.at, line[0]) * core.YARD;
      const length = core.metres(line[0], green) * core.YARD;
      if (toTee > 45 && toGreen < length + 30) {
        yards = Math.round(toGreen);
        fromTee = false;
        direction = caddie.bearing(gps.at, green);
      }
    }
  }
  const pick = caddie.chooseClub({ yards, direction, finish, weather, bag: db.settings.bag, fromTee });
  return { pick, weather, direction, fromTee, yards };
}

function adviceHtml(r, h, line) {
  const { pick, weather, direction, fromTee, yards } = advice(r, h, line);
  if (r.advice === false) return weather ? `<p>${esc(weatherLine(weather))}</p>` : '';
  const title = pick ? pick.clubs.map((c, i, all) => i ? `${i === all.length - 1 ? ', then ' : ', '}${c.toLowerCase()}` : c).join('')
    : h.yds ? 'Add your clubs to get a suggestion' : 'Add this hole\'s distance to get a club';
  const why = pick ? [
    `${fromTee ? 'From the tee' : 'From here'}${weather && Math.abs(pick.plays - yards) >= 3 ? `, plays ${dist(pick.plays)} ${unit()}` : ''}`,
    caddie.windText(direction, weather)].filter(Boolean).join(', ') + '.' + (pick.left ? ` Leaves about ${dist(pick.left)} ${unit()}.` : '') : '';
  return `<p class="club">${esc(title)}</p>${why ? `<p>${esc(why)}</p>` : ''}
    ${weather ? `<p class="quiet">${weather.temp}°C, ${esc(caddie.sky(weather.code).toLowerCase())}</p>` : ''}
    ${db.settings.ownBag ? '' : '<p><a href="#/clubs">Set your own club distances</a></p>'}`;
}

const lineFor = (r, h) => db.courses[r.courseId]?.holes[h.k]?.line || null;

function gpsText(line) {
  if (!line) return '';
  if (!gps) return watch == null ? '' : 'Getting your distance…';
  const m = core.metres(gps.at, line.at(-1));
  if (m > 1500) return '';
  return `${dist(m * core.YARD)} ${unit()} to the green${gps.accuracy > 25 ? ' (weak signal)' : ''}`;
}

function roundScreen(id, number) {
  const r = findRound(id);
  if (!r) return go('#/');
  const i = Math.min(Math.max(1, +number || 1), r.holes.length) - 1;
  const h = r.holes[i], line = lineFor(r, h), last = i === r.holes.length - 1;
  const stableford = core.hasStrokeIndex(r.holes);
  const you = r.players[0];
  app.innerHTML = `
  <section class="hole">
    <nav><a href="#/">Home</a><a href="#/card/${r.id}">Scorecard</a></nav>
    <div class="facts"><h1>Hole ${h.n}</h1>
      ${h.name ? `<p class="name">${esc(h.name.replace(/^\d+\s+/, ''))}</p>` : ''}
      <p class="dist">${dist(h.yds) ?? '–'} <small>${unit()}</small></p>
      <p class="par">Par ${h.par}${h.si ? `, index ${h.si}` : ''}</p>
      <p class="gps">${gpsText(line)}</p></div>
    <div id="map">${holeMap(line, gps?.at)}</div>
  </section>
  <section class="advice" aria-label="Club suggestion">${adviceHtml(r, h, line)}</section>
  <section class="scores">
    ${r.players.map((p, k) => {
      const t = core.totals(r, p), shots = core.shotsOn(p.handicap, h.si);
      const info = [t.played ? core.signed(t.toPar) : '', p.handicap && stableford && t.played ? `${t.points} pts` : '',
        shots ? `${shots} shot${shots > 1 ? 's' : ''} here` : ''].filter(Boolean).join(', ');
      return stepper(p.name, info, p.scores[i], 'score', k, 'score');
    }).join('')}
    ${stepper('Putts', r.players.length > 1 ? you.name : '', you.putts[i], 'putts', 0, 'putts')}
  </section>
  <div class="turn">
    ${i ? `<a class="prev" href="#/round/${r.id}/${i}">Hole ${r.holes[i - 1].n}</a>` : '<span></span>'}
    ${last ? `<button class="main" data-act="finish" data-id="${r.id}">${r.finished ? 'Save round' : 'Finish round'}</button>`
      : `<a class="main" href="#/round/${r.id}/${i + 2}">Hole ${r.holes[i + 1].n}</a>`}
  </div>`;
  startGps();
  keepWeather(r);
}

const stepper = (label, info, value, what, k, cls) => `
  <div class="row ${cls}"><strong>${esc(label)}${info ? `<small>${esc(info)}</small>` : ''}</strong>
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
  store('rounds');
  roundScreen(id, number);
  app.querySelector(`[data-what="${what}"][data-k="${k}"][data-by="${by}"]`)?.focus({ preventScroll: true });
}

function startGps() {
  if (watch != null || !navigator.geolocation || document.hidden) return;
  watch = navigator.geolocation.watchPosition(p => {
    gps = { at: [p.coords.latitude, p.coords.longitude], accuracy: p.coords.accuracy };
    refreshGps();
  }, () => { stopGps(); refreshGps(); }, { enableHighAccuracy: true, maximumAge: 5000 });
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
  const h = r.holes[Math.min(Math.max(1, +number || 1), r.holes.length) - 1], line = lineFor(r, h);
  app.querySelector('.advice').innerHTML = adviceHtml(r, h, line);
  app.querySelector('.gps').textContent = gpsText(line);
  document.getElementById('map').innerHTML = holeMap(line, gps?.at);
}

// ---------- Scorecard ----------

function mark(score, par) {
  if (!score) return '–';
  const d = score - par;
  const cls = d <= -2 ? 'eagle' : d === -1 ? 'birdie' : d === 1 ? 'bogey' : d >= 2 ? 'double' : '';
  return `<span class="mark ${cls}">${score}</span>`;
}

function cardScreen(id) {
  const r = findRound(id);
  if (!r) return go('#/');
  const stableford = core.hasStrokeIndex(r.holes) && r.players.some(p => p.handicap);
  const n = r.holes.length;
  const sum = (label, from, to) => {
    const yds = r.holes.slice(from, to).map(h => h.yds);
    return `<tr class="sum"><td>${label}</td><td>${sumPar(r.holes.slice(from, to))}</td><td>${yds.every(Boolean) ? dist(yds.reduce((a, b) => a + b, 0)) : ''}</td>
    ${r.players.map(p => `<td>${core.totals(r, p, from, to).strokes || '–'}</td>`).join('')}</tr>`;
  };
  const rows = (from, to) => r.holes.slice(from, to).map((h, j) => `<tr><td><a href="#/round/${r.id}/${from + j + 1}">${h.n}</a></td><td>${h.par}</td><td>${dist(h.yds) ?? ''}</td>
    ${r.players.map(p => `<td>${mark(p.scores[from + j], h.par)}</td>`).join('')}</tr>`).join('');
  const putts = core.totals(r, r.players[0]).putts;
  const teeWeather = r.teeTime && caddie.atHour(r.weather, caddie.teeHour(r.teeTime));
  app.innerHTML = `
  <header class="top"><nav><a href="#/${r.finished ? 'history' : ''}">Back</a><a href="#/round/${r.id}/${nextHole(r)}">${r.finished ? 'Edit scores' : 'Keep scoring'}</a></nav>
    <h1>${esc(r.courseName)}</h1><p class="quiet">${niceDate(r.date)}</p></header>
  <div class="body">
    ${teeWeather ? weatherPanel(teeWeather, r.teeTime) : ''}
    <ul class="list">${r.players.map(p => {
      const t = core.totals(r, p);
      return `<li><a href="#/card/${r.id}"><span><strong>${esc(p.name)}</strong><span class="quiet">${
        [p.handicap ? `Handicap ${p.handicap}` : '', stableford && p.handicap ? `${t.points} points` : '', t.played < n ? `${t.played} of ${n} holes` : ''].filter(Boolean).join(', ')}</span></span>
        <span class="num">${t.strokes || '–'}<small>${t.played ? core.signed(t.toPar) : ''}</small></span></a></li>`;
    }).join('')}</ul>
    <div class="scroll"><table><thead><tr><th>Hole</th><th>Par</th><th>${metric() ? 'Metres' : 'Yards'}</th>${r.players.map(p => `<th>${esc(p.name.split(' ')[0].slice(0, 9))}</th>`).join('')}</tr></thead>
    <tbody>${n === 18 ? rows(0, 9) + sum('Out', 0, 9) + rows(9, 18) + sum('In', 9, 18) : rows(0, n)}${sum('Total', 0, n)}</tbody></table></div>
    <p class="quiet">Circles are under par, squares are over.${putts ? ` Putts: ${putts}.` : ''}</p>
    <div class="links">${r.finished ? '' : `<button class="plain" data-act="finish" data-id="${r.id}">Finish round</button>`}
    <button class="plain danger" data-act="delete" data-id="${r.id}">Delete round</button></div>
  </div>`;
  if (!r.weather) keepWeather(r);
}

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
    <div class="links"><a class="plain" href="#/settings">Back up or restore rounds</a></div>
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
      <button class="main">Save settings</button>
    </form>
    <section><h2>Your clubs</h2><p class="quiet">Suggestions on each hole use how far you hit each club.</p>
      <div class="links"><a class="plain" href="#/clubs">${s.ownBag ? 'Edit your clubs' : 'Set your clubs'}</a></div></section>
    <section><h2>Your rounds</h2>
      <p class="quiet">Rounds are saved on this phone only. Clearing your browser data deletes them, so export a backup now and then. ${s.lastBackup ? `Last export: ${niceDate(s.lastBackup)}.` : 'You have not exported one yet.'}</p>
      <div class="links"><button class="plain" data-act="backup">Export backup</button>
      <button class="plain" data-act="csv">Export for a spreadsheet</button>
      <button class="plain" data-act="pick">Restore a backup</button></div>
      <input type="file" id="file" accept=".json,application/json" hidden></section>
  </div>`;
}

function clubsScreen() {
  const { bag, ownBag } = db.settings;
  app.innerHTML = `
  <header class="top"><nav><button type="button" data-act="back">Back</button></nav><h1>Your clubs</h1>
  <p class="quiet">${ownBag ? 'Leave a club blank if you do not carry it.' : 'These are typical for a 15 handicap. Change them to your own.'}</p></header>
  <form class="body" data-form="clubs">
    <section><h2>Quick start</h2><p class="quiet">Enter how far you hit a 7 iron and the rest are estimated from it.</p>
      <div class="search"><input id="seven" type="number" inputmode="numeric" min="50" max="230" aria-label="7 iron distance in ${metric() ? 'metres' : 'yards'}" placeholder="7 iron, ${metric() ? 'metres' : 'yards'}">
      <button type="button" data-act="scale">Fill in</button></div></section>
    <section><h2>Distances in ${metric() ? 'metres' : 'yards'}</h2><p class="quiet">Use a normal shot on a calm, mild day. Leave a club blank if you do not carry it.</p>
    <div class="bag">${caddie.CLUBS.map(([name], i) => `<label>${name}<input name="c${i}" type="number" inputmode="numeric" min="20" max="400" value="${dist(bag[name]) ?? ''}"></label>`).join('')}</div></section>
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
    const data = JSON.parse(await file.text());
    if (data.app !== 'golf-scorecard' || !Array.isArray(data.rounds)) throw 0;
    const fresh = data.rounds.map(core.cleanRound).filter(r => r?.id && !findRound(r.id));
    db.rounds.push(...fresh);
    store('rounds');
    toast(fresh.length ? `Restored ${fresh.length} round${fresh.length > 1 ? 's' : ''}` : 'Every round in that file is already here');
  } catch { toast('That file is not a Golf Scorecard backup. Pick the .json file you exported.'); }
}

// ---------- Events ----------

const actions = {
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
  step,
  finish: d => {
    const r = findRound(d.id), t = core.totals(r, r.players[0]);
    if (!t.played) return toast('Enter at least one score first');
    if (!r.finished && t.played < r.holes.length &&
      !confirm(`You have scored ${t.played} of ${r.holes.length} holes. Finish anyway?`)) return;
    r.finished = true;
    // The hourly forecast has done its job; keep only tee off.
    const tee = r.teeTime && caddie.atHour(r.weather, caddie.teeHour(r.teeTime));
    if (tee) r.weather = [tee];
    store('rounds');
    toast('Round saved');
    go(`#/card/${r.id}`);
    if (location.hash === `#/card/${r.id}`) render();
  },
  delete: d => {
    if (!confirm('Delete this round? This cannot be undone.')) return;
    db.rounds = db.rounds.filter(r => r.id !== d.id);
    store('rounds');
    go('#/history');
  },
  drop: d => {
    if (!confirm('Remove this course and any edits to it? Your past rounds stay.')) return;
    delete db.courses[d.id];
    store('courses');
    go('#/');
  },
  backup: () => {
    download(`golf-rounds-${today()}.json`, JSON.stringify({ app: 'golf-scorecard', version: 1, rounds: db.rounds }), 'application/json');
    db.settings.lastBackup = today();
    store('settings');
    settingsScreen();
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
    Object.assign(db.settings, { name: players[0].name, handicap: players[0].handicap });
    ['rounds', 'courses', 'settings'].forEach(store);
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
    store('courses');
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
    Object.assign(db.settings, { bag, ownBag: true });
    store('settings');
    toast('Clubs saved');
    actions.back();
  },
  settings: f => {
    Object.assign(db.settings, { name: f.get('name').trim() || 'Me', handicap: handicapOf(f.get('handicap')), unit: f.get('unit') });
    store('settings');
    toast('Settings saved');
    settingsScreen();
  }
};

app.addEventListener('click', e => {
  const el = e.target.closest('button[data-act]');
  if (el) actions[el.dataset.act]?.(el.dataset);
});
app.addEventListener('submit', e => {
  e.preventDefault();
  forms[e.target.dataset.form]?.(new FormData(e.target), e.target);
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
  ({ course: courseScreen, edit: editCourse, round: roundScreen, card: cardScreen, history: historyScreen, settings: settingsScreen, clubs: clubsScreen }[name] || home)(a, b);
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

if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
render();
