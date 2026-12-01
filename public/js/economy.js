// Money rules: buying, trade-in, selling, upgrades, charging, repairs, fines.
// Every function takes a save and returns a NEW save (never edits the old one),
// so the rules are easy to test and the UI can never half-apply a purchase.

import { DRONES, TUNING } from './config.js';

export const droneById = (id) => DRONES.find((d) => d.id === id);
export const ownedIds = (save) => Object.keys(save.owned);
// A newly bought drone: full, undamaged, one pack, solar only if built in.
export const newSlot = (drone) => ({ battery: 100, condition: 100, packs: 1, solar: drone.solarMount === 'builtin' });

// ---- upgrades ----------------------------------------------------------------
export const packPrice = (drone) => Math.max(TUNING.packPriceMin, Math.round(drone.price * TUNING.packPriceRate));
export const solarPrice = (drone) => Math.max(TUNING.solarPriceMin, Math.round(drone.price * TUNING.solarPriceRate));

// Range multiplier for carrying `packs` packs (heavier, so less than packs x).
export const packRangeFactor = (packs) => packs * (1 - TUNING.packMassPenalty * (packs - 1));

// What the drone plus its upgrades cost new (built-in solar is in the price).
const assetValue = (drone, slot) =>
  drone.price + (slot.packs - 1) * packPrice(drone) + (slot.solar && drone.solarMount === 'optional' ? solarPrice(drone) : 0);

// Trade-in pays a fixed share of what drone + upgrades cost; damage lowers it.
export const tradeInValue = (drone, slot) =>
  Math.floor(assetValue(drone, slot) * TUNING.tradeInRate * (1 - TUNING.wornResale * (1 - slot.condition / 100)));

// The drone as it really flies: damage, packs and solar applied to the base
// spec. The flight, the order board and the charging prices all use this copy,
// so an upgrade or a crash changes the game everywhere at once.
export function effectiveDrone(save, droneId) {
  const drone = droneById(droneId);
  const { condition, packs, solar } = save.owned[droneId];
  const wear = 1 - condition / 100;
  const payloadShare = 1 - TUNING.packPayloadCost * (packs - 1) - (solar ? TUNING.solarPayloadCost : 0);
  return {
    ...drone,
    condition,
    packs,
    solar,
    speedKmh: drone.speedKmh * (1 - TUNING.wornSpeed * wear),
    rangeKm: drone.rangeKm * packRangeFactor(packs) * (1 - TUNING.wornRange * wear),
    payloadKg: Math.round(drone.payloadKg * payloadShare * 10) / 10,
    chargeFull: drone.chargeFull * packs, // more energy costs more to charge
  };
}

export const isGrounded = (save, droneId) => save.owned[droneId].condition < TUNING.minFlyCondition;

const clone = (save) => structuredClone(save);

// ---- buying and selling ----------------------------------------------------

// How a purchase would work out, without doing it. Used by the Hangar buttons.
export function quoteBuy(save, droneId, tradeInId = null) {
  const drone = droneById(droneId);
  if (!drone) return { ok: false, reason: 'unknown' };
  if (save.owned[droneId]) return { ok: false, reason: 'owned' };
  let credit = 0;
  if (tradeInId) {
    const old = droneById(tradeInId);
    if (!old || !save.owned[tradeInId] || tradeInId === droneId) return { ok: false, reason: 'badTradeIn' };
    credit = tradeInValue(old, save.owned[tradeInId]);
  }
  const cost = drone.price - credit;
  const shortfall = Math.max(0, cost - save.coins);
  return shortfall > 0 ? { ok: false, reason: 'insufficient', cost, credit, shortfall } : { ok: true, cost, credit };
}

export function buy(save, droneId, tradeInId = null) {
  const quote = quoteBuy(save, droneId, tradeInId);
  if (!quote.ok) return quote;
  const next = clone(save);
  next.coins -= quote.cost; // negative cost (downgrade) returns the difference
  if (tradeInId) {
    delete next.owned[tradeInId];
  }
  next.owned[droneId] = newSlot(droneById(droneId));
  next.active = droneId;
  return { ...quote, save: next };
}

export function canSell(save, droneId) {
  if (!save.owned[droneId]) return { ok: false, reason: 'notOwned' };
  if (ownedIds(save).length < 2) return { ok: false, reason: 'lastDrone' };
  return { ok: true, value: tradeInValue(droneById(droneId), save.owned[droneId]) };
}

export function sell(save, droneId) {
  const check = canSell(save, droneId);
  if (!check.ok) return check;
  const next = clone(save);
  next.coins += check.value;
  delete next.owned[droneId];
  if (next.active === droneId) {
    next.active = ownedIds(next).sort((a, b) => droneById(b).price - droneById(a).price)[0];
  }
  return { ok: true, value: check.value, save: next };
}

export function select(save, droneId) {
  if (!save.owned[droneId]) return { ok: false, reason: 'notOwned' };
  return { ok: true, save: { ...clone(save), active: droneId } };
}

// Add one battery pack. It arrives fully charged, so the % of the bigger
// battery is recalculated: 60% of 1 pack + a full pack = 80% of 2 packs.
export function quotePack(save, droneId) {
  const drone = droneById(droneId);
  const slot = save.owned[droneId];
  if (!drone || !slot) return { ok: false, reason: 'notOwned' };
  if (slot.packs >= drone.maxPacks) return { ok: false, reason: 'max' };
  const cost = packPrice(drone);
  return save.coins < cost ? { ok: false, reason: 'insufficient', cost, shortfall: cost - save.coins } : { ok: true, cost };
}

export function buyPack(save, droneId) {
  const quote = quotePack(save, droneId);
  if (!quote.ok) return quote;
  const next = clone(save);
  const slot = next.owned[droneId];
  slot.battery = (slot.battery * slot.packs + 100) / (slot.packs + 1);
  slot.packs += 1;
  next.coins -= quote.cost;
  return { ...quote, save: next };
}

export function quoteSolar(save, droneId) {
  const drone = droneById(droneId);
  const slot = save.owned[droneId];
  if (!drone || !slot) return { ok: false, reason: 'notOwned' };
  if (drone.solarMount === 'none') return { ok: false, reason: 'tooSmall' };
  if (slot.solar) return { ok: false, reason: 'installed' };
  const cost = solarPrice(drone);
  return save.coins < cost ? { ok: false, reason: 'insufficient', cost, shortfall: cost - save.coins } : { ok: true, cost };
}

export function buySolar(save, droneId) {
  const quote = quoteSolar(save, droneId);
  if (!quote.ok) return quote;
  const next = clone(save);
  next.owned[droneId].solar = true;
  next.coins -= quote.cost;
  return { ...quote, save: next };
}

// ---- charging and repairing -------------------------------------------------
// Both work the same way: a slot field (battery or condition, 0-100) is topped
// up, each % has a price, and a poor player gets as much as they can afford.

// Prices are worked out on the effective drone, so extra packs cost more to charge.
const fullRepairPrice = (drone) => TUNING.repairBase + drone.price * TUNING.repairRate;
const SERVICES = {
  charge: { field: 'battery', fullPrice: (drone) => drone.chargeFull, floor: () => TUNING.emergencyBatteryPct },
  repair: { field: 'condition', fullPrice: fullRepairPrice, floor: () => TUNING.minFlyCondition },
};

function topUpCost(fullPrice, from, to) {
  const missing = to - from;
  return missing <= 0 ? 0 : Math.max(1, Math.ceil((missing / 100) * fullPrice - 1e-9));
}

function topUp(service, save, droneId, target) {
  const { field, fullPrice } = SERVICES[service];
  const slot = save.owned[droneId];
  if (!slot) return { ok: false, reason: 'notOwned' };
  const drone = effectiveDrone(save, droneId);
  if (slot[field] >= target) return { ok: false, reason: 'full' };
  const price = fullPrice(drone);
  const affordablePct = price > 0 ? Math.floor((save.coins * 100) / price) : Infinity;
  const addPct = Math.min(target - slot[field], affordablePct);
  if (addPct < 1) return { ok: false, reason: 'noCoins' };
  const spent = Math.min(topUpCost(price, slot[field], slot[field] + addPct), save.coins);
  const next = clone(save);
  next.coins -= spent;
  next.owned[droneId][field] = Math.min(100, slot[field] + addPct);
  return { ok: true, spent, save: next };
}

// Safety net: with no coins the game would be stuck (battery empty, or drone
// grounded). Then one free top-up to the minimum usable level is given.
function emergencyNeeded(service, save, droneId) {
  const { field, fullPrice, floor } = SERVICES[service];
  const slot = save.owned[droneId];
  if (!slot) return false;
  const drone = effectiveDrone(save, droneId);
  return slot[field] < floor() && save.coins < topUpCost(fullPrice(drone), slot[field], floor());
}

function emergencyTopUp(service, save, droneId) {
  if (!emergencyNeeded(service, save, droneId)) return { ok: false, reason: 'notNeeded' };
  const { field, floor } = SERVICES[service];
  const next = clone(save);
  next.owned[droneId][field] = floor();
  return { ok: true, save: next };
}

export const chargeCost = (drone, from, to = 100) => topUpCost(drone.chargeFull, from, to);
export const repairCost = (drone, from, to = 100) => topUpCost(fullRepairPrice(drone), from, to);
export const charge = (save, droneId, target = 100) => topUp('charge', save, droneId, target);
export const repair = (save, droneId, target = 100) => topUp('repair', save, droneId, target);
export const emergencyChargeAvailable = (save, droneId) => emergencyNeeded('charge', save, droneId);
export const emergencyRepairAvailable = (save, droneId) => emergencyNeeded('repair', save, droneId);
export const emergencyCharge = (save, droneId) => emergencyTopUp('charge', save, droneId);
export const emergencyRepair = (save, droneId) => emergencyTopUp('repair', save, droneId);

// A crash damages the drone instead of charging an instant fee.
export function applyCrash(save, droneId) {
  const next = clone(save);
  const slot = next.owned[droneId];
  const before = slot.condition;
  slot.condition = Math.max(0, before - TUNING.crashDamage);
  return { save: next, lost: before - slot.condition, condition: slot.condition };
}

// Battery swap: a support drone brings a fresh battery while you fly. Battery lives in the flight, not the
// save, so the current level is passed in. Charges as much as the player can
// afford (like the depot), but each % costs more and there is a call-out fee.
export function quoteBatterySwap(save, droneId, battery) {
  if (!save.owned[droneId]) return { ok: false, reason: 'notOwned' };
  const drone = effectiveDrone(save, droneId);
  const missing = Math.floor(100 - battery);
  if (missing < TUNING.swapMinPct) return { ok: false, reason: 'full' };
  const perPct = (drone.chargeFull * TUNING.swapRate) / 100;
  const priceOf = (pct) => TUNING.swapCallout + Math.ceil(pct * perPct - 1e-9);
  const affordable = Math.min(missing, Math.floor((save.coins - TUNING.swapCallout) / perPct));
  if (affordable < TUNING.swapMinPct) return { ok: false, reason: 'noCoins', cost: priceOf(missing) };
  return { ok: true, addPct: affordable, cost: priceOf(affordable), partial: affordable < missing };
}

export function buyBatterySwap(save, droneId, battery) {
  const quote = quoteBatterySwap(save, droneId, battery);
  if (!quote.ok) return quote;
  return { ...quote, save: addCoins(save, -quote.cost) };
}

// ---- money in and out ------------------------------------------------------

export function addCoins(save, amount) {
  const next = clone(save);
  next.coins = Math.max(0, next.coins + Math.round(amount));
  return next;
}

// Fines can never take more than the player has, so coins never go negative.
export const towFee = (save) => Math.min(save.coins, TUNING.towFee);
