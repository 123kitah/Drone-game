import test from 'node:test';
import assert from 'node:assert/strict';
import { DRONES, LEVELS, KMH_TO_MS } from '../public/js/config.js';
import * as P from '../public/js/physics.js';

const sparrow = DRONES[0];
const calm = LEVELS[0];

test('a full battery flies exactly rangeKm at top speed (empty, calm)', () => {
  const v = sparrow.speedKmh * KMH_TO_MS;
  const drain = P.drainPerSimSecond(sparrow, { airSpeed: v, level: calm });
  const meters = (100 / drain) * v;
  assert.ok(Math.abs(meters - sparrow.rangeKm * 1000) < 1);
});

test('flying slower uses less battery per km', () => {
  const v = sparrow.speedKmh * KMH_TO_MS;
  const perKm = (air) => P.drainPerSimSecond(sparrow, { airSpeed: air, level: calm }) / air;
  assert.ok(perKm(v * 0.5) < perKm(v));
});

test('payload and rain both increase drain', () => {
  const v = 8;
  const base = P.drainPerSimSecond(sparrow, { airSpeed: v, level: calm });
  assert.ok(P.drainPerSimSecond(sparrow, { airSpeed: v, loadKg: 1, level: calm }) > base);
  assert.ok(P.drainPerSimSecond(sparrow, { airSpeed: v, level: LEVELS[6] }) > base);
});

test('wind is stronger higher up and weaker for heavy drones', () => {
  const lvl = LEVELS[1];
  const low = P.windAt(lvl, 0, 2, sparrow);
  const high = P.windAt(lvl, 0, 50, sparrow);
  assert.ok(Math.hypot(high.x, high.y) > Math.hypot(low.x, low.y));
  const atlas = P.windAt(lvl, 0, 50, DRONES[5]);
  assert.ok(Math.hypot(atlas.x, atlas.y) < Math.hypot(high.x, high.y));
});

test('descent slows near the ground', () => {
  assert.ok(Math.abs(P.altitudeRate(40, -1)) > Math.abs(P.altitudeRate(3, -1)));
  assert.ok(Math.abs(P.altitudeRate(0.2, -1)) >= 1.5);
});

test('trip estimate grows with distance and with wind', () => {
  const legs = (m) => [{ meters: m, loadKg: 0 }];
  assert.ok(P.estimateTrip(sparrow, legs(2000), calm).percent > P.estimateTrip(sparrow, legs(1000), calm).percent);
  assert.ok(P.estimateTrip(sparrow, legs(2000), LEVELS[7]).percent > P.estimateTrip(sparrow, legs(2000), calm).percent);
});

test('solar cuts power use in sun, not at night; descending uses less than hovering', () => {
  const solar = { ...sparrow, solar: true };
  const day = P.drainPerSimSecond(solar, { airSpeed: 8, level: calm });
  assert.ok(day < P.drainPerSimSecond(sparrow, { airSpeed: 8, level: calm }));
  assert.equal(P.drainPerSimSecond(solar, { airSpeed: 8, level: { ...calm, night: true } }), P.drainPerSimSecond(sparrow, { airSpeed: 8, level: calm }));
  assert.ok(P.drainPerSimSecond(sparrow, { airSpeed: 0, vertical: -1, level: calm }) < P.drainPerSimSecond(sparrow, { airSpeed: 0, level: calm }));
  assert.equal(P.solarChargeRate(sparrow, calm), 0);
});

test('pack status: which pack is in use and how full it is', () => {
  assert.deepEqual(P.packStatus(100, 1), { inUse: 1, level: 100 });
  const a = P.packStatus(70, 2);
  assert.equal(a.inUse, 1);
  assert.ok(Math.abs(a.level - 40) < 1e-9);
  const b = P.packStatus(40, 2);
  assert.equal(b.inUse, 2);
  assert.ok(Math.abs(b.level - 80) < 1e-9);
});

test('ECO throttle really flies furthest per % of battery', () => {
  const v = sparrow.speedKmh * KMH_TO_MS;
  const perMetre = (f) => P.drainPerSimSecond(sparrow, { airSpeed: v * f, level: calm }) / (v * f);
  const eco = P.ecoThrottle();
  for (const f of [0.25, 0.5, 0.75, 1]) assert.ok(perMetre(eco) <= perMetre(f) + 1e-12);
});

test('battery reach: distance when moving, hover time when still', () => {
  const v = sparrow.speedKmh * KMH_TO_MS;
  const moving = P.batteryReach(sparrow, { battery: 100, airSpeed: v, groundSpeed: v, level: calm });
  assert.ok(Math.abs(moving.meters - sparrow.rangeKm * 1000) < 1);
  const hovering = P.batteryReach(sparrow, { battery: 50, airSpeed: 0, groundSpeed: 0, level: calm });
  assert.equal(hovering.meters, null);
  assert.ok(hovering.seconds > 0);
});
