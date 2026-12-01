import test from 'node:test';
import assert from 'node:assert/strict';
import { sanitizeSave, defaultSave, createStore } from '../public/js/store.js';
import { LEVELS } from '../public/js/config.js';

test('garbage in, a valid save out', () => {
  assert.deepEqual(sanitizeSave(null), defaultSave());
  assert.deepEqual(sanitizeSave('hello'), defaultSave());
  const s = sanitizeSave({ coins: -50, owned: { fakeDrone: { battery: 5 } }, active: 'fakeDrone', unlocked: 999, progress: { 1: 'x' } });
  assert.equal(s.coins, 0);
  assert.deepEqual(Object.keys(s.owned), ['sparrow']);
  assert.equal(s.active, 'sparrow');
  assert.equal(s.unlocked, LEVELS.length);
  assert.equal(s.progress[1], 0);
});

test('battery is clamped and the active drone must be owned', () => {
  const s = sanitizeSave({ coins: 10, owned: { kite: { battery: 500 } }, active: 'osprey' });
  assert.equal(s.owned.kite.battery, 100);
  assert.equal(s.active, 'kite');
});

test('store round-trips and survives a corrupted value', () => {
  const memory = new Map();
  const storage = { getItem: (k) => memory.get(k) ?? null, setItem: (k, v) => memory.set(k, v) };
  const store = createStore(storage);
  const save = { ...defaultSave(), coins: 777 };
  store.save(save);
  assert.equal(store.load().coins, 777);
  memory.set('dronedash.save.v1', '{not json');
  assert.deepEqual(store.load(), defaultSave());
});

test('upgrades are validated: pack count capped, solar only where it fits', () => {
  const s = sanitizeSave({ owned: { sparrow: { packs: 9, solar: true }, condor: { packs: 2, solar: false } }, active: 'condor' });
  assert.equal(s.owned.sparrow.packs, 2);
  assert.equal(s.owned.sparrow.solar, false); // too small for solar
  assert.equal(s.owned.condor.solar, true); // built in, cannot be removed
});

test('saved missions keep only numbers, never text or rewards', () => {
  const s = sanitizeSave({ xp: 50, missions: { day: '2026-12-01', basis: 2, list: [{ progress: 2, reward: 99999, kind: '<img>' }] } });
  assert.equal(s.xp, 50);
  assert.deepEqual(s.missions.list, [{ progress: 2 }]);
});
