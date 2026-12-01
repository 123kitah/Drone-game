import test from 'node:test';
import assert from 'node:assert/strict';
import * as E from '../public/js/economy.js';
import { defaultSave } from '../public/js/store.js';
import { DRONES } from '../public/js/config.js';

const withState = (patch) => ({ ...defaultSave(), ...patch });

test('cannot buy without enough coins', () => {
  const r = E.buy(withState({ coins: 100 }), 'kite');
  assert.equal(r.ok, false);
  assert.equal(r.reason, 'insufficient');
  assert.equal(r.shortfall, 300);
});

test('buying deducts coins and gives a full battery', () => {
  const r = E.buy(withState({ coins: 500 }), 'kite');
  assert.equal(r.ok, true);
  assert.equal(r.save.coins, 100);
  assert.equal(r.save.owned.kite.battery, 100);
  assert.equal(r.save.active, 'kite');
});

test('buy never edits the old save', () => {
  const before = withState({ coins: 500 });
  E.buy(before, 'kite');
  assert.equal(before.coins, 500);
  assert.equal(before.owned.kite, undefined);
});

test('the only drone cannot be sold', () => {
  const r = E.sell(defaultSave(), 'sparrow');
  assert.equal(r.ok, false);
  assert.equal(r.reason, 'lastDrone');
});

test('selling pays the trade-in rate and re-picks the active drone', () => {
  const save = withState({ coins: 0, owned: { sparrow: { battery: 100, condition: 100, packs: 1, solar: false }, falcon: { battery: 50, condition: 100, packs: 1, solar: false } }, active: 'falcon' });
  const r = E.sell(save, 'falcon');
  assert.equal(r.save.coins, Math.floor(1100 * 0.55));
  assert.equal(r.save.active, 'sparrow');
});

test("owner's example: trade-in is refused when coins + trade-in value is not enough", () => {
  // Own an Osprey (2600, trade-in 1430). Want an Atlas (13000) with 2000 coins.
  const save = withState({ coins: 2000, owned: { osprey: { battery: 100, condition: 100, packs: 1, solar: false } }, active: 'osprey' });
  const q = E.quoteBuy(save, 'atlas', 'osprey');
  assert.equal(q.ok, false);
  assert.equal(q.shortfall, 13000 - 1430 - 2000);
  assert.equal(E.buy(save, 'atlas', 'osprey').ok, false); // and nothing is sold
});

test('trade-in works when the total is enough, and removes the old drone', () => {
  const save = withState({ coins: 2000, owned: { kite: { battery: 100, condition: 100, packs: 1, solar: false } }, active: 'kite' });
  const r = E.buy(save, 'falcon', 'kite'); // 1100 - 220 = 880
  assert.equal(r.ok, true);
  assert.equal(r.save.coins, 2000 - 880);
  assert.equal(r.save.owned.kite, undefined);
  assert.ok(r.save.owned.falcon);
});

test('charging costs coins, is partial when poor, and is at least 1 coin', () => {
  const sparrow = DRONES[0];
  assert.equal(E.chargeCost(sparrow, 99), 1);
  assert.equal(E.chargeCost(sparrow, 0), 2);
  const poor = withState({ coins: 1, owned: { sparrow: { battery: 0, condition: 100, packs: 1, solar: false } } });
  const r = E.charge(poor, 'sparrow');
  assert.equal(r.ok, true);
  assert.equal(r.save.coins, 0);
  assert.equal(r.save.owned.sparrow.battery, 50);
});

test('emergency charge only helps when the player is truly stuck', () => {
  const rich = withState({ coins: 50, owned: { sparrow: { battery: 5, condition: 100, packs: 1, solar: false } } });
  assert.equal(E.emergencyChargeAvailable(rich, 'sparrow'), false);
  const stuck = withState({ coins: 0, owned: { sparrow: { battery: 5, condition: 100, packs: 1, solar: false } } });
  assert.equal(E.emergencyChargeAvailable(stuck, 'sparrow'), true);
  assert.equal(E.emergencyCharge(stuck, 'sparrow').save.owned.sparrow.battery, 30);
});

test('fines never push coins below zero', () => {
  const broke = withState({ coins: 3 });
  assert.equal(E.towFee(broke), 3);
  assert.equal(E.addCoins(broke, -100).coins, 0);
});

test('battery swap costs more than charging at the depot', () => {
  const save = withState({ coins: 500 });
  const air = E.quoteBatterySwap(save, 'sparrow', 0);
  assert.equal(air.ok, true);
  assert.equal(air.addPct, 100);
  assert.equal(air.cost, 10 + 6); // call-out + 3x the 2-coin depot price
  assert.ok(air.cost > E.chargeCost(DRONES[0], 0));
});

test('battery swap is partial when coins are short, refused when far too short', () => {
  const partial = E.quoteBatterySwap(withState({ coins: 13 }), 'sparrow', 0);
  assert.equal(partial.ok, true);
  assert.equal(partial.addPct, 50);
  assert.equal(partial.cost, 13);
  assert.equal(partial.partial, true);
  const broke = E.quoteBatterySwap(withState({ coins: 10 }), 'sparrow', 0);
  assert.equal(broke.ok, false);
  assert.equal(broke.reason, 'noCoins');
});

test('battery swap is refused when the battery is nearly full', () => {
  assert.equal(E.quoteBatterySwap(withState({ coins: 500 }), 'sparrow', 95).reason, 'full');
});

test('buying a battery swap takes coins but leaves the saved battery alone', () => {
  const save = withState({ coins: 100 });
  const r = E.buyBatterySwap(save, 'sparrow', 20);
  assert.equal(r.save.coins, 100 - r.cost);
  assert.equal(r.save.owned.sparrow.battery, 100); // the flight owns the live battery
  assert.equal(save.coins, 100);
});

test('a crash costs condition, not coins', () => {
  const save = withState({ coins: 50 });
  const crash = E.applyCrash(save, 'sparrow');
  assert.equal(crash.condition, 60);
  assert.equal(crash.lost, 40);
  assert.equal(crash.save.coins, 50);
  assert.equal(E.applyCrash(E.applyCrash(crash.save, 'sparrow').save, 'sparrow').condition, 0); // never below 0
});

test('a damaged drone is slower, flies shorter, sells for less and can be grounded', () => {
  const save = withState({ coins: 0, owned: { sparrow: { battery: 100, condition: 100, packs: 1, solar: false }, falcon: { battery: 100, condition: 20, packs: 1, solar: false } }, active: 'falcon' });
  const worn = E.effectiveDrone(save, 'falcon');
  assert.ok(worn.speedKmh < DRONES[2].speedKmh && worn.rangeKm < DRONES[2].rangeKm);
  assert.ok(E.tradeInValue(DRONES[2], { condition: 20, packs: 1, solar: false }) < E.tradeInValue(DRONES[2], { condition: 100, packs: 1, solar: false }));
  assert.equal(E.canSell(save, 'falcon').value, E.tradeInValue(DRONES[2], save.owned.falcon));
  assert.equal(E.isGrounded(save, 'falcon'), true);
});

test('repair costs coins (even for the free starter drone) and is partial when poor', () => {
  const sparrow = DRONES[0];
  assert.equal(E.repairCost(sparrow, 60), 8); // 40% of the 20-coin base
  assert.ok(E.repairCost(DRONES[5], 60) > E.repairCost(sparrow, 60)); // big drones cost more to fix
  const r = E.repair(withState({ coins: 4, owned: { sparrow: { battery: 100, condition: 60, packs: 1, solar: false } } }), 'sparrow');
  assert.equal(r.ok, true);
  assert.equal(r.save.owned.sparrow.condition, 80);
  assert.equal(r.save.coins, 0);
});

test('emergency repair only when grounded and broke', () => {
  const broke = withState({ coins: 0, owned: { sparrow: { battery: 100, condition: 0, packs: 1, solar: false } } });
  assert.equal(E.emergencyRepairAvailable(broke, 'sparrow'), true);
  assert.equal(E.emergencyRepair(broke, 'sparrow').save.owned.sparrow.condition, 25);
  const rich = withState({ coins: 100, owned: { sparrow: { battery: 100, condition: 0, packs: 1, solar: false } } });
  assert.equal(E.emergencyRepairAvailable(rich, 'sparrow'), false);
});

test('an extra battery pack: more range (not double), less payload, dearer charging', () => {
  const save = withState({ coins: 1000 });
  const r = E.buyPack(save, 'sparrow');
  assert.equal(r.ok, true);
  assert.equal(r.save.coins, 1000 - 80);
  const one = E.effectiveDrone(save, 'sparrow');
  const two = E.effectiveDrone(r.save, 'sparrow');
  assert.ok(two.rangeKm > one.rangeKm * 1.7 && two.rangeKm < one.rangeKm * 2);
  assert.ok(two.payloadKg < one.payloadKg);
  assert.equal(two.chargeFull, one.chargeFull * 2);
  assert.equal(E.buyPack(r.save, 'sparrow').reason, 'max'); // sparrow holds 2 packs
});

test('a new pack arrives charged: 60% of 1 pack + a full pack = 80% of 2', () => {
  const save = withState({ coins: 1000, owned: { sparrow: { battery: 60, condition: 100, packs: 1, solar: false } } });
  assert.equal(E.buyPack(save, 'sparrow').save.owned.sparrow.battery, 80);
});

test('solar: refused on small drones, sold for mid drones, built into big ones', () => {
  assert.equal(E.quoteSolar(withState({ coins: 9999 }), 'sparrow').reason, 'tooSmall');
  const falcon = withState({ coins: 9999, owned: { falcon: { battery: 100, condition: 100, packs: 1, solar: false } }, active: 'falcon' });
  const fitted = E.buySolar(falcon, 'falcon');
  assert.equal(fitted.ok, true);
  assert.equal(E.effectiveDrone(fitted.save, 'falcon').solar, true);
  assert.equal(E.buySolar(fitted.save, 'falcon').reason, 'installed');
  assert.equal(E.newSlot(DRONES[4]).solar, true); // Condor comes with one
});

test('upgrades raise the trade-in value', () => {
  const plain = { condition: 100, packs: 1, solar: false };
  assert.ok(E.tradeInValue(DRONES[2], { ...plain, packs: 2, solar: true }) > E.tradeInValue(DRONES[2], plain));
});
