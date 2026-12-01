// The flight simulation for ONE delivery trip. No DOM, no drawing: it takes
// input, updates a state object, and reports what happened as events.
// Because it is pure logic it can be tested without a browser.

import { TIME_SCALE, ALT_MAX, TUNING, KMH_TO_MS } from './config.js';
import { clamp, dist } from './math.js';
import * as physics from './physics.js';
import { findPlace } from './world.js';
import { safeDropHeight } from './orders.js';

// phase: toPickup -> toDrop -> returning -> (ended)
// status: flying | emergency (battery dead, forced landing) | ended
// outcome (when ended): complete | crashed | splashed (sank in water) | towed | aborted | failed

export function createFlight({ level, world, drone, battery, order }) {
  return {
    level, world, drone, order,
    x: world.depot.x, y: world.depot.y, alt: 0,
    airX: 0, airY: 0, groundX: 0, groundY: 0, heading: -Math.PI / 2,
    throttle: 0.5, battery,
    phase: 'toPickup', status: 'flying', outcome: null,
    rt: 0, simT: 0, // real seconds, simulated seconds
    delivery: null, noFlyHit: false, inNoFly: false,
    swap: null, // battery swap on its way: { addPct, start, eta }
    autoLand: false, // LAND pressed: descend by itself until touchdown
    wind: { x: 0, y: 0, ambientMs: 0, dir: 0 },
    events: [],
  };
}

export const overWater = (f) => f.world.water.some((w) => f.x >= w.x && f.x <= w.x + w.w && f.y >= w.y && f.y <= w.y + w.d);
export const canSelfCharge = (f) => physics.solarChargeRate(f.drone, f.level) > 0;
export const speedKmh = (f) => Math.hypot(f.groundX, f.groundY) / KMH_TO_MS;
export const isCarrying = (f) => f.phase === 'toDrop';
export const isLanded = (f) => f.alt <= TUNING.groundAlt;
export const atDepot = (f) => dist(f, f.world.depot) <= f.world.depot.r;

// Where the player should go next.
export function objectiveOf(f) {
  if (f.phase === 'toPickup') {
    const p = findPlace(f.world, f.order.fromId);
    return { place: p, label: `Pickup: ${p.name}`, kind: 'pickup' };
  }
  if (f.phase === 'toDrop') {
    const p = findPlace(f.world, f.order.toId);
    return { place: p, label: `Deliver: ${p.name}`, kind: 'drop' };
  }
  return { place: f.world.depot, label: 'Return to depot and land', kind: 'depot' };
}

// Is the pickup/drop action possible right now, and if not, why not?
const ACTION_OF_PHASE = { toPickup: 'pickup', toDrop: 'drop', returning: 'land' };

export function checkAction(f) {
  const kind = ACTION_OF_PHASE[f.phase];
  const place = objectiveOf(f).place;
  if (kind === 'land') {
    // Landing has no height limit: the drone comes down by itself.
    if (dist(f, place) > place.r) return { kind, label: 'LAND', ok: false, reason: 'notInZone' };
    if (speedKmh(f) > TUNING.dropMaxKmh) return { kind, label: 'LAND', ok: false, reason: 'tooFast', limit: TUNING.dropMaxKmh };
    return { kind, label: f.autoLand ? 'LANDING' : 'LAND', ok: !f.autoLand };
  }
  const maxAlt = kind === 'pickup' ? TUNING.pickupAlt : safeDropHeight(f.order);
  const maxKmh = kind === 'pickup' ? TUNING.pickupMaxKmh : TUNING.dropMaxKmh;
  const label = kind === 'pickup' ? 'PICK UP' : 'DROP';
  if (dist(f, place) > place.r) return { kind, label, ok: false, reason: 'notInZone' };
  if (f.alt > maxAlt) return { kind, label, ok: false, reason: 'tooHigh', limit: maxAlt };
  if (speedKmh(f) > maxKmh) return { kind, label, ok: false, reason: 'tooFast', limit: maxKmh };
  return { kind, label, ok: true };
}

function end(f, outcome, event) {
  if (f.swap) deliverSwap(f); // already paid for, so it is never lost
  f.status = 'ended';
  f.outcome = outcome;
  f.events.push({ type: event ?? outcome });
}

function doAction(f) {
  const check = checkAction(f);
  if (!check.ok) {
    f.events.push({ type: 'denied', reason: check.reason, limit: check.limit });
    return;
  }
  if (check.kind === 'pickup') {
    f.phase = 'toDrop';
    f.events.push({ type: 'pickup' });
    return;
  }
  if (check.kind === 'land') {
    f.autoLand = true;
    f.events.push({ type: 'autoLand' });
    return;
  }
  const place = objectiveOf(f).place;
  f.phase = 'returning';
  f.delivery = {
    precision: dist(f, place) / place.r,
    height: f.alt,
    simSeconds: f.simT,
    noFlyHit: f.noFlyHit,
  };
  f.events.push({ type: 'delivered', delivery: f.delivery });
}

function checkCollisions(f) {
  const r = TUNING.droneRadius;
  for (const b of f.world.buildings) {
    const inside = f.x > b.x - r && f.x < b.x + b.w + r && f.y > b.y - r && f.y < b.y + b.d + r;
    if (inside && f.alt < b.height + TUNING.roofClearance) {
      end(f, 'crashed', 'crash');
      return;
    }
  }
}

function checkNoFly(f) {
  const inside = f.world.noFly.some((z) => dist(f, z) < z.r);
  if (inside && !f.inNoFly) {
    f.noFlyHit = true;
    f.events.push({ type: 'noFlyEnter' });
  }
  f.inNoFly = inside;
}

// input = { moveX, moveY (-1..1), climb (-1..1), action (bool), throttle? (0..1) }
export function stepFlight(f, input, dt) {
  if (f.status === 'ended') return;
  f.rt += dt;
  const simDt = dt * TIME_SCALE;
  const forced = f.status === 'emergency';
  if (input.climb > 0) f.autoLand = false; // pressing up takes back control
  const cmd = forced ? { moveX: 0, moveY: 0, climb: -1, action: false } : f.autoLand ? { ...input, climb: -1 } : input;
  if (!forced && input.throttle != null) f.throttle = clamp(input.throttle, 0.25, 1);

  // vertical
  const climb = clamp(cmd.climb, -1, 1);
  f.alt = clamp(f.alt + physics.altitudeRate(f.alt, climb) * dt, 0, ALT_MAX);

  // horizontal: the drone can only move sideways once it has lifted off
  const airborne = f.alt >= TUNING.flightAlt;
  f.wind = physics.windAt(f.level, f.rt, f.alt, f.drone);
  const loadKg = isCarrying(f) ? f.order.weight : 0;
  if (airborne) {
    const mag = Math.min(1, Math.hypot(cmd.moveX, cmd.moveY));
    const norm = mag > 0 ? mag / Math.hypot(cmd.moveX, cmd.moveY) : 0;
    const top = physics.effectiveMaxSpeed(f.drone, loadKg, f.level) * f.throttle;
    f.airX = physics.approach(f.airX, cmd.moveX * norm * top, dt);
    f.airY = physics.approach(f.airY, cmd.moveY * norm * top, dt);
    f.groundX = f.airX + f.wind.x;
    f.groundY = f.airY + f.wind.y;
    f.x += f.groundX * simDt;
    f.y += f.groundY * simDt;
    if (Math.hypot(f.airX, f.airY) > 1) f.heading = Math.atan2(f.airY, f.airX);
  } else {
    f.airX = f.airY = f.groundX = f.groundY = 0;
  }
  // map edge: stop at the wall instead of leaving the city
  const hitX = f.x < 0 || f.x > f.world.width;
  const hitY = f.y < 0 || f.y > f.world.height;
  f.x = clamp(f.x, 0, f.world.width);
  f.y = clamp(f.y, 0, f.world.height);
  if (hitX) f.airX = f.groundX = 0;
  if (hitY) f.airY = f.groundY = 0;

  f.simT += simDt;

  // battery: motors drain it in the air; a solar panel tops it up on the ground
  if (f.alt > TUNING.groundAlt) {
    const before = physics.packStatus(f.battery, f.drone.packs).inUse;
    const drain = physics.drainPerSimSecond(f.drone, {
      airSpeed: Math.hypot(f.airX, f.airY), loadKg, vertical: Math.sign(climb), level: f.level,
    });
    f.battery = Math.max(0, f.battery - drain * simDt);
    const after = physics.packStatus(f.battery, f.drone.packs).inUse;
    if (after > before && f.battery > 0) f.events.push({ type: 'packSwitch', pack: after, packs: f.drone.packs });
    if (f.battery <= 0 && f.status === 'flying') {
      f.status = 'emergency';
      f.events.push({ type: 'batteryDead', solar: canSelfCharge(f) });
    }
  } else {
    f.battery = Math.min(100, f.battery + physics.solarChargeRate(f.drone, f.level) * simDt);
    if (f.status === 'emergency' && f.battery >= TUNING.solarRestartPct) {
      f.status = 'flying';
      f.events.push({ type: 'solarRecovered' });
    }
  }

  if (f.swap && f.rt >= f.swap.eta) deliverSwap(f);

  checkCollisions(f);
  if (f.status === 'ended') return;
  checkNoFly(f);

  if (cmd.action) doAction(f);

  // landing
  if (isLanded(f)) {
    f.autoLand = false;
    if (overWater(f)) { end(f, 'splashed', 'splash'); return; } // nothing to land on
    if (f.phase === 'returning' && atDepot(f)) end(f, 'complete', 'landed');
    // Use the CURRENT status, not `forced` from the start of this step: an air
    // charge may have arrived during this step and ended the emergency.
    // Wait on the ground if a swap is coming or the sun can recharge the panel.
    else if (f.status === 'emergency' && !f.swap && !canSelfCharge(f)) end(f, atDepot(f) ? 'failed' : 'towed');
  }
}

// ---- battery swap --------------------------------------------------------
// The coins are paid by the caller (economy.buyBatterySwap). Here the support
// drone is sent and, after a delay, the battery is added. If the battery died
// meanwhile, the drone lands and waits instead of being towed.

export const canCallSwap = (f) => f.status !== 'ended' && !f.swap;

export function callSwap(f, addPct) {
  if (!canCallSwap(f) || !(addPct > 0)) return false;
  f.swap = { addPct, start: f.rt, eta: f.rt + TUNING.swapDelay };
  f.events.push({ type: 'swapCalled', addPct });
  return true;
}

function deliverSwap(f) {
  f.battery = Math.min(100, f.battery + f.swap.addPct);
  f.swap = null;
  if (f.status === 'emergency') f.status = 'flying';
  f.events.push({ type: 'swapArrived' });
}

// Player gives up (pause menu). Free if still parked at the depot.
export function abortFlight(f) {
  if (f.status === 'ended') return;
  const free = isLanded(f) && atDepot(f);
  end(f, free ? 'aborted' : 'towed', 'aborted');
}

export const drainEvents = (f) => f.events.splice(0, f.events.length);
