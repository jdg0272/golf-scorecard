import test from 'node:test';
import assert from 'node:assert/strict';
import { cardSvg, wrap } from '../card.js';
import { cleanRound } from '../core.js';

const measure = (text, size) => text.length * size * .55;
const options = { dist: y => y, unit: 'yd', date: 'Sat, 2 Jan 2027', weather: 'Tee off 09:30: 8°C, cloudy, 12 mph wind from the SW.', measure, links: true };
const round = (players, holes = 18, extra = {}) => cleanRound({
  id: 'r1', date: '2027-01-02', courseName: 'Test Links', finished: true,
  holes: Array.from({ length: holes }, (_, i) => ({ n: i + 1, par: [4, 3, 5][i % 3], si: i + 1, yds: 380 + i })),
  players: Array.from({ length: players }, (_, p) => ({
    name: ['Alexandra Smith', 'Bob', 'Christopher', 'Dee'][p], handicap: p ? 10 + p : 0,
    scores: Array.from({ length: holes }, (_, i) => 3 + (i + p) % 5), putts: Array(holes).fill(p ? null : 2)
  })), ...extra
});
const textOf = svg => svg.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');

test('fits every size of group on one phone screen', () => {
  // The space between the two bars on a small phone, a phone with browser bars, and a home screen app.
  for (const [width, height] of [[375, 500], [390, 540], [390, 680]]) {
    for (const players of [1, 2, 3, 4]) for (const holes of [9, 18]) {
      const card = cardSvg(round(players, holes), { ...options, width, height });
      assert.ok(card.height <= height + .1, `${players} players, ${holes} holes at ${width}x${height}: ${card.height}`);
    }
  }
});

test('keeps all the scorecard data', () => {
  const r = round(2, 18, { shots: [{ hole: 2, club: 'Driver', yds: 231, calm: 230 }] });
  const text = textOf(cardSvg(r, { ...options, width: 390, height: 680 }).svg);
  for (const part of ['Test Links', 'Sat, 2 Jan 2027', 'Par 72, 6,993 yards', '8°C', 'Alexandra', 'Smith', 'Hcp', 'Pts',
    'Birdie', 'Double bogey', '± par', 'Putts (Alexandra): 36', 'Out', 'In', '397', 'hole 3, driver 231']) assert.ok(text.includes(part), part);
  const solo = textOf(cardSvg(round(1, 18, { players: [{ name: 'Me', scores: [3, 5, 3, 4, 1] }] }), { ...options, width: 390, height: 680 }).svg);
  for (const part of ['5 of 18 holes', 'Birdie', 'Double', 'Eagle', 'Result']) assert.ok(solo.includes(part), part);
});

test('draws unusual rounds and escapes names', () => {
  const r = round(4, 27);
  r.courseName = '<script>&"\u0001' + 'x'.repeat(100);
  r.players[0].name = '<b>\u{1F3CC}\uD83C';
  const { svg } = cardSvg(r, { ...options, links: false, width: 390 });
  assert.doesNotMatch(svg, /<script|<b>|\u0001|\p{Cs}|NaN|undefined|<a /u);
  encodeURIComponent(svg);
  const old = cleanRound({ id: 'old', date: '2020-01-02', holes: [{ par: 4 }], players: [{ name: '' }] });
  assert.doesNotMatch(cardSvg(old, { ...options, weather: '', width: 320, height: 300 }).svg, /NaN|undefined|null/);
});

test('wraps text and breaks words that are too long', () => {
  assert.deepEqual(wrap('one two three', s => s.length <= 7), ['one two', 'three']);
  assert.deepEqual(wrap('abcdefgh i', s => s.length <= 3), ['abc', 'def', 'gh', 'i']);
  assert.deepEqual(wrap('', () => true), []);
});
