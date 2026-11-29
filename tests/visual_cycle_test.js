const test = require('node:test');
const assert = require('node:assert/strict');
const {
  sleepNight,
  snowfallIntensity,
  riderBodyYaw,
  shaibaCarrierZ,
  shaibaLoopPose,
  serpentineX,
} = require('../world3d.js');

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

test('shaiba carriers follow a continuous closed loop', () => {
  const start = shaibaLoopPose(0);
  const topLeft = shaibaLoopPose(58);
  const topRight = shaibaLoopPose(58 + Math.PI * 0.6);
  const bottomRight = shaibaLoopPose(116 + Math.PI * 0.6);
  const wrapped = shaibaLoopPose(116 + Math.PI * 1.2);
  assert.deepEqual(start, { x: 17.4, z: -12 });
  assert.deepEqual(topLeft, { x: 17.4, z: -70 });
  assert.ok(Math.abs(topRight.x - 18.6) < 1e-9);
  assert.ok(Math.abs(topRight.z + 70) < 1e-9);
  assert.ok(Math.abs(bottomRight.x - 18.6) < 1e-9);
  assert.ok(Math.abs(bottomRight.z + 12) < 1e-6);
  assert.ok(Math.abs(wrapped.x - start.x) < 1e-9);
  assert.ok(Math.abs(wrapped.z - start.z) < 1e-9);
});

test('downhill serpentine stays inside the cleared strip', () => {
  let min = Infinity;
  let max = -Infinity;
  for (let z = -110; z <= -52; z += 1) {
    const x = serpentineX(15.9, z, 0, 2.2);
    assert.ok(x >= 15.15 - 1e-9 && x <= 16.65 + 1e-9);
    min = Math.min(min, x);
    max = Math.max(max, x);
  }
  assert.ok(max - min > 1.0);
});
