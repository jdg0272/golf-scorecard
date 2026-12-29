// Everything the player owns lives in this browser's localStorage.
const PREFIX = 'golf-scorecard.';

function load(key, fallback) {
  try { return JSON.parse(localStorage.getItem(PREFIX + key)) ?? fallback; }
  catch { return fallback; }
}

export const db = {
  rounds: load('rounds', []),
  courses: load('courses', {}),
  settings: { name: 'Me', handicap: 0, unit: 'yd', lastBackup: null, ...load('settings', {}) }
};

export function save(key) {
  try {
    localStorage.setItem(PREFIX + key, JSON.stringify(db[key]));
    return true;
  } catch {
    return false;
  }
}

export const findRound = id => db.rounds.find(r => r.id === id);
