import test from 'node:test';
import assert from 'node:assert/strict';
import * as g from '../ground.js';
import * as c from '../caddie.js';
import { mergeById, cleanCourse, cleanRound, blankCourse } from '../core.js';

const M = 1 / 111195, lat = m => 51 + m * M, lon = m => -2 + m * M / Math.cos(51 * Math.PI / 180);
const box = (a, b, l, r) => [[lat(a), lon(l)], [lat(b), lon(l)], [lat(b), lon(r)], [lat(a), lon(r)]];
const way = (tags, shape) => ({ type: 'way', tags, geometry: [...shape, shape[0]].map(([la, lo]) => ({ lat: la, lon: lo })) });
const near = (a, b, by = 2) => assert.ok(Math.abs(a - b) <= by, `${a} is not near ${b}`);

const course = blankCourse('x', 'X', 9);
course.holes[0].line = [[lat(0), lon(0)], [lat(360), lon(0)]];
g.addFeatures(course, { elements: [
  way({ golf: 'green' }, box(348, 372, -12, 12)), way({ golf: 'green' }, box(100, 120, 300, 320)),
  way({ golf: 'bunker' }, box(200, 215, 10, 20)), way({ natural: 'water' }, box(90, 110, -40, 40)),
  way({ golf: 'bunker' }, box(200, 210, 200, 210))] });
const hole = course.holes[0];

test('finds the right green and only nearby hazards', () => {
  assert.equal(hole.hazards.length, 2);
  const d = g.greenDepth(hole.green, hole.line[0]);
  near(d.front, 348); near(d.middle, 360); near(d.back, 372);
});

test('lists hazards ahead with side and distances', () => {
  const [water, bunker] = g.hazardsAhead(hole);
  assert.deepEqual([water.kind, water.where, bunker.where], ['water', 'in line', 'right']);
  near(bunker.near, 200); near(bunker.far, 215);
  assert.deepEqual(g.hazardsAhead(hole, 150).map(z => z.kind), ['bunker']);
  near(g.hazardsAhead(hole, 150)[0].near, 50);
});

test('works out climb along the hole', () => {
  assert.equal(g.riseFrom(hole)(360), 0);
  assert.equal(g.heightPoints(course).length, 5);
  g.addHeights(course, [100, 105, 110, 115, 120]);
  near(g.riseFrom(hole)(360), 20, 0.1); near(g.riseFrom(hole, 180)(90), 5, 0.1);
});

const bag = c.defaultBag(), base = { direction: 0, weather: { temp: 15, wind: 0, from: 0 }, bag, fromTee: true };
test('takes more club uphill', () => {
  assert.deepEqual(c.chooseClub({ ...base, yards: 152, rise: () => 17 }).clubs, ['5 iron']);
  assert.equal(c.chooseClub({ ...base, yards: 152, rise: () => 2 }).plays, 152);
});

test('clubs down when the driver would find a bunker', () => {
  const p = c.chooseClub({ ...base, yards: 400, hazards: [{ kind: 'bunker', gap: 10, near: 228, far: 245 }] });
  assert.equal(p.clubs[0], '3 wood');
  assert.equal(p.risk.avoided, true);
  assert.equal(c.chooseClub({ ...base, yards: 400, hazards: [{ kind: 'bunker', gap: 28, near: 228, far: 245 }] }).clubs[0], 'Driver');
  assert.equal(c.chooseClub({ ...base, yards: 400, hazards: [{ kind: 'water', gap: 0, near: 120, far: 380 }] }).risk.avoided, false);
});

test('learns distances from finished rounds, without mishits', () => {
  const shots = [150, 148, 152, 60, 151, 149].map(calm => ({ hole: 0, club: '7 iron', yds: calm, calm }));
  const rounds = [{ finished: true, date: '2026-01-01', shots }, { finished: false, date: '2026-01-02', shots: [{ club: 'Driver', calm: 300 }] }];
  assert.deepEqual(c.learned(rounds), { '7 iron': { count: 6, yds: 150 } });
  assert.equal(c.bagInUse({ bag }, rounds)['7 iron'], 150);
  assert.equal(c.bagInUse({ bag, learn: false }, rounds)['7 iron'], 154);
  assert.equal(c.bagInUse({ bag }, [{ ...rounds[0], shots: shots.slice(0, 4) }])['7 iron'], 154);
});

test('merges backups: newest wins, deleted stays deleted', () => {
  const out = mergeById([{ id: 'a', updated: 5 }, { id: 'b', updated: 1 }], [{ id: 'a', updated: 2 }, { id: 'b', updated: 9 }, { id: 'c' }, { id: 'd' }], ['d']);
  assert.deepEqual(out, [{ id: 'a', updated: 5 }, { id: 'b', updated: 9 }, { id: 'c' }]);
});

test('rejects bad values in backups', () => {
  const bad = cleanCourse({ id: 'x', holes: [{ par: '<img>', line: [['a', 1], [2, 3]] }], tees: [{ yds: ['<b>'] }] });
  assert.deepEqual([bad.holes[0].par, bad.holes[0].line, bad.tees[0].yds[0]], [4, null, null]);
  const r = cleanRound({ id: 'a', date: '2026-01-02', holes: [{}], players: [{}], shots: [{ hole: 0, club: '<b>', yds: 100, calm: 100 }, { hole: 0, club: '7 iron', yds: 150, calm: 155 }] });
  assert.equal(r.shots.length, 1);
});

test('turns a tap on the hole map back into the same place', () => {
  const dogleg = [[lat(0), lon(0)], [lat(200), lon(60)], [lat(260), lon(-150)]];
  const { place, locate } = g.holeView(dogleg);
  for (const p of [...dogleg, [lat(120), lon(-40)]]) {
    const back = locate(place(p));
    near(back[0] / M, p[0] / M, 0.01); near(back[1] / M, p[1] / M, 0.01);
  }
  const straight = g.holeView(hole.line);
  assert.deepEqual(straight.place(hole.line[0]).map(Math.round), [80, 290]);
  assert.deepEqual(straight.place(hole.line[1]).map(Math.round), [80, 60]);
  assert.ok(straight.place([lat(180), lon(30)])[0] > 80, 'right of the hole is right on the map');
});

test('measures to a marked point, then on to the green', () => {
  const mark = [lat(200), lon(0)];
  const tee = g.markDistances(hole.line, mark, null, null);
  near(tee.to, 200, 0.5); near(tee.left, 160, 0.5);
  const card = g.markDistances(hole.line, mark, null, 340);
  near(card.to, 180, 0.5); near(card.left, 160, 0.5);
  near(g.markDistances(hole.line, mark, [lat(150), lon(0)], 340).to, 50, 0.5);
});
