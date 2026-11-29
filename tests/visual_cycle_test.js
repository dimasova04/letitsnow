const test = require('node:test');
const assert = require('node:assert/strict');
const { sleepNight, snowfallIntensity, riderBodyYaw, shaibaCarrierZ } = require('../world3d.js');

test('night appears only during the sleep transition', () => {
  assert.equal(sleepNight(undefined), 0);
  assert.equal(sleepNight(0), 0);
  assert.ok(sleepNight(0.5) > 0.99);
  assert.equal(sleepNight(1), 0);
});

test('snowfall is periodic and bounded', () => {
  assert.equal(snowfallIntensity(0), 0);
  assert.equal(snowfallIntensity(10), 1);
  assert.equal(snowfallIntensity(50), 0);
  assert.equal(snowfallIntensity(106), 1);
});

test('snowboarders face sideways while skiers face forward', () => {
  assert.equal(riderBodyYaw('board2'), Math.PI / 2);
  assert.equal(riderBodyYaw('ski2'), 0);
});

test('shaiba carriers move only while the level-zero lift runs', () => {
  assert.equal(shaibaCarrierZ(-30, false, 0), -30);
  assert.equal(shaibaCarrierZ(-30, true, 2), -30);
  assert.ok(Math.abs(shaibaCarrierZ(-30, true, 0) - (-30 - 1.1 * 0.016)) < 1e-9);
  assert.equal(shaibaCarrierZ(-70, true, 0), -12);
});
