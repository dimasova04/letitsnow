const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { runInNewContext } = require('node:vm');
const { join } = require('node:path');
const Resort = require('../balance.js');

const source = readFileSync(join(__dirname, '../game.js'), 'utf8');
const saveKey = 'let-it-snow-v2';
const noop = () => {};

function eventTarget() {
  const handlers = new Map();
  return {
    hidden: false,
    open: false,
    style: {},
    classList: { add: noop, remove: noop, toggle: noop },
    getContext: () => new Proxy({}, { get: () => noop }),
    appendChild: noop,
    remove: noop,
    addEventListener(name, handler) { handlers.set(name, handler); },
    dispatch(name, event) { handlers.get(name)?.(event); },
    showModal() { this.open = true; },
    close() { this.open = false; },
  };
}

function launch({ storage = new Map(), blocked = false, confirm = () => false } = {}) {
  const elements = new Map();
  function node(id) {
    if (!elements.has(id)) elements.set(id, eventTarget());
    return elements.get(id);
  }
  const document = Object.assign(eventTarget(), {
    body: eventTarget(),
    getElementById: node,
    createElement: eventTarget,
    querySelector: node,
  });
  let aim = null;
  const world = { frame: noop, resize: noop, gaze: () => aim };
  const window = Object.assign(eventTarget(), { Resort, confirm, ShopWorld: { create: () => world } });
  function checkStorage() { if (blocked) throw new Error('Storage unavailable'); }
  let now = 1000;
  let nextFrame;
  runInNewContext(source, {
    window, document, URLSearchParams, location: { search: '' },
    localStorage: {
      getItem(key) { checkStorage(); return storage.get(key) || null; },
      setItem(key, value) { checkStorage(); storage.set(key, value); },
      removeItem(key) { checkStorage(); storage.delete(key); },
    },
    performance: { now: () => now },
    requestAnimationFrame: (fn) => { nextFrame = fn; },
    setTimeout: noop,
  });
  return {
    game: window.SNOW,
    node,
    click: (id) => document.body.dispatch('click', { target: { id } }),
    press: (code, key = code.slice(3).toLowerCase()) => window.dispatch('keydown', { code, key, preventDefault: noop }),
    release: (code) => window.dispatch('keyup', { code }),
    leave: () => window.dispatch('pagehide'),
    aim: (kind, id) => { aim = { kind, id, distance: 1.5 }; },
    tick: (ms = 250) => nextFrame(now += ms),
  };
}

function save(state) {
  return new Map([[saveKey, JSON.stringify(state)]]);
}

test('menu distinguishes a new game from an existing save and protects progress', () => {
  const fresh = launch();
  assert.equal(fresh.node('launch-continue').hidden, true);

  const state = Resort.freshState();
  state.day = 3;
  const existing = launch({ storage: save(state) });
  assert.equal(existing.node('launch-continue').hidden, false);
  existing.click('launch-start');
  assert.equal(existing.game.state.day, 3);
  assert.equal(existing.node('launch').hidden, false);
});

test('blocked browser storage does not prevent a new game from starting', () => {
  const session = launch({ blocked: true });
  session.click('launch-start');
  assert.equal(session.node('launch').hidden, true);
  assert.match(session.node('log').textContent, /сохранение/i);
});

test('an older tab does not overwrite a newer save when it closes', () => {
  const storage = save(Resort.freshState());
  const older = launch({ storage });
  older.click('launch-continue');
  const newer = launch({ storage });
  newer.click('launch-continue');
  newer.game.state.cash = 450;
  newer.leave();
  older.leave();
  assert.equal(JSON.parse(storage.get(saveKey)).cash, 450);
  assert.match(older.node('log').textContent, /другой вкладке/i);
});

test('walking and debug shortcuts do not change the world while a computer is open', () => {
  const session = launch();
  session.click('launch-start');
  session.game.openTablet(true);
  const before = session.game.frameOpts().camera;
  session.press('KeyW');
  session.tick();
  assert.deepEqual(session.game.frameOpts().camera, before);
  session.press('KeyJ');
  assert.equal(session.game.state.intro.groomed, false);
  session.press('Escape', 'Escape');
  assert.equal(session.node('tablet').hidden, true);
  assert.equal(session.node('game-settings').hidden, false);
  assert.equal(session.game.state.cash, 0);
});

test('continuing from a save restores the current groomed tracks and parked machine', () => {
  const state = Resort.freshState();
  state.day = 2;
  state.metersLeft /= 2;
  state.scene = {
    player: { x: 15.9, z: -45, yaw: 0, pitch: 0 },
    machine: { x: 16, z: -52, yaw: 0 },
    groomed: [{ x: 15.9, z: -45, w: 3, l: 26 }],
    doorsOpen: true,
  };
  const storage = save(state);
  const session = launch({ storage });
  session.click('launch-continue');
  assert.equal(session.game.frameOpts().camera.z, -45);
  assert.equal(session.game.frameOpts().machineAt.z, -52);
  assert.equal(session.game.frameOpts().strips.length, 1);
  session.press('KeyW');
  for (let i = 0; i < 10; i += 1) session.tick();
  session.release('KeyW');
  const saved = JSON.parse(storage.get(saveKey));
  const resumed = launch({ storage });
  resumed.click('launch-continue');
  assert.ok(saved.scene.player.z < -45);
  assert.equal(resumed.game.frameOpts().camera.z, saved.scene.player.z);
  assert.equal(resumed.game.frameOpts().strips.length, 1);
});

test('a slow frame cannot skip over the closed entrance', () => {
  const state = Resort.freshState();
  state.scene = { player: { x: 0.15, z: -0.21, yaw: Math.PI, pitch: 0 }, doorsOpen: false };
  const session = launch({ storage: save(state) });
  session.click('launch-continue');
  session.press('KeyW');
  session.tick();
  assert.ok(session.game.frameOpts().camera.z <= -0.2);
  session.press('KeyE');
  session.tick();
  session.tick();
  assert.ok(session.game.frameOpts().camera.z >= 0.4);
});

test('a half-prepared slope can be finished after continuing a saved drive', () => {
  const state = Resort.freshState();
  state.intro = { done: false, started: true, letter: true, groomed: false };
  state.scene = { machine: { x: 15.9, z: -26.4, yaw: 0 }, driving: true, bladeDown: true };
  const storage = save(state);
  const first = launch({ storage });
  first.click('launch-continue');
  first.press('KeyW');
  for (let i = 0; i < 30; i += 1) first.tick();
  first.release('KeyW');
  const half = Resort.groomPct(first.game.state);
  assert.ok(half > 30 && half < 60);
  first.leave();

  const resumed = launch({ storage });
  resumed.click('launch-continue');
  assert.equal(Resort.groomPct(resumed.game.state), half);
  resumed.press('KeyW');
  for (let i = 0; i < 55 && !Resort.slopeReady(resumed.game.state); i += 1) resumed.tick();
  assert.equal(Resort.groomPct(resumed.game.state), 100);
  assert.equal(resumed.game.state.cash, Resort.GROOM_REWARD);
});

test('a new morning returns the snowmobile to the garage', () => {
  const state = Resort.freshState();
  state.phase = 'shut';
  state.rack[0].out = true;
  state.hands = { kind: 'return', id: 'ski1', cat: 'ski' };
  state.scheduledShift = true;
  state.scene = { machine: { x: 15.9, z: -74, yaw: 0 } };
  const session = launch({ storage: save(state) });
  session.click('launch-continue');
  session.aim('bed');
  session.press('KeyF');
  assert.equal(session.node('shift-report').open, true);
  session.click('shift-sleep');
  for (let i = 0; i < 10; i += 1) session.tick();
  assert.equal(session.game.state.day, 2);
  assert.equal(session.game.frameOpts().machineAt.z, -1.1);
  assert.equal(session.game.state.hands, null);
  assert.equal(session.game.state.out.ski1, 0);
});

test('closing the sign waits for the guest whose order has just been paid', () => {
  const state = Resort.freshState();
  state.phase = 'open';
  state.dayClock = true;
  state.dayLeft = 0;
  state.scheduledShift = true;
  state.liftRunning = state.liftRepaired = true;
  state.rack[0].out = true;
  Resort.forceCustomer(state, { kind: 'gear', id: 'ski1' });
  Object.assign(state.queue[0], { leaving: true, leaveIn: 0.3, gotGear: true, gotPass: true, pay: 98 });
  const session = launch({ storage: save(state) });
  session.click('launch-continue');
  session.aim('closedSign');
  session.press('KeyF');
  assert.equal(session.game.state.cash, 98);
  assert.equal(session.game.state.phase, 'open');
  assert.equal(session.game.state.waitLastGuest, true);
  assert.equal(session.game.state.rentals.length, 1);
  for (let i = 0; i < 250 && session.game.state.phase === 'open'; i += 1) session.tick();
  assert.equal(session.game.state.phase, 'shut');
  assert.equal(session.game.state.rentals.length, 0);
});

test('a skier can return a pair while the rental shop is closing', () => {
  const state = Resort.freshState();
  state.phase = 'shut';
  state.rack[0].out = true;
  state.returns = [{ token: 9, id: 'ski1', cat: 'ski' }];
  state.scheduledShift = true;
  const session = launch({ storage: save(state) });
  session.click('launch-continue');
  session.aim('returner');
  session.press('KeyF');
  assert.equal(session.game.state.hands?.kind, 'return');
  session.aim('skiRack');
  session.press('KeyF');
  assert.equal(session.game.state.hands, null);
  assert.equal(session.game.state.out.ski1, 0);
});
