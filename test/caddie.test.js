import test from 'node:test';
import assert from 'node:assert/strict';
import * as c from '../caddie.js';

const calm = { temp: 15, wind: 0, from: 0 };
const bag = c.defaultBag();
const pick = (yards, o = {}) => c.chooseClub({ yards, direction: 0, weather: calm, bag, fromTee: true, ...o });

test('picks the club nearest the distance', () => {
  assert.deepEqual(pick(152).clubs, ['7 iron']);
  assert.deepEqual(pick(188).clubs, ['4 hybrid']);
});

test('takes more club into the wind and less downwind', () => {
  assert.equal(pick(152, { weather: { temp: 15, wind: 20, from: 0 } }).plays, 182);
  assert.deepEqual(pick(152, { weather: { temp: 15, wind: 20, from: 0 } }).clubs, ['4 hybrid']);
  assert.equal(pick(152, { weather: { temp: 15, wind: 20, from: 180 } }).plays, 137);
});

test('plays longer in the cold', () => assert.equal(pick(150, { weather: { ...calm, temp: 5 } }).plays, 153));

test('plans two shots when the green is out of reach', () => {
  const p = pick(390);
  assert.deepEqual(p.clubs, ['Driver', '7 iron']);
  assert.equal(p.left, 154);
});

test('plans three shots on a long par 5', () =>
  assert.deepEqual(pick(540).clubs, ['Driver', '3 wood', 'Sand wedge']));

test('keeps the driver in the bag off the fairway', () =>
  assert.equal(pick(240, { fromTee: false }).clubs[0], '3 wood'));

test('handles short shots, no weather and an empty bag', () => {
  assert.deepEqual(pick(20).clubs, ['Chip on']);
  assert.match(pick(50).clubs[0], /^Half sand wedge/);
  assert.equal(pick(152, { weather: null }).plays, 152);
  assert.equal(pick(152, { bag: {} }), null);
  assert.equal(pick(null), null);
});

test('describes wind relative to the shot', () => {
  const w = from => c.windText(0, { wind: 12, from });
  assert.equal(w(0), '12 mph wind into you');
  assert.equal(w(180), '12 mph wind behind you');
  assert.equal(w(90), '12 mph wind from the right');
  assert.equal(w(315), '12 mph wind into you, from the left');
  assert.equal(Math.round(c.bearing([51, -2], [51, -1.99])), 90);
});

test('drops malformed weather from backups', () => {
  assert.equal(c.cleanWeather([{ hour: '<b>', temp: 1, wind: 1, from: 1 }]), null);
  assert.equal(c.cleanWeather([{ hour: 9, temp: -3, wind: 8, from: 200, code: 3 }])[0].temp, -3);
});
