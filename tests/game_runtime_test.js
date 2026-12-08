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
  node('game-settings').hidden = true;
  let mouseCaptures = 0;
  let pointerAllowed = true;
  node('view').requestPointerLock = () => {
    mouseCaptures++;
    if (!pointerAllowed) return;
    document.pointerLockElement = node('view');
    document.dispatch('pointerlockchange');
  };
  document.exitPointerLock = () => {
    document.pointerLockElement = null;
    document.dispatch('pointerlockchange');
  };
  let aim = null;
  const world = { frame: noop, resize: noop, gaze: () => aim, pick: () => aim };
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
    clickTablet: (kind, value) => document.body.dispatch('click', {
      target: { closest: (selector) => selector === '[data-' + kind + ']' ? { dataset: { [kind]: value } } : null },
    }),
    press: (code, key = code.slice(3).toLowerCase()) => window.dispatch('keydown', { code, key, preventDefault: noop }),
    release: (code) => window.dispatch('keyup', { code }),
    leave: () => window.dispatch('pagehide'),
    aim: (kind, id) => { aim = { kind, id, distance: 1.5 }; },
    tick: (ms = 250) => nextFrame(now += ms),
    captureMouse: () => node('view').requestPointerLock(),
    mouseCaptures: () => mouseCaptures,
    allowPointer: (allowed) => { pointerAllowed = allowed; },
    clickView: () => node('view').dispatch('click', { button: 0 }),
    moveMouse: () => document.dispatch('mousemove', { movementX: 20, movementY: 0 }),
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
  assert.equal(session.node('game-settings').hidden, true);
  assert.equal(session.game.state.cash, 0);
});

test('closing either terminal restores mouse control and a retry click does not reopen it', () => {
  for (const kind of ['computer', 'garageTerminal']) {
    const state = Resort.freshState();
    state.intro = { done: true };
    state.scene = { player: { x: 5.75, z: 3.15, yaw: 0, pitch: 0 } };
    const session = launch({ storage: save(state) });
    session.click('launch-continue');
    session.captureMouse();
    session.aim(kind);
    session.press('KeyF');
    assert.equal(session.node('tablet').hidden, false);

    session.allowPointer(kind === 'computer');
    if (kind === 'computer') session.click('tablet-close');
    else session.press('Escape', 'Escape');
    assert.equal(session.node('tablet').hidden, true);
    assert.equal(session.mouseCaptures(), 2);
    if (kind === 'garageTerminal') {
      session.allowPointer(true);
      session.clickView();
      assert.equal(session.mouseCaptures(), 3);
      assert.equal(session.node('tablet').hidden, true);
    }
    const yaw = session.game.frameOpts().camera.yaw;
    session.moveMouse();
    assert.notEqual(session.game.frameOpts().camera.yaw, yaw);
  }
});

test('the first-order tutorial stays in the computer through tabs, cart and delivery', () => {
  const state = Resort.freshState();
  state.cash = 900;
  state.metersLeft = 0;
  state.liftRunning = state.liftRepaired = true;
  state.intro = { done: false, started: true, letter: true, groomed: true };
  const session = launch({ storage: save(state) });
  session.click('launch-continue');
  session.game.openTablet(true);
  const hint = session.node('tablet-hint');
  session.tick();
  assert.equal(session.node('brief').hidden, false);
  assert.equal(session.node('brief-title').textContent, 'Соберите первый заказ');
  assert.equal(hint.hidden, false);
  assert.match(hint.innerHTML, /Учебные лыжи 1\/5.*сноуборды 0\/5/);
  session.clickTablet('tab', 'map');
  assert.match(hint.innerHTML, /Перейти в магазин лыж/);
  session.clickTablet('tab', 'shop');
  session.clickTablet('act', 'starter-cart');
  session.tick();
  assert.equal(session.node('brief-title').textContent, 'Оформите заказ');
  assert.match(hint.innerHTML, /Учебные лыжи 5\/5.*сноуборды 5\/5/);
  assert.match(hint.innerHTML, /Заказать/);
  session.clickTablet('act', 'order');
  session.tick();
  assert.match(session.node('brief-msg').innerHTML, /Закройте компьютер/);
  assert.equal(session.node('brief-next-key').hidden, true);
  assert.match(hint.innerHTML, /Заказ на столе в зале/);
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

test('a saved achievement identifies the individual award shown in the cabinet', () => {
  const state = Resort.freshState();
  state.ach = { ski2: 1, board1: 1, earn3: 1, save2: 1 };
  const session = launch({ storage: save(state) });
  session.click('launch-continue');
  assert.deepEqual(Array.from(session.game.frameOpts().awards, (award) => award.id),
    ['earn3', 'ski2', 'board1', 'save2']);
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

test('reading the letter pauses camera movement and closing it needs no mouse click', () => {
  for (const alreadyCaptured of [true, false]) {
    const session = launch();
    session.click('launch-start');
    if (alreadyCaptured) session.captureMouse();
    session.press('KeyE');
    assert.equal(session.node('letter').hidden, false);
    const yaw = session.game.frameOpts().camera.yaw;
    session.moveMouse();
    assert.equal(session.game.frameOpts().camera.yaw, yaw);

    session.press('Enter', 'Enter');
    assert.equal(session.node('letter').hidden, true);
    assert.equal(session.mouseCaptures(), 1);
    session.moveMouse();
    assert.notEqual(session.game.frameOpts().camera.yaw, yaw);
  }
});

test('holding either Shift runs and releasing it restores walking speed', () => {
  const state = Resort.freshState();
  state.scene = { player: { x: 0, z: -10, yaw: 0, pitch: 0 } };
  const session = launch({ storage: save(state) });
  session.click('launch-continue');
  session.press('KeyW');
  let z = -10;
  for (const [shift, expectedSpeed] of [[null, 3.4], ['ShiftLeft', 5.4], ['ShiftRight', 5.4], [null, 3.4]]) {
    if (shift) session.press(shift, 'Shift');
    session.tick();
    const nextZ = session.game.frameOpts().camera.z;
    assert.ok(Math.abs((z - nextZ) / 0.25 - expectedSpeed) < 1e-8);
    z = nextZ;
    if (shift) session.release(shift);
  }
});

test('raising the blade speeds up the snowmobile and stops grooming', () => {
  const state = Resort.freshState();
  state.scene = { machine: { x: 15.9, z: -40, yaw: 0 }, driving: true, bladeDown: false };
  const session = launch({ storage: save(state) });
  session.click('launch-continue');
  const speed = Resort.machineStats(session.game.state).speed;
  session.press('KeyW');
  session.tick();
  const raisedZ = session.game.frameOpts().machineAt.z;
  assert.ok(Math.abs((-40 - raisedZ) / 0.25 - speed * 1.5) < 1e-8);
  assert.equal(session.game.frameOpts().strips.length, 0);

  session.press('KeyF');
  session.tick();
  const loweredZ = session.game.frameOpts().machineAt.z;
  assert.ok(Math.abs((raisedZ - loweredZ) / 0.25 - speed) < 1e-8);
  const [track] = session.game.frameOpts().strips;
  const guide = session.game.frameOpts().guide[0];
  const offset = Resort.machineStats(session.game.state).workOffset;
  assert.ok(Math.abs((track.z - track.l / 2) - (loweredZ - offset)) < 1e-8);
  assert.ok(Math.abs(guide.cleared[0][0] - (loweredZ - offset)) < 1e-8);
});

test('garage stops the snowmobile at the back, parks on E and allows driving out after reloading', () => {
  const state = Resort.freshState();
  state.intro = { done: true };
  state.scene = { machine: { x: -7, z: -3, yaw: Math.PI / 2 }, driving: true };
  const storage = save(state);
  const session = launch({ storage });
  session.click('launch-continue');
  session.press('KeyW');
  for (let i = 0; i < 10; i++) session.tick();
  session.release('KeyW');
  const stopped = session.game.frameOpts().drive;
  assert.equal(stopped.inGarage, true);
  assert.ok(stopped.x > -14.54 && stopped.x < -14.25);

  session.press('KeyE');
  assert.equal(session.game.frameOpts().drive, undefined);
  assert.equal(session.game.frameOpts().machineAt.inGarage, true);
  assert.equal(session.game.frameOpts().machineAt.z, -3);
  assert.equal(session.mouseCaptures(), 1);
  const yaw = session.game.frameOpts().camera.yaw;
  session.moveMouse();
  assert.notEqual(session.game.frameOpts().camera.yaw, yaw);

  const resumed = launch({ storage });
  resumed.click('launch-continue');
  assert.equal(resumed.game.frameOpts().machineAt.x, -11.65);
  resumed.captureMouse();
  resumed.press('KeyE');
  resumed.press('KeyW');
  for (let i = 0; i < 4; i++) resumed.tick();
  resumed.release('KeyW');
  assert.equal(resumed.game.frameOpts().drive.inGarage, false);
  resumed.press('KeyE');
  assert.equal(resumed.mouseCaptures(), 1);
  assert.equal(resumed.node('game-settings').hidden, true);
});

test('a half-prepared slope can be finished after continuing a saved drive', () => {
  const state = Resort.freshState();
  state.intro = { done: false, started: true, letter: true, groomed: false };
  state.scene = { machine: { x: 15.9, z: -26.4 + Resort.machineStats(state).workOffset, yaw: 0 }, driving: true, bladeDown: true };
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

test('the computer schedules five lanes and grooming each lane counts only once', () => {
  const state = Resort.freshState();
  state.intro = { done: true };
  state.cash = Resort.SLOPE_EXPANSION_COST;
  const storage = save(state);
  const buyer = launch({ storage });
  buyer.click('launch-continue');
  buyer.game.openTablet(true);
  buyer.clickTablet('tab', 'map');
  buyer.clickTablet('act', 'slope-expansion');
  assert.equal(buyer.game.state.cash, 0);
  assert.equal(buyer.game.state.slopeExpansionDay, state.day + 1);
  assert.equal(buyer.game.frameOpts().guide.length, 1);
  buyer.clickTablet('act', 'slope-expansion');
  assert.equal(buyer.game.state.cash, 0);

  const morning = JSON.parse(storage.get(saveKey));
  morning.day += 1;
  morning.groomReward = true;
  morning.scene = { driving: true, bladeDown: true, groomed: [] };
  storage.set(saveKey, JSON.stringify(morning));
  for (const [pass, x] of [15.9, 15.9, 12.9, 9.9, 6.9, 3.9].entries()) {
    const saved = JSON.parse(storage.get(saveKey));
    saved.scene.machine = { x, z: -25, yaw: 0 };
    saved.scene.driving = true;
    saved.scene.bladeDown = true;
    storage.set(saveKey, JSON.stringify(saved));
    const driver = launch({ storage });
    driver.click('launch-continue');
    const guide = driver.game.frameOpts().guide;
    assert.equal(guide.length, 5);
    assert.ok(Math.abs((guide[0].x1 - guide[4].x0) - 15) < 1e-8);
    driver.press('KeyS');
    for (let i = 0; i < 10; i++) driver.tick();
    driver.release('KeyS');
    driver.press('KeyW');
    for (let i = 0; i < 90; i++) driver.tick();
    driver.leave();
    const percent = Resort.groomPct(driver.game.state);
    const expected = Math.max(1, pass) * 20;
    assert.ok(Math.abs(percent - expected) < 0.1, 'pass ' + pass + ': ' + percent);
    if (expected < 100) {
      const current = driver.game.frameOpts().guide;
      assert.equal(current[0].cleared[0][0], current[0].z0);
      assert.ok(Math.abs(current[0].cleared[0][1] - current[0].z1) < 1e-8);
      assert.deepEqual(Array.from(current[expected / 20].cleared), []);
    } else assert.equal(driver.game.frameOpts().guide, null);
  }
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
