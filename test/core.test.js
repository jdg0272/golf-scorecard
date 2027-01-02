import test from 'node:test';
import assert from 'node:assert/strict';
import * as core from '../core.js';

const pt = (lat, lon) => ({ lat, lon });
const box = (a, b, c, d) => [pt(a, b), pt(a, d), pt(c, d), pt(c, b), pt(a, b)];
let nextId = 100;
const hole = (tags, from, to) => ({ type: 'way', id: nextId++, tags: { golf: 'hole', ...tags }, geometry: [pt(...from), pt(...to)] });
const club = { type: 'way', osmId: 1, name: 'Test GC' };
const outline = (tags = {}) => ({ type: 'way', id: 1, tags, geometry: box(0, 0, 0.1, 0.1) });
const nine = (tags, lon) => Array.from({ length: 9 }, (_, i) =>
  hole({ ref: String(i + 1), par: '4', ...tags }, [0.01 + i * 0.004, lon], [0.013 + i * 0.004, lon]));

test('ignores holes that belong to the club next door', () => {
  const [c, ...rest] = core.parseCourses({ elements: [outline(), ...nine({}, 0.05), ...nine({}, 0.2)] }, club);
  assert.equal(rest.length, 0);
  assert.equal(c.mapped, 9);
  assert.equal(c.id, 'way/1');
});

test('separates named courses at one club', () => {
  const cs = core.parseCourses({ elements: [outline(), ...nine({ 'golf:course:name': 'Old' }, 0.02), ...nine({ 'course:name': 'New' }, 0.08)] }, club);
  assert.deepEqual(cs.map(c => c.name), ['Test GC, Old', 'Test GC, New']);
});

test('separates unnamed courses by walking green to tee', () => {
  const west = nine({ par: '3' }, 0.02), east = nine({ par: '5' }, 0.08);
  const mixed = west.flatMap((h, i) => i % 2 ? [h, east[i]] : [east[i], h]);
  const cs = core.parseCourses({ elements: [outline(), ...mixed] }, club);
  assert.equal(cs.length, 2);
  for (const c of cs) assert.equal(new Set(c.holes.map(h => h.par)).size, 1);
});

test('fills gaps and flags estimated pars', () => {
  const [c] = core.parseCourses({ elements: [outline(), ...nine({}, 0.05).slice(0, 8)] }, club);
  assert.equal(c.holes.length, 9);
  assert.equal(c.holes[8].guess, true);
  assert.equal(c.holes[0].guess, false);
});

test('gives a blank card when no holes are mapped', () => {
  assert.equal(core.parseCourses({ elements: [outline({ 'golf:course': '9_hole' })] }, club)[0].holes.length, 9);
  assert.equal(core.parseCourses({ elements: [outline()] }, club)[0].holes.length, 18);
});

test('reads card distances in metres or yards', () => {
  const metres = core.metres([0.01, 0.05], [0.013, 0.05]);
  const read = dist => core.parseCourses({ elements: [outline(), ...nine({ dist: String(Math.round(dist)) }, 0.05)] }, club)[0].tees[0];
  assert.equal(read(metres).yds[0], Math.round(Math.round(metres) * core.YARD));
  assert.equal(read(metres * core.YARD).yds[0], Math.round(metres * core.YARD));
});

test('allocates handicap shots and Stableford points', () => {
  assert.equal(core.shotsOn(20, 2), 2);
  assert.equal(core.shotsOn(20, 3), 1);
  assert.equal(core.shotsOn(0, 1), 0);
  const round = { holes: [{ par: 4, si: 1 }, { par: 4, si: 18 }, { par: 3, si: 9 }] };
  const t = core.totals(round, { handicap: 10, scores: [5, 5, null] });
  assert.deepEqual([t.strokes, t.toPar, t.played, t.points], [10, 2, 2, 3]);
});

test('plays nine holes twice with an 18-hole stroke index', () => {
  const c = core.blankCourse('x', 'X', 9);
  c.holes.forEach((h, i) => { h.si = i + 1; });
  const holes = core.roundHoles(c, 0, 'twice');
  assert.deepEqual(holes.map(h => h.n), Array.from({ length: 18 }, (_, i) => i + 1));
  assert.equal(new Set(holes.map(h => h.si)).size, 18);
});

test('restores only well-formed rounds and guards spreadsheet formulas', () => {
  assert.equal(core.cleanRound({ holes: [] }), null);
  const r = core.cleanRound({ id: 'a"b', date: '2026-01-02', courseName: '=1+1', holes: [{ n: 1, par: 4 }], players: [{ name: 'A', scores: ['<b>'] }] });
  assert.equal(r.id, 'ab');
  assert.equal(r.players[0].scores[0], null);
  assert.match(core.toCsv([r]), /'=1\+1/);
});

test('names scores relative to par', () => {
  const names = [2, 3, 4, 5, 6, 7, 8, 9, 10].map(s => core.scoreName(s, 5));
  assert.deepEqual(names, ['Albatross', 'Eagle', 'Birdie', 'Par', 'Bogey', 'Double bogey', 'Triple bogey', 'Quadruple bogey', '5 over par']);
  assert.equal(core.scoreName(1, 3), 'Hole in one');
  assert.equal(core.scoreName(2, 6), 'Condor');
  assert.equal(core.scoreName(2, 7), '5 under par');
  assert.equal(core.scoreName(null, 4), '');
});

test('counts each kind of score and skips unplayed holes', () => {
  const holes = [3, 4, 4, 5, 4, 4, 4, 5].map(par => ({ par }));
  const count = scores => core.tally({ holes }, { scores });
  assert.equal(count([1, 3, 3, 3, 4, 5, 7, null]), '1 hole in one, 1 eagle, 2 birdies, 1 par, 1 bogey, 1 triple bogey or worse');
  assert.equal(count([null, null, null, null, null, null, 6, 2]), '1 albatross or better, 1 double bogey');
  assert.equal(count(holes.map(() => null)), '');
});

test('reminds about the Watch on the day of play until done', () => {
  const r = { date: '2026-05-02', finished: false }, on = { watch: true };
  assert.equal(core.needsWatch(r, on, '2026-05-02'), true);
  assert.equal(core.needsWatch(r, {}, '2026-05-02'), true);
  assert.equal(core.needsWatch(r, on, '2026-05-01'), false);
  assert.equal(core.needsWatch(r, { watch: false }, '2026-05-02'), false);
  assert.equal(core.needsWatch({ ...r, watchDone: true }, on, '2026-05-02'), false);
  assert.equal(core.needsWatch({ ...r, finished: true }, on, '2026-05-02'), false);
});

test('lists past partners, newest first, with their latest handicap', () => {
  const round = (date, id, ...players) => ({ date, id, players: players.map(([name, handicap]) => ({ name, handicap })) });
  const rounds = [
    round('2026-01-01', 'a', ['Me', 10], ['Sam', 20], ['Alex', 0]),
    round('2026-03-01', 'c', ['Me', 10], ['sam ', 18], ['me', 9]),
    round('2026-02-01', 'b', ['Me', 10], ['Kit', 5])];
  assert.deepEqual(core.partners(rounds, 'Me'), [
    { name: 'sam', handicap: 18 }, { name: 'Kit', handicap: 5 }, { name: 'Alex', handicap: 0 }]);
  assert.deepEqual(core.partners([], 'Me'), []);
});
