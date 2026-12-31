// Everything the player owns lives in this browser's localStorage.
import { defaultBag, cleanBag } from './caddie.js';
import { cleanRound, cleanCourse, mergeById } from './core.js';

const PREFIX = 'golf-scorecard.';

function load(key, fallback) {
  try { return JSON.parse(localStorage.getItem(PREFIX + key)) ?? fallback; }
  catch { return fallback; }
}

export const db = {
  rounds: load('rounds', []),
  courses: load('courses', {}),
  deleted: load('deleted', []),
  sync: load('sync', null), // the access key stays on this phone and out of every backup
  settings: { name: 'Me', handicap: 0, unit: 'yd', lastBackup: null, bag: defaultBag(), ownBag: false, learn: true, watch: true, ...load('settings', {}) }
};

// Clubs set before backups existed still count as a change worth keeping.
if (db.settings.ownBag && !db.settings.updated) db.settings.updated = 1;

export function save(key) {
  try {
    localStorage.setItem(PREFIX + key, JSON.stringify(db[key]));
    return true;
  } catch {
    return false;
  }
}

export const findRound = id => db.rounds.find(r => r.id === id);

const byId = (a, b) => a.id < b.id ? -1 : 1;

// Finished rounds, your clubs, and courses you set up or corrected.
export function snapshot() {
  const { name, handicap, unit, bag, ownBag, learn, watch, updated = 0 } = db.settings;
  return {
    app: 'golf-scorecard', version: 2,
    rounds: db.rounds.filter(r => r.finished).map(cleanRound).filter(Boolean).sort(byId),
    deleted: [...db.deleted].sort(),
    courses: Object.values(db.courses).filter(c => c.checked || c.id.startsWith('own-')).map(cleanCourse).filter(Boolean).sort(byId),
    player: { name, handicap, unit, bag, ownBag, learn, watch, updated }
  };
}

// Merges a backup in; the newer copy of anything wins. Returns how many rounds were new.
export function absorb(data, { bringBack = false } = {}) {
  if (data?.app !== 'golf-scorecard' || !Array.isArray(data.rounds)) throw new Error('Not a Golf Scorecard backup.');
  const theirs = data.rounds.map(cleanRound).filter(r => r?.id);
  if (bringBack) db.deleted = db.deleted.filter(id => !theirs.some(r => r.id === id));
  else db.deleted = [...new Set([...db.deleted, ...(Array.isArray(data.deleted) ? data.deleted : []).map(String)])];
  const had = new Set(db.rounds.map(r => r.id));
  db.rounds = mergeById(db.rounds, theirs, db.deleted);
  const added = db.rounds.filter(r => !had.has(r.id)).length;

  for (const c of (Array.isArray(data.courses) ? data.courses : []).map(cleanCourse).filter(Boolean)) {
    const mine = db.courses[c.id];
    if (!mine || (c.updated || 0) > (mine.updated || 0)) db.courses[c.id] = c;
  }
  const p = data.player;
  if (p && Number.isFinite(p.updated) && p.updated > (db.settings.updated || 0)) {
    Object.assign(db.settings, {
      name: String(p.name || 'Me').slice(0, 40), handicap: Math.min(54, Math.max(0, Math.round(+p.handicap) || 0)),
      unit: p.unit === 'm' ? 'm' : 'yd', bag: cleanBag(p.bag), ownBag: p.ownBag === true, learn: p.learn !== false,
      // Backups made before the reminder existed leave this phone's choice alone.
      watch: typeof p.watch === 'boolean' ? p.watch : db.settings.watch, updated: p.updated
    });
  }
  ['rounds', 'courses', 'deleted', 'settings'].forEach(save);
  return added;
}
