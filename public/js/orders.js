// Orders: what customers ask for, whether your drone can do it, and the pay.

import { TUNING, DRONES } from './config.js';
import { dist } from './math.js';
import { createRng } from './rng.js';
import { estimateTrip } from './physics.js';
import { findPlace } from './world.js';
import { chargeCost } from './economy.js';

export const ITEMS = Object.freeze([
  { id: 'docs', name: 'Documents', icon: '📄', min: 0.2, max: 0.5, fragile: false },
  { id: 'rolex', name: 'Rolex lunch', icon: '🌯', min: 0.4, max: 0.8, fragile: false },
  { id: 'medicine', name: 'Medicine', icon: '💊', min: 0.3, max: 1, fragile: false },
  { id: 'phone', name: 'Phone', icon: '📱', min: 0.3, max: 0.6, fragile: true },
  { id: 'groceries', name: 'Groceries', icon: '🛒', min: 2, max: 6, fragile: false },
  { id: 'laptop', name: 'Laptop', icon: '💻', min: 1.5, max: 3, fragile: true },
  { id: 'vaccines', name: 'Vaccine cooler', icon: '🧊', min: 2, max: 5, fragile: true },
  { id: 'parts', name: 'Spare parts', icon: '⚙️', min: 4, max: 10, fragile: false },
  { id: 'generator', name: 'Generator part', icon: '🔧', min: 8, max: 16, fragile: false },
  { id: 'solar', name: 'Solar panel', icon: '☀️', min: 12, max: 24, fragile: true },
]);

export const safeDropHeight = (order) => (order.fragile ? TUNING.fragileDropAlt : TUNING.safeDropAlt);

// Straight-line legs of a full job: depot -> pickup -> drop -> depot.
export function legsOf(order, world) {
  const from = findPlace(world, order.fromId);
  const to = findPlace(world, order.toId);
  return [
    { meters: dist(world.depot, from), loadKg: 0 },
    { meters: dist(from, to), loadKg: order.weight },
    { meters: dist(to, world.depot), loadKg: 0 },
  ];
}

function makeOrder(rng, level, world, fromId, toId, item) {
  const weight = Math.round(rng.range(item.min, Math.min(item.max, level.maxWeight)) * 10) / 10;
  const order = {
    id: `o${Math.floor(rng.next() * 1e9).toString(36)}`,
    itemId: item.id, itemName: item.name, icon: item.icon, fragile: item.fragile,
    weight: Math.max(0.1, weight), fromId, toId,
  };
  const legs = legsOf(order, world);
  order.toPickupM = legs[0].meters;
  order.carryM = legs[1].meters;
  order.tripM = legs.reduce((sum, l) => sum + l.meters, 0);
  order.expressSec = Math.round((legs[0].meters + legs[1].meters) / TUNING.expressMetersPerSec);
  return order;
}

const itemPool = (level, fragile) => ITEMS.filter((i) => i.min <= level.maxWeight && i.fragile === fragile);

// The fixed order used by the tutorial.
export function tutorialOrder(world) {
  const rng = createRng(7);
  return makeOrder(rng, { maxWeight: 1 }, world, 'p0', 'p1', ITEMS[0]);
}

// Builds the order board. The FIRST order is always doable by the level's
// drone, so the player can never be stuck with nothing to fly.
export function generateOrders(level, world, seed) {
  const rng = createRng(seed);
  const orders = [];
  const places = world.places;
  const starter = DRONES.find((d) => d.id === level.easyDrone) ?? DRONES[0];
  const [minLeg, maxLeg] = level.tripRangeM;

  const pairs = [];
  for (const a of places) for (const b of places) {
    if (a.id === b.id) continue;
    const leg = dist(a, b);
    if (leg >= minLeg && leg <= maxLeg) pairs.push([a.id, b.id]);
  }
  if (!pairs.length) return orders;

  const easyItems = ITEMS.filter((i) => i.max <= 1 && !i.fragile);
  let best = null;
  for (const [fromId, toId] of rng.shuffle(pairs)) {
    const order = makeOrder(rng, level, world, fromId, toId, rng.pick(easyItems));
    const need = estimateTrip(starter, legsOf(order, world), level).percent + TUNING.reservePct;
    if (!best || need < best.need) best = { order, need };
    if (need <= 85) break;
  }
  orders.push(best.order);

  while (orders.length < level.orderCount) {
    const [fromId, toId] = rng.pick(pairs);
    const wantFragile = rng.chance(level.fragileChance);
    let pool = itemPool(level, wantFragile);
    if (!pool.length) pool = itemPool(level, false);
    orders.push(makeOrder(rng, level, world, fromId, toId, rng.pick(pool)));
  }
  return orders;
}

// Can this drone, with this much battery, take this order? Returns the reasons if not.
export function assessOrder(order, drone, battery, world, level) {
  const estimate = estimateTrip(drone, legsOf(order, world), level);
  const needPct = estimate.percent + TUNING.reservePct;
  const reasons = [];
  if ((drone.condition ?? 100) < TUNING.minFlyCondition) reasons.push({ code: 'damaged' });
  if (order.weight > drone.payloadKg) reasons.push({ code: 'weight', max: drone.payloadKg });
  if (needPct > 100) reasons.push({ code: 'range', needPct });
  else if (needPct > battery) reasons.push({ code: 'battery', needPct, have: Math.floor(battery) });
  return { ok: reasons.length === 0, reasons, needPct, seconds: estimate.seconds };
}

const baseReward = (order, levelIndex) =>
  Math.round(
    (TUNING.baseReward + TUNING.rewardPerKm * (order.carryM / 1000) + TUNING.rewardPerKg * order.weight) *
      (1 + TUNING.levelBonus * levelIndex),
  );

// Pay shown on the order board (before bonuses that depend on how you fly).
export const previewReward = (order, levelIndex) => Math.round(baseReward(order, levelIndex) * (order.fragile ? 1.25 : 1));

// perf = { precision (0 = centre, 1 = edge), height (m), simSeconds, noFlyHit, rankBonus? }
// flags say what the player achieved, for XP and daily missions.
export function computeReward(order, level, perf) {
  const base = baseReward(order, level.id - 1);
  const lines = [{ label: 'Delivery', amount: base }];
  const bonus = (label, rate) => lines.push({ label, amount: Math.round(base * rate) });
  const flags = {
    onTime: perf.simSeconds <= order.expressSec,
    bullseye: perf.precision <= 0.25,
    gentle: perf.height <= safeDropHeight(order) / 2,
  };
  if (order.fragile) bonus('Fragile handling', 0.25);
  if (level.rush) {
    if (flags.onTime) bonus('Rush hour: on time', TUNING.rushOnTimeBonus);
    else bonus('Rush hour: late', -TUNING.rushLatePenalty);
  } else if (flags.onTime) bonus('Express (on time)', 0.2);
  if (flags.bullseye) bonus('Bullseye drop', 0.1);
  if (flags.gentle) bonus('Gentle drop', 0.05);
  if (perf.noFlyHit) bonus('No-fly zone penalty', -0.25);
  if (perf.rankBonus) bonus('Pilot rank bonus', perf.rankBonus);
  return { lines, flags, total: Math.max(1, lines.reduce((sum, l) => sum + l.amount, 0)) };
}

// Can this order be flown now, or after a depot charge the player can afford?
// Returns { order, chargeCost } or null.
export function planJob({ order, drone, battery, coins, world, level }) {
  if (assessOrder(order, drone, battery, world, level).ok) return { order, chargeCost: 0 };
  const cost = chargeCost(drone, battery, 100);
  return coins >= cost && assessOrder(order, drone, 100, world, level).ok ? { order, chargeCost: cost } : null;
}

// Best next order after a trip: orders that need no charge first, then the
// highest pay.
export function pickNextJob({ orders, ...context }) {
  const reward = (job) => previewReward(job.order, context.level.id - 1);
  return orders
    .map((order) => planJob({ order, ...context }))
    .filter(Boolean)
    .sort((a, b) => (a.chargeCost > 0) - (b.chargeCost > 0) || reward(b) - reward(a))[0] ?? null;
}
