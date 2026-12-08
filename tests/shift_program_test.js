const test = require('node:test');
const assert = require('node:assert/strict');
const R = require('../balance.js');

function openShift(state) {
  state.metersLeft = 0;
  assert.ok(R.tick(state, 0.1).some((event) => event.type === 'open'));
  assert.equal(state.scheduledShift, true);
  assert.equal(state.dayLeft, 600);
}

function serveCounter(state) {
  const guest = state.queue[0];
  if (!guest || guest.leaving) return;
  if (R.refuseReason(state, guest)) {
    R.refuseFront(state);
    return;
  }
  if (guest.kind === 'gear' && !guest.gotGear) {
    R.takeRackPair(state, R.GEAR[guest.gear].cat);
    R.giveToGuest(state);
  }
  if (!state.hands && !guest.gotPass && !guest.leaving) {
    R.takePassCard(state);
    R.giveToGuest(state);
  }
}

test('three scheduled shifts take 30 minutes and finish the trail and club programs', () => {
  let state = R.freshState();
  state.playSchedule = true;
  state.liftRepaired = state.liftRunning = true;
  state.cash = 550;
  state.rack = ['ski1', 'board1'].flatMap((id) =>
    Array.from({ length: 5 }, () => ({ id, color: 0xf2b134, out: false })));
  const rng = R.makeRng(12);
  let servingSeconds = 0;
  let waveEvents = 0;
  const bonuses = [];

  for (let day = 1; day <= 3; day += 1) {
    assert.equal(state.day, day);
    if (day > 1) R.repairOrStart(state);
    if (day === 2) {
      assert.equal(R.shiftPlan(state).id, 'trail');
      assert.equal(R.pairCostAt(state, 'ski2', 0), 240);
      assert.ok(R.hire(state, 'groomers').some((event) => event.type === 'upgrade'));
      const progress = state.metersLeft;
      R.tick(state, 4, { holdClosed: true, rng });
      assert.ok(state.metersLeft < progress, 'the hired crew prepares the slope on its own');
      const cash = state.cash;
      R.placeOrder(state, ['ski2']);
      assert.equal(state.cash, cash - 240);
      R.placeBox(state, state.boxes[0].uid, true);
    }
    if (day === 3) {
      assert.equal(R.shiftPlan(state).id, 'club');
      const seats = R.view(state).seats;
      R.buyCarrier(state);
      assert.equal(R.view(state).seats, seats + 1);
    }
    openShift(state);

    for (let second = 0; second < 600 && !R.canCloseShift(state); second += 1) {
      serveCounter(state);
      if (state.returns.length && !state.hands) {
        R.takeReturn(state);
        R.shelveHands(state);
      }
      const events = R.tick(state, 1, { manualClose: true, handReturn: true, rng });
      for (const event of events) {
        if (event.type === 'shift-event') waveEvents += 1;
        if (event.type === 'shift-bonus') bonuses.push(event.amount);
      }
      servingSeconds += 1;
      if (day === 3 && state.dayLeft === 350) state = JSON.parse(JSON.stringify(state));
    }
    assert.equal(state.dayLeft, 0);
    assert.equal(state.day, day);
    if (day > 1) assert.equal(R.shiftProgress(state).paid, true);
    R.sendGuestsHome(state);
    for (let second = 0; second < 240 && state.rentals.length; second += 1) {
      R.tick(state, 1, { manualClose: true, rng });
    }
    assert.equal(state.rentals.length, 0, 'skiers clear the slope after the last order');
    state.phase = 'shut';
    R.sleepNight(state);
  }

  assert.equal(servingSeconds, 1800);
  assert.equal(waveEvents, 3);
  assert.deepEqual(bonuses, [420, 550]);
  assert.equal(R.shiftPlan(state).id, 'returns');
});

test('closing time preserves a last order and older saves keep their current shift', () => {
  const old = R.freshState();
  old.phase = 'open';
  old.dayClock = true;
  old.dayLeft = 130;
  delete old.dayDuration;
  assert.equal(R.shiftLength(old), 600);
  assert.equal(R.canCloseShift(old), true);

  const state = R.freshState();
  state.playSchedule = true;
  state.liftRepaired = state.liftRunning = true;
  openShift(state);
  state.dayLeft = 46;
  R.forceCustomer(state, { kind: 'pass' });
  R.tick(state, 2, { manualClose: true });
  assert.equal(R.canCloseShift(state), false);
  assert.equal(state.queue.length, 1);
  serveCounter(state);
  assert.ok(R.tick(state, 1, { manualClose: true }).some((event) => event.type === 'sale'));
  R.tick(state, 43, { manualClose: true });
  assert.equal(R.canCloseShift(state), true);
});

test('the first grooming reward is paid only once, including after spending it all', () => {
  const state = R.freshState();
  state.intro = { done: false };
  state.metersLeft = 0;
  R.tick(state, 1, { holdClosed: true });
  assert.equal(state.cash, R.GROOM_REWARD);
  state.cash = 0;
  R.tick(state, 1, { holdClosed: true });
  assert.equal(state.cash, 0);
});

test('later shifts do not send orders for disabled gear or unavailable trainers', () => {
  const state = R.freshState();
  state.playSchedule = true;
  state.day = 6;
  openShift(state);
  const rng = R.makeRng(12);
  const requests = [];
  for (let i = 0; i < 80; i += 1) {
    state.spawnIn = 0;
    state.queue = [];
    R.tick(state, 0.1, { rng });
    requests.push(state.queue[0]);
  }
  assert.ok(requests.some((guest) => guest.kind === 'gear'));
  assert.ok(requests.every((guest) => guest.kind !== 'trainer' && !R.gearLater(guest.gear)));
});
