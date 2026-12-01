import test from 'node:test';
import assert from 'node:assert/strict';
import { LEVELS, DRONES, TUNING } from '../public/js/config.js';
import { buildWorld } from '../public/js/world.js';
import * as O from '../public/js/orders.js';
import { dist } from '../public/js/math.js';

test('every level builds the same world twice (seeded)', () => {
  for (const level of LEVELS) {
    assert.deepEqual(buildWorld(level), buildWorld(level));
  }
});

test('levels have all their places and keep pads clear of buildings and no-fly zones', () => {
  for (const level of LEVELS) {
    const w = buildWorld(level);
    assert.equal(w.places.length, level.placeCount, `level ${level.id} places`);
    assert.equal(w.noFly.length, level.noFly, `level ${level.id} no-fly`);
    for (const pad of [w.depot, ...w.places]) {
      for (const b of w.buildings) {
        const nx = Math.min(Math.max(pad.x, b.x), b.x + b.w);
        const ny = Math.min(Math.max(pad.y, b.y), b.y + b.d);
        assert.ok(Math.hypot(pad.x - nx, pad.y - ny) >= pad.r, `level ${level.id}: building on ${pad.name}`);
      }
      for (const z of w.noFly) assert.ok(dist(pad, z) > z.r + pad.r, `level ${level.id}: ${pad.name} in no-fly`);
    }
  }
});

test("the first order on every level is doable by that level's recommended drone", () => {
  for (const level of LEVELS) {
    const world = buildWorld(level);
    const orders = O.generateOrders(level, world, 1234);
    assert.ok(orders.length >= 1, `level ${level.id} has orders`);
    const a = O.assessOrder(orders[0], DRONES.find((d) => d.id === level.easyDrone), 100, world, level);
    assert.ok(a.ok, `level ${level.id} first order: ${JSON.stringify(a.reasons)}`);
  }
});

test('orders respect the level weight cap and the trip range', () => {
  for (const level of LEVELS) {
    const world = buildWorld(level);
    for (const o of O.generateOrders(level, world, 99)) {
      assert.ok(o.weight <= level.maxWeight + 1e-9, `level ${level.id} weight ${o.weight}`);
      assert.ok(o.carryM >= level.tripRangeM[0] && o.carryM <= level.tripRangeM[1]);
    }
  }
});

test('assessOrder explains why an order is refused', () => {
  const level = LEVELS[3];
  const world = buildWorld(level);
  const order = { ...O.generateOrders(level, world, 5)[0], weight: 5 };
  const heavy = O.assessOrder(order, DRONES[0], 100, world, level);
  assert.ok(heavy.reasons.some((r) => r.code === 'weight'));
  const lowBattery = O.assessOrder(O.generateOrders(level, world, 5)[0], DRONES[0], 1, world, level);
  assert.ok(lowBattery.reasons.some((r) => r.code === 'battery' || r.code === 'range'));
});

test('reward: fragile, express, precision and no-fly adjust the pay', () => {
  const order = { carryM: 1000, weight: 1, fragile: true, expressSec: 200 };
  const great = O.computeReward(order, LEVELS[1], { precision: 0.1, height: 0.5, simSeconds: 100, noFlyHit: false });
  const poor = O.computeReward(order, LEVELS[1], { precision: 0.9, height: 1.4, simSeconds: 999, noFlyHit: true });
  assert.ok(great.total > poor.total);
  assert.ok(poor.lines.some((l) => l.amount < 0));
  assert.equal(great.total, great.lines.reduce((s, l) => s + l.amount, 0));
});

test('safe drop height: fragile is lower', () => {
  assert.equal(O.safeDropHeight({ fragile: true }), TUNING.fragileDropAlt);
  assert.equal(O.safeDropHeight({ fragile: false }), TUNING.safeDropAlt);
});

test('next job: best doable order now, or after an affordable charge, or none', () => {
  const level = LEVELS[0];
  const world = buildWorld(level);
  const orders = O.generateOrders(level, world, 42);
  const drone = DRONES[0];
  const now = O.pickNextJob({ orders, drone, battery: 100, coins: 0, world, level });
  assert.equal(now.chargeCost, 0);
  const doable = orders.filter((o) => O.assessOrder(o, drone, 100, world, level).ok);
  const top = Math.max(...doable.map((o) => O.previewReward(o, 0)));
  assert.equal(O.previewReward(now.order, 0), top);
  const charged = O.pickNextJob({ orders, drone, battery: 5, coins: 50, world, level });
  assert.ok(charged.chargeCost > 0);
  assert.equal(O.pickNextJob({ orders, drone, battery: 5, coins: 0, world, level }), null);
});

test('a grounded drone gets no orders; retry planning charges first when needed', () => {
  const level = LEVELS[0];
  const world = buildWorld(level);
  const order = O.generateOrders(level, world, 42)[0];
  const broken = { ...DRONES[0], condition: 10 };
  assert.ok(O.assessOrder(order, broken, 100, world, level).reasons.some((r) => r.code === 'damaged'));
  assert.equal(O.planJob({ order, drone: broken, battery: 100, coins: 999, world, level }), null);
  const plan = O.planJob({ order, drone: DRONES[0], battery: 3, coins: 10, world, level });
  assert.ok(plan.chargeCost > 0);
});

test('rush hour: on time pays much more, late pays less; rank bonus adds a line', () => {
  const order = { carryM: 1000, weight: 1, fragile: false, expressSec: 200 };
  const rush = LEVELS.find((l) => l.rush);
  const perf = { precision: 0.9, height: 2.9, noFlyHit: false };
  const onTime = O.computeReward(order, rush, { ...perf, simSeconds: 100 });
  const late = O.computeReward(order, rush, { ...perf, simSeconds: 999 });
  const normal = O.computeReward(order, { ...rush, rush: false }, { ...perf, simSeconds: 100 });
  assert.ok(onTime.total > normal.total && late.total < normal.total);
  const ranked = O.computeReward(order, rush, { ...perf, simSeconds: 100, rankBonus: 0.06 });
  assert.ok(ranked.lines.some((l) => l.label === 'Pilot rank bonus'));
  assert.equal(onTime.flags.onTime, true);
});

test('lakes: no pad, depot or building stands in water', () => {
  for (const level of LEVELS.filter((l) => l.water)) {
    const w = buildWorld(level);
    assert.equal(w.water.length, level.water.length);
    const inLake = (p) => w.water.some((l) => p.x > l.x - p.r && p.x < l.x + l.w + p.r && p.y > l.y - p.r && p.y < l.y + l.d + p.r);
    for (const pad of [w.depot, ...w.places]) assert.ok(!inLake(pad), `level ${level.id}: ${pad.name} is in the lake`);
    for (const b of w.buildings) {
      assert.ok(!w.water.some((l) => b.x < l.x + l.w && b.x + b.w > l.x && b.y < l.y + l.d && b.y + b.d > l.y), `level ${level.id}: building in lake`);
    }
  }
});
