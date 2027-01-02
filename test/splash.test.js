import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';

const code = readFileSync(new URL('../splash.js', import.meta.url), 'utf8');

// Just enough of a browser to run splash.js, with a clock the test moves.
function open({ opened = false } = {}) {
  let now = 0, timers = [];
  const node = name => Object.assign(new EventTarget(), {
    name, blurs: 0, removed: false, inert: false,
    blur() { this.blurs++; }, remove() { this.removed = true; },
    matches: s => s.split(', ').includes(name), closest: s => s === '#' + name || null
  });
  const win = new EventTarget(), splash = node('splash'), app = node('app'), box = node('input');
  const document = Object.assign(new EventTarget(), {
    hidden: false, activeElement: null, documentElement: { classList: { add() {} } },
    getElementById: id => ({ splash, app })[id]
  });
  vm.runInNewContext(code, {
    document, addEventListener: win.addEventListener.bind(win), matchMedia: () => ({ matches: false }),
    sessionStorage: { getItem: () => opened ? '1' : null, setItem() {} },
    setTimeout: (run, ms) => { const t = { run, at: now + ms }; timers.push(t); return t; },
    clearTimeout: t => { timers = timers.filter(x => x !== t); }
  });
  const send = (type, target) => win.dispatchEvent(Object.defineProperty(new Event(type), 'target', { value: target }));
  const wait = ms => {
    now += ms;
    const due = timers.filter(t => t.at <= now);
    timers = timers.filter(t => t.at > now);
    due.forEach(t => t.run());
  };
  const focus = () => { const before = box.blurs; send('focusin', box); return box.blurs === before; };
  send('DOMContentLoaded', document);
  return { splash, app, box, document, send, wait, focus };
}

test('a box cannot take the cursor by itself when the app opens', () => {
  for (const opened of [false, true]) assert.equal(open({ opened }).focus(), false);
});

test('tapping a box lets you type', () => {
  const p = open({ opened: true });
  p.send('pointerdown', p.box);
  assert.equal(p.focus(), true);
});

test('skipping the animation does not count as tapping a box', () => {
  const p = open();
  assert.equal(p.app.inert, true);
  p.send('pointerdown', p.splash);
  p.splash.dispatchEvent(new Event('click'));
  assert.equal(p.splash.removed, true);
  assert.equal(p.focus(), false);
  p.wait(399);
  assert.equal(p.app.inert, true);
  p.wait(1);
  assert.equal(p.app.inert, false);
});

test('the app can be used once the animation ends by itself', () => {
  const p = open();
  p.splash.dispatchEvent(new Event('animationend'));
  p.wait(400);
  assert.equal(p.app.inert, false);
});

test('the keyboard stays shut when you come back to the app', () => {
  const p = open({ opened: true });
  p.send('pointerdown', p.box);
  p.document.activeElement = p.box;
  p.document.hidden = true;
  p.document.dispatchEvent(new Event('visibilitychange'));
  assert.equal(p.box.blurs, 1);
  p.document.hidden = false;
  p.document.dispatchEvent(new Event('visibilitychange'));
  assert.equal(p.focus(), false);
});

test('the guard lifts after a few seconds, so screen readers are not locked out', () => {
  const p = open({ opened: true });
  p.wait(3000);
  assert.equal(p.focus(), true);
});
