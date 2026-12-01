import test from 'node:test';
import assert from 'node:assert/strict';
import { LEVELS, DRONES } from '../public/js/config.js';
import { buildWorld, findPlace } from '../public/js/world.js';
import { tutorialOrder } from '../public/js/orders.js';
import * as F from '../public/js/flight.js';
import { effectiveDrone } from '../public/js/economy.js';
import { defaultSave } from '../public/js/store.js';

const level = LEVELS[0];
const world = buildWorld(level);
const order = tutorialOrder(world);
const none = { moveX: 0, moveY: 0, climb: 0, action: false };
const sparrow = effectiveDrone(defaultSave(), 'sparrow');
const make = (patch = {}, drone = sparrow, lvl = level) => Object.assign(F.createFlight({ level: lvl, world, drone, battery: 100, order }), patch);
const run = (f, input, seconds) => { for (let i = 0; i < seconds * 60; i++) F.stepFlight(f, { ...none, ...input }, 1 / 60); };

test('a landed drone cannot move sideways', () => {
  const f = make();
  run(f, { moveX: 1 }, 1);
  assert.equal(f.x, world.depot.x);
});

test('climbing works and the ceiling holds', () => {
  const f = make();
  run(f, { climb: 1 }, 10);
  assert.equal(f.alt, 60);
});

test('pickup is refused when too high or outside the pad, allowed when low and inside', () => {
  const pad = findPlace(world, order.fromId);
  const f = make({ x: pad.x, y: pad.y, alt: 20 });
  F.stepFlight(f, { ...none, action: true }, 1 / 60);
  assert.equal(F.drainEvents(f)[0].reason, 'tooHigh');
  f.alt = 2;
  f.x = pad.x + pad.r + 50;
  F.stepFlight(f, { ...none, action: true }, 1 / 60);
  assert.equal(F.drainEvents(f)[0].reason, 'notInZone');
  f.x = pad.x;
  F.stepFlight(f, { ...none, action: true }, 1 / 60);
  assert.equal(F.drainEvents(f)[0].type, 'pickup');
  assert.equal(f.phase, 'toDrop');
});

test('drop only below the safe height; delivery records precision and height', () => {
  const pad = findPlace(world, order.toId);
  const f = make({ phase: 'toDrop', x: pad.x + 10, y: pad.y, alt: 10 });
  F.stepFlight(f, { ...none, action: true }, 1 / 60);
  assert.equal(F.drainEvents(f)[0].reason, 'tooHigh');
  f.alt = 2;
  F.stepFlight(f, { ...none, action: true }, 1 / 60);
  const ev = F.drainEvents(f).find((e) => e.type === 'delivered');
  assert.ok(ev);
  assert.ok(ev.delivery.precision < 0.2);
  assert.equal(f.phase, 'returning');
});

test('flying into a building below its roof crashes; above it is safe', () => {
  const b = world.buildings[0];
  const cx = b.x + b.w / 2, cy = b.y + b.d / 2;
  const crash = make({ x: cx, y: cy, alt: b.height - 1 });
  F.stepFlight(crash, none, 1 / 60);
  assert.equal(crash.outcome, 'crashed');
  const safe = make({ x: cx, y: cy, alt: b.height + 10 });
  F.stepFlight(safe, none, 1 / 60);
  assert.equal(safe.status, 'flying');
});

test('an empty battery forces a landing; towed if away from the depot', () => {
  const f = make({ x: 1500, y: 300, alt: 30, battery: 0.0001 });
  run(f, { moveX: 1 }, 1);
  assert.equal(f.status !== 'flying', true);
  run(f, {}, 10);
  assert.equal(f.status, 'ended');
  assert.equal(f.outcome, 'towed');
});

test('the full round trip completes only after landing at the depot', () => {
  const f = make({ phase: 'returning', x: world.depot.x, y: world.depot.y, alt: 5 });
  run(f, { climb: -1 }, 5);
  assert.equal(f.outcome, 'complete');
});

test('abort is free parked at the depot, a tow otherwise', () => {
  const parked = make();
  F.abortFlight(parked);
  assert.equal(parked.outcome, 'aborted');
  const away = make({ x: 1500, y: 300, alt: 20 });
  F.abortFlight(away);
  assert.equal(away.outcome, 'towed');
});

test('battery swap arrives after the delay and adds battery', () => {
  const f = make({ x: 1500, y: 300, alt: 30, battery: 20 });
  assert.equal(F.callSwap(f, 50), true);
  assert.equal(F.callSwap(f, 50), false); // only one at a time
  run(f, {}, 2);
  assert.ok(f.swap);
  run(f, {}, 2.5);
  assert.equal(f.swap, null);
  assert.ok(f.battery > 60);
  assert.ok(F.drainEvents(f).some((e) => e.type === 'swapArrived'));
});

test('a dead battery with a charge on the way waits on the ground instead of a tow', () => {
  const pad = findPlace(world, 'p3'); // a pad is always clear of buildings
  const f = make({ x: pad.x, y: pad.y, alt: 3, battery: 0.0001 });
  run(f, { moveX: 1 }, 0.5);
  assert.equal(f.status, 'emergency');
  F.callSwap(f, 40);
  run(f, {}, 2);
  assert.equal(f.status, 'emergency'); // landed, waiting, not ended
  run(f, {}, 3);
  assert.equal(f.status, 'flying');
  run(f, { climb: 1 }, 1);
  assert.ok(f.alt > 5); // can take off again
});

test('a paid charge is never lost if the trip ends first', () => {
  const f = make({ x: 1500, y: 300, alt: 20, battery: 30 });
  F.callSwap(f, 50);
  F.abortFlight(f);
  assert.equal(f.battery, 80);
});

const solarFalcon = effectiveDrone({ ...defaultSave(), owned: { falcon: { battery: 100, condition: 100, packs: 2, solar: true } } }, 'falcon');

test('with 2 packs the drone switches to the second pack by itself', () => {
  const f = make({ x: 1500, y: 600, alt: 40, battery: 50.05 }, solarFalcon);
  run(f, { moveX: 1 }, 1);
  assert.ok(F.drainEvents(f).some((e) => e.type === 'packSwitch' && e.pack === 2));
  assert.equal(f.status, 'flying');
});

test('solar in daylight: a dead battery recharges on the ground instead of a tow', () => {
  const pad = findPlace(world, 'p3');
  const f = make({ x: pad.x, y: pad.y, alt: 2, battery: 0.0001 }, solarFalcon);
  run(f, {}, 3);
  assert.equal(f.status, 'emergency'); // landed, charging
  run(f, {}, 30);
  assert.equal(f.status, 'flying');
  assert.ok(f.battery >= 10);
});

test('solar at night does nothing: the drone is towed', () => {
  const pad = findPlace(world, 'p3');
  const f = make({ x: pad.x, y: pad.y, alt: 2, battery: 0.0001 }, solarFalcon, { ...level, night: true });
  run(f, {}, 5);
  assert.equal(f.outcome, 'towed');
});

test('LAND: refused outside the depot ring; inside, the drone lands by itself and the trip completes', () => {
  const far = make({ phase: 'returning', x: world.depot.x + 400, y: world.depot.y, alt: 20 });
  F.stepFlight(far, { ...none, action: true }, 1 / 60);
  assert.equal(F.drainEvents(far).find((e) => e.type === 'denied').reason, 'notInZone');
  const f = make({ phase: 'returning', x: world.depot.x, y: world.depot.y, alt: 20 });
  F.stepFlight(f, { ...none, action: true }, 1 / 60);
  assert.equal(f.autoLand, true);
  run(f, {}, 8); // no keys held
  assert.equal(f.outcome, 'complete');
});

test('LAND can be cancelled by pressing up', () => {
  const f = make({ phase: 'returning', x: world.depot.x, y: world.depot.y, alt: 20 });
  F.stepFlight(f, { ...none, action: true }, 1 / 60);
  run(f, { climb: 1 }, 0.5);
  assert.equal(f.autoLand, false);
  assert.ok(f.alt > 20);
});

test('touching down on water sinks the drone', () => {
  const lakeLevel = LEVELS.find((l) => l.water);
  const lakeWorld = buildWorld(lakeLevel);
  const lake = lakeWorld.water[0];
  const f = F.createFlight({ level: lakeLevel, world: lakeWorld, drone: sparrow, battery: 100, order });
  Object.assign(f, { x: lake.x + lake.w / 2, y: lake.y + lake.d / 2, alt: 1 });
  run(f, { climb: -1 }, 2);
  assert.equal(f.outcome, 'splashed');
});
