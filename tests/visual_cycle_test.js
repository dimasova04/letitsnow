const test = require('node:test');
const assert = require('node:assert/strict');
const {
  sleepNight,
  snowfallIntensity,
  riderBodyYaw,
  shaibaLoopPose,
  shaibaCableOffset,
  serpentineX,
  liftGuestX,
  liftTowVisible,
  stockCounts,
  chaseDistance,
  garageSurfaceHeight,
} = require('../world3d.js');

test('garage floor and ramp support the machine before it crosses the doorway', () => {
  const floor = { min: { x: -17, z: -6.3 }, max: { x: -7.4, y: 0.16, z: 0.3 } };
  const snow = -0.35;
  const height = (x, z = -3) => garageSurfaceHeight(floor, x, z, snow, 2.6);
  assert.equal(height(-11.65), 0.16);
  assert.equal(height(-7.7), 0.16); // Вымостка перед воротами, вне внутренней зоны гаража.
  assert.equal(height(-7.4), 0.16);
  assert.ok(Math.abs(height(-6.1) - (snow + 0.16) / 2) < 1e-8);
  assert.equal(height(-4.8), snow);
  assert.equal(height(-8, -7), snow);
});

test('the chase camera shortens in front of a building and reaches its full distance on the slope', () => {
  const { Box3, Ray, Vector3 } = require('../vendor/three.min.js');
  const shop = new Box3(new Vector3(-4.46, 0, -0.46), new Vector3(4.46, 3.58, 6.46));
  const ray = new Ray(new Vector3(-5.4, 1.65, -1.1), new Vector3(4.28, 3.95, 10.13).normalize());
  const hit = new Vector3();
  const clear = chaseDistance(ray, 11.7, [shop], hit);
  assert.ok(clear > 2 && clear < 3);
  assert.ok(!shop.containsPoint(ray.at(clear, new Vector3())));
  ray.origin.set(15.9, 6, -45);
  assert.equal(chaseDistance(ray, 11.7, [shop], hit), 11.7);
});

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

test('lower first tower has a short hanger and a smooth cable rise', () => {
  assert.equal(shaibaCableOffset(-12), 4.5);
  assert.equal(shaibaCableOffset(-22), 5.4);
  assert.equal(shaibaCableOffset(-32), 6.3);
  assert.equal(shaibaCableOffset(-70), 6.3);
  assert.equal(shaibaCableOffset(-5), 4.5);
  assert.equal(shaibaCableOffset(-75), 6.3);
});

test('downhill serpentine stays inside the cleared strip', () => {
  let min = Infinity;
  let max = -Infinity;
  for (let z = -85; z <= -27; z += 1) {
    const x = serpentineX(15.9, z, 0, 2.2);
    assert.ok(x >= 15.15 - 1e-9 && x <= 16.65 + 1e-9);
    min = Math.min(min, x);
    max = Math.max(max, x);
  }
  assert.ok(max - min > 1.0);
});

test('guests enter the left lift line and never circle back with carriers', () => {
  assert.equal(liftGuestX(15.9, -25), 15.9);
  assert.equal(liftGuestX(15.9, -29), 17.4);
  assert.equal(liftGuestX(15.9, -85), 17.4);
  assert.equal(liftTowVisible('up', -25), false);
  assert.equal(liftTowVisible('up', -29), true);
  assert.equal(liftTowVisible('up', -85), true);
  assert.equal(liftTowVisible('up', -87), false);
  assert.equal(liftTowVisible('down', -70), false);
});

test('rack counters show five actual stock values, never cell indices', () => {
  assert.deepEqual(stockCounts([4, 0, 2, 1, 3]), [4, 0, 2, 1, 3]);
  assert.deepEqual(stockCounts([2.9, -3, '5', 1, 0]), [2, 0, 5, 1, 0]);
  assert.equal(stockCounts(undefined), null);
  assert.equal(stockCounts([1, 2]), null);
});
