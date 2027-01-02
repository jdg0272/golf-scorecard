// Pure logic: map data in, courses and scores out. No DOM or network here.

import { cleanWeather, cleanShots, atHour, teeHour, sky } from './caddie.js';

export const YARD = 1.09361; // yards per metre

export function metres(a, b) {
  const rad = Math.PI / 180;
  const dLat = (b[0] - a[0]) * rad;
  const dLon = (b[1] - a[1]) * rad;
  const s = Math.sin(dLat / 2) ** 2 +
    Math.cos(a[0] * rad) * Math.cos(b[0] * rad) * Math.sin(dLon / 2) ** 2;
  return 12742000 * Math.asin(Math.min(1, Math.sqrt(s)));
}

const lineYards = line =>
  Math.round(line.slice(1).reduce((sum, p, i) => sum + metres(line[i], p), 0) * YARD);

const toLine = geometry => (geometry || []).filter(Boolean).map(p => [p.lat, p.lon]);

// ---------- Overpass queries ----------

export const nearbyQuery = (lat, lon, radius) =>
  `[out:json][timeout:25];nwr["leisure"="golf_course"]["name"](around:${Math.round(radius)},${lat.toFixed(5)},${lon.toFixed(5)});out tags bb;`;

export function holesQuery(club) {
  const pad = 0.001;
  const b = club.bounds;
  const box = [b.minlat - pad, b.minlon - pad, b.maxlat + pad, b.maxlon + pad]
    .map(n => n.toFixed(5)).join(',');
  return `[out:json][timeout:25];${club.type}(${club.osmId});out geom;` +
    `way["golf"="hole"](${box})->.h;.h out tags geom;` +
    `rel(bw.h)["golf"="course"];out body;`;
}

export function parseNearby(data, lat, lon) {
  return data.elements.filter(e => e.bounds && e.tags?.name).map(e => {
    const b = e.bounds;
    const centre = [(b.minlat + b.maxlat) / 2, (b.minlon + b.maxlon) / 2];
    return {
      type: e.type, osmId: e.id, name: e.tags.name, bounds: b,
      place: e.tags['addr:city'] || e.tags['addr:town'] || e.tags['addr:village'] || '',
      metres: metres([lat, lon], centre)
    };
  }).sort((a, b) => a.metres - b.metres);
}

// ---------- Turning map elements into courses ----------

// Even-odd ray cast over loose segments, so multipolygon members need no stitching.
function insideTest(club) {
  const parts = club.type === 'relation'
    ? (club.members || []).filter(m => m.type === 'way').map(m => toLine(m.geometry))
    : [toLine(club.geometry)];
  const segments = parts.flatMap(p => p.slice(1).map((q, i) => [p[i], q]));
  return ([y, x]) => {
    let inside = false;
    for (const [[y1, x1], [y2, x2]] of segments) {
      if ((y1 > y) !== (y2 > y) && x < (x2 - x1) * (y - y1) / (y2 - y1) + x1) inside = !inside;
    }
    return inside;
  };
}

const int = v => {
  const n = parseInt(v, 10);
  return Number.isFinite(n) && n > 0 ? n : null;
};

export const guessPar = yards => !yards ? 4 : yards <= 245 ? 3 : yards <= 475 ? 4 : 5;

// Several courses can share a club with no course names on the holes. Walk each
// one green to nearest next tee, so hole 5 follows the hole 4 it really adjoins.
function splitDuplicates(holes) {
  const left = [...holes].sort((a, b) => a.n - b.n);
  const chains = [];
  while (left.length) {
    const chain = [left.shift()];
    const numbers = [...new Set(left.map(h => h.n))].filter(n => n > chain[0].n);
    for (const n of numbers) {
      const green = chain.at(-1).line.at(-1);
      const next = left.filter(h => h.n === n)
        .sort((a, b) => metres(green, a.line[0]) - metres(green, b.line[0]))[0];
      chain.push(next);
      left.splice(left.indexOf(next), 1);
    }
    chains.push(chain);
  }
  return chains;
}

// Distances printed on the card are only used when every hole has one, so a
// round never mixes card and measured figures.
function buildTees(holes) {
  const measured = holes.map(h => h.line ? lineYards(h.line) : null);
  const keys = [...new Set(holes.flatMap(h =>
    Object.keys(h.tags || {}).filter(k => k === 'dist' || k.startsWith('dist:'))))];
  const tees = [];
  for (const key of keys) {
    const values = holes.map(h => int(h.tags?.[key]));
    if (values.some(v => !v)) continue;
    // The tag has no stated unit: pick whichever sits closer to the drawn line.
    const total = values.reduce((a, b) => a + b, 0);
    const drawn = measured.reduce((a, b) => a + b, 0);
    const inMetres = Math.abs(total * YARD - drawn) < Math.abs(total - drawn);
    const colour = key.split(':')[1];
    tees.push({
      name: colour ? colour[0].toUpperCase() + colour.slice(1) + ' tees' : 'Card distances',
      yds: values.map(v => inMetres ? Math.round(v * YARD) : v)
    });
  }
  tees.push({ name: 'Measured from map', yds: measured });
  return tees;
}

export function blankCourse(id, name, count = 18) {
  return {
    id, name, listedPar: null, mapped: 0,
    holes: Array.from({ length: count }, (_, i) =>
      ({ n: i + 1, par: 4, guess: true, si: null, name: '', line: null })),
    tees: [{ name: 'Your distances', yds: Array(count).fill(null) }]
  };
}

function buildCourse(id, name, raw, clubTags) {
  const top = Math.max(...raw.map(h => h.n));
  const count = top <= 9 ? 9 : top <= 18 ? 18 : top;
  const all = Array.from({ length: count }, (_, i) =>
    raw.find(h => h.n === i + 1) || { n: i + 1, tags: {}, line: null });
  return {
    id, name, listedPar: int(clubTags['golf:par']), mapped: raw.length,
    holes: all.map(h => {
      const par = int(h.tags.par);
      return {
        n: h.n, par: par || guessPar(h.line && lineYards(h.line)), guess: !par,
        si: int(h.tags.handicap), name: h.tags.name || '', line: h.line
      };
    }),
    tees: buildTees(all)
  };
}

export function parseCourses(data, club) {
  const id = `${club.type}/${club.osmId}`;
  const outline = data.elements.find(e => e.type === club.type && e.id === club.osmId) || {};
  const tags = outline.tags || {};
  const inside = insideTest(outline);

  const relationName = new Map();
  for (const e of data.elements) {
    if (e.type === 'relation' && e.tags?.golf === 'course') {
      for (const m of e.members || []) relationName.set(m.ref, e.tags.name || '');
    }
  }

  const groups = new Map();
  for (const e of data.elements) {
    if (e.type !== 'way' || e.tags?.golf !== 'hole') continue;
    const line = toLine(e.geometry);
    if (line.length < 2 || !line.some(inside)) continue;
    const group = e.tags['golf:course:name'] || e.tags['course:name'] || relationName.get(e.id) || '';
    // "1;10" marks a fairway played twice.
    for (const ref of String(e.tags.ref || '').split(/[;,/]/)) {
      const n = int(ref);
      if (!n || n > 36) continue;
      if (!groups.has(group)) groups.set(group, []);
      groups.get(group).push({ n, tags: e.tags, line });
    }
  }

  let sets = [...groups].flatMap(([name, holes]) => {
    const chains = splitDuplicates(holes);
    return chains.map((chain, i) => ({
      name: chains.length > 1 ? `${name || 'Course'} ${i + 1}` : name, holes: chain
    }));
  });
  if (sets.some(s => s.holes.length >= 6)) sets = sets.filter(s => s.holes.length >= 3);

  if (!sets.length) {
    const nine = tags['golf:course'] === '9_hole' || /\b9 hole/i.test(tags.description || '');
    return [blankCourse(id, club.name, nine ? 9 : 18)];
  }
  const only = sets.length === 1;
  return sets.map((s, i) => buildCourse(
    only ? id : `${id}/${s.name || i}`,
    only ? club.name : `${club.name}, ${s.name || 'unnamed course'}`,
    s.holes, only ? tags : {}));
}

// ---------- Rounds ----------

export const LAYOUTS = {
  all: { label: n => `All ${n} holes`, pick: h => h },
  front: { label: () => 'Front 9', pick: h => h.slice(0, 9) },
  back: { label: () => 'Back 9', pick: h => h.slice(9, 18) },
  twice: { label: () => '18, twice round', pick: h => [...h, ...h] }
};

export const layoutsFor = count =>
  count === 18 ? ['all', 'front', 'back'] : count === 9 ? ['all', 'twice'] : ['all'];

export function roundHoles(course, teeIndex, layout) {
  const yds = (course.tees[teeIndex] || course.tees[0]).yds;
  const base = course.holes.map((h, k) =>
    ({ n: h.n, k, par: h.par, si: h.si, yds: yds[k], name: h.name }));
  const short = base.length === 9 && base.every(h => h.si && h.si <= 9);
  return LAYOUTS[layout].pick(base).map((h, i) => ({
    ...h,
    n: layout === 'twice' ? i + 1 : h.n,
    // A 1-9 stroke index becomes odd numbers first time round and even the second.
    si: short ? h.si * 2 - (i < 9 ? 1 : 0) : h.si
  }));
}

// Handicap is always the 18-hole figure.
export const shotsOn = (handicap, si) =>
  handicap > 0 && si ? Math.floor(handicap / 18) + (si <= handicap % 18 ? 1 : 0) : 0;

export const hasStrokeIndex = holes => holes.every(h => h.si);

export function totals(round, player, from = 0, to = round.holes.length) {
  const t = { strokes: 0, par: 0, played: 0, putts: 0, points: 0 };
  for (let i = from; i < to; i++) {
    const s = player.scores[i];
    if (!s) continue;
    const h = round.holes[i];
    t.strokes += s;
    t.par += h.par;
    t.played++;
    t.putts += player.putts?.[i] || 0;
    t.points += Math.max(0, 2 + h.par + shotsOn(player.handicap, h.si) - s);
  }
  t.toPar = t.strokes - t.par;
  return t;
}

export const signed = n => n === 0 ? 'E' : n > 0 ? `+${n}` : `−${-n}`;

const OVER = ['Par', 'Bogey', 'Double bogey', 'Triple bogey', 'Quadruple bogey'];
const UNDER = ['Par', 'Birdie', 'Eagle', 'Albatross', 'Condor'];

// What golfers call a score on a hole. Anything past the usual names is given as a number over par.
export function scoreName(score, par) {
  if (!score) return '';
  if (score === 1) return 'Hole in one';
  const d = score - par;
  return d < 0 ? UNDER[-d] || `${-d} under par` : OVER[d] || `${d} over par`;
}

// How many of each score a player has made, best first.
export function counts(round, player) {
  const count = { one: 0, albatross: 0, eagle: 0, birdie: 0, par: 0, bogey: 0, double: 0, worse: 0 };
  round.holes.forEach((h, i) => {
    const s = player.scores[i], d = s - h.par;
    if (!s) return;
    count[s === 1 ? 'one' : d <= -3 ? 'albatross' : d === -2 ? 'eagle' : d === -1 ? 'birdie'
      : d === 0 ? 'par' : d === 1 ? 'bogey' : d === 2 ? 'double' : 'worse']++;
  });
  return count;
}

// The same in words, such as "2 birdies, 1 par".
export function tally(round, player) {
  const names = {
    one: ['hole in one', 'holes in one'], albatross: ['albatross or better', 'albatrosses or better'],
    eagle: ['eagle', 'eagles'], birdie: ['birdie', 'birdies'], par: ['par', 'pars'], bogey: ['bogey', 'bogeys'],
    double: ['double bogey', 'double bogeys'], worse: ['triple bogey or worse', 'triple bogeys or worse']
  };
  return Object.entries(counts(round, player)).filter(([, n]) => n).map(([k, n]) => `${n} ${names[k][n > 1 ? 1 : 0]}`).join(', ');
}

// Everyone you have played with, most recent first, with the handicap they last had.
export function partners(rounds, me) {
  const key = name => name.trim().toLowerCase();
  const found = new Map();
  const newest = [...rounds].sort((a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id));
  for (const r of newest) {
    for (const { name, handicap } of r.players.slice(1)) {
      const k = key(name);
      if (k && k !== key(me) && !found.has(k)) found.set(k, { name: name.trim(), handicap: handicap || 0 });
    }
  }
  return [...found.values()];
}

// Remind on the day of play only, until the player says it is done.
export const needsWatch = (round, settings, day) =>
  settings.watch !== false && !round.finished && !round.watchDone && round.date === day;

export function summarise(rounds) {
  const out = [];
  for (const count of [18, 9]) {
    const done = rounds
      .filter(r => r.holes.length === count)
      .map(r => totals(r, r.players[0]))
      .filter(t => t.played === count);
    if (!done.length) continue;
    const best = done.reduce((a, b) => b.toPar < a.toPar ? b : a);
    out.push({
      count, rounds: done.length, best: best.strokes, bestToPar: best.toPar,
      average: done.reduce((a, t) => a + t.strokes, 0) / done.length
    });
  }
  return out;
}

export function toCsv(rounds) {
  const cell = v => {
    let s = String(v ?? '');
    if (/^[=+\-@\t]/.test(s) && !/^-?\d+$/.test(s)) s = `'${s}`;
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const rows = [['Date', 'Course', 'Player', 'Hole', 'Par', 'Yards', 'Stroke index', 'Score', 'Putts', 'Tee off', 'Temp C', 'Wind mph', 'Weather']];
  for (const r of rounds) {
    const w = r.teeTime ? atHour(r.weather, teeHour(r.teeTime)) : null;
    for (const p of r.players) r.holes.forEach((h, i) => rows.push([r.date, r.courseName, p.name, h.n, h.par,
      h.yds, h.si, p.scores[i], p.putts?.[i], r.teeTime, w?.temp, w?.wind, w && sky(w.code)]));
  }
  return rows.map(r => r.map(cell).join(',')).join('\r\n');
}

// Backups come from a file, so rebuild each round field by field.
export function cleanRound(r) {
  if (!r || !Array.isArray(r.holes) || !r.holes.length || r.holes.length > 36 ||
      !Array.isArray(r.players) || !r.players.length ||
      !/^\d{4}-\d{2}-\d{2}$/.test(r.date)) return null;
  const num = v => Number.isInteger(v) && v >= 0 && v < 2000 ? v : null;
  const list = a => r.holes.map((_, i) => num(a?.[i]) || null);
  return {
    id: String(r.id).replace(/[^\w-]/g, '').slice(0, 40), date: r.date,
    courseId: String(r.courseId ?? ''), courseName: String(r.courseName ?? 'Course').slice(0, 120),
    tee: String(r.tee ?? '').slice(0, 60), finished: r.finished === true,
    advice: r.advice !== false, teeTime: /^\d{2}:\d{2}$/.test(r.teeTime) ? r.teeTime : null, weather: cleanWeather(r.weather),
    shots: cleanShots(r.shots), updated: Number.isFinite(r.updated) ? r.updated : 0,
    holes: r.holes.map((h, i) => ({
      n: num(h.n) || i + 1, k: num(h.k) ?? i, par: num(h.par) || 4,
      si: num(h.si) || null, yds: num(h.yds) || null, name: String(h.name ?? '').slice(0, 80)
    })),
    players: r.players.slice(0, 4).map(p => ({
      name: String(p.name ?? 'Player').slice(0, 40), handicap: num(p.handicap) || 0,
      scores: list(p.scores), putts: list(p.putts)
    }))
  };
}

export function cleanCourse(c) {
  if (!c || !Array.isArray(c.holes) || !c.holes.length || c.holes.length > 36 || !Array.isArray(c.tees) || !c.tees.length) return null;
  const num = (v, low, high) => Number.isFinite(v) && v >= low && v <= high ? v : null;
  const spot = p => Array.isArray(p) && num(p[0], -90, 90) != null && num(p[1], -180, 180) != null ? [p[0], p[1]] : null;
  const path = l => Array.isArray(l) && l.length > 1 && l.length < 100 && l.every(spot) ? l.map(spot) : null;
  return {
    id: String(c.id).slice(0, 200), name: String(c.name ?? 'Course').slice(0, 120), at: spot(c.at),
    listedPar: num(c.listedPar, 1, 300), mapped: num(c.mapped, 0, 36) || 0, checked: c.checked === true,
    updated: num(c.updated, 0, 1e14) || 0, lastTee: num(c.lastTee, 0, 20) || 0,
    holes: c.holes.map((h, i) => ({
      n: num(h?.n, 1, 36) || i + 1, par: num(h?.par, 2, 7) || 4, guess: h?.guess === true,
      si: num(h?.si, 1, 36), name: String(h?.name ?? '').slice(0, 80), line: path(h?.line)
    })),
    tees: c.tees.slice(0, 20).map(t => ({
      name: String(t?.name ?? 'Tees').slice(0, 60), yds: c.holes.map((_, i) => num(t?.yds?.[i], 1, 2000))
    }))
  };
}

// The copy changed most recently wins; deleted ids never come back.
export function mergeById(mine, theirs, deleted) {
  const all = new Map(mine.map(r => [r.id, r]));
  for (const r of theirs) {
    const old = all.get(r.id);
    if (!old || (r.updated || 0) > (old.updated || 0)) all.set(r.id, r);
  }
  for (const id of deleted) all.delete(id);
  return [...all.values()];
}
