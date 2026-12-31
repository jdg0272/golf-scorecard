import test from 'node:test';
import assert from 'node:assert/strict';

// Settings and rounds saved by the version before the Watch reminder.
const old = { rounds: [{ id: 'a', date: '2026-05-02', courseName: 'X', finished: true, updated: 5, holes: [{ n: 1, par: 4 }], players: [{ name: 'A', scores: [3], putts: [1] }] }],
  settings: { name: 'A', handicap: 12, unit: 'yd', updated: 10 } };
const kept = new Map(Object.entries(old).map(([k, v]) => [`golf-scorecard.${k}`, JSON.stringify(v)]));
globalThis.localStorage = { getItem: k => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, v) };
const { db, snapshot, absorb } = await import('../store.js');

test('loads data saved before the Watch reminder and turns it on', () => {
  assert.equal(db.rounds[0].players[0].scores[0], 3);
  assert.equal(db.settings.handicap, 12);
  assert.equal(db.settings.watch, true);
});

test('keeps the reminder choice in backups, and through older ones without it', () => {
  db.settings.watch = false;
  assert.equal(snapshot().player.watch, false);
  const { watch, ...player } = snapshot().player;
  absorb({ ...snapshot(), player: { ...player, handicap: 9, updated: 20 } });
  assert.equal(db.settings.handicap, 9);
  assert.equal(db.settings.watch, false);
  absorb({ ...snapshot(), player: { ...player, watch: true, updated: 30 } });
  assert.equal(db.settings.watch, true);
  assert.equal(db.rounds.length, 1);
});
