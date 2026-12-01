import test from 'node:test';
import assert from 'node:assert/strict';
import * as P from '../public/js/progress.js';
import { LEVELS } from '../public/js/config.js';

test('rank grows with XP and adds pay', () => {
  assert.equal(P.rankOf(0).name, 'Trainee');
  assert.equal(P.rankOf(0).payBonus, 0);
  assert.equal(P.rankOf(120).name, 'Courier');
  assert.ok(Math.abs(P.rankOf(350).payBonus - 0.06) < 1e-9);
  assert.equal(P.rankOf(999999).next, null);
  assert.ok(P.rankOf(60).fraction > 0.4 && P.rankOf(60).fraction < 0.6);
});

test('XP rewards distance and good flying', () => {
  const order = { carryM: 2000, fragile: true };
  assert.ok(P.xpForDelivery(order, { onTime: true, bullseye: true }) > P.xpForDelivery(order, {}));
});

test('stars: goal = 1 star, 2x goal = 2, 4x goal = 3', () => {
  const level = LEVELS[1]; // goal 3
  assert.equal(P.starsFor(level, 2), 0);
  assert.equal(P.starsFor(level, 3), 1);
  assert.equal(P.starsFor(level, 6), 2);
  assert.equal(P.starsFor(level, 12), 3);
  assert.equal(P.nextStarIn(level, 4), 2);
  assert.equal(P.nextStarIn(level, 12), null);
  assert.equal(P.maxStars(), LEVELS.length * 3);
});

test('daily missions: same day = same missions, 3 different kinds, only open districts', () => {
  const a = P.dailyMissions('2026-12-01', 3);
  assert.deepEqual(a, P.dailyMissions('2026-12-01', 3));
  assert.notDeepEqual(a.list, P.dailyMissions('2026-12-02', 3).list);
  assert.equal(new Set(a.list.map((m) => m.kind)).size, 3);
  for (let d = 1; d <= 28; d++) {
    for (const m of P.dailyMissions(`2026-11-${String(d).padStart(2, '0')}`, 2).list) {
      if (m.kind === 'district') assert.ok(m.levelId <= 2);
      assert.notEqual(m.kind, 'fragile'); // fragile parcels start at district 4
      assert.ok(m.reward > 0 && P.missionText(m).length > 0);
    }
  }
});

test('a mission completes and pays exactly once', () => {
  let missions = { day: 'x', basis: 1, list: [{ id: 'm', kind: 'deliver', target: 2, progress: 0, reward: 30 }] };
  const delivery = { levelId: 1, fragile: false, bullseye: false, onTime: false, coins: 40 };
  let r = P.recordDelivery(missions, delivery);
  assert.equal(r.completed.length, 0);
  r = P.recordDelivery(r.missions, delivery);
  assert.equal(r.completed.length, 1);
  r = P.recordDelivery(r.missions, delivery);
  assert.equal(r.completed.length, 0);
  assert.equal(r.missions.list[0].progress, 2);
});

test('unlocking a district mid-day does not reshuffle today\'s missions', () => {
  const morning = P.dailyMissions('2026-12-01', 2);
  morning.list[0].progress = 1;
  const later = P.sanitizeMissions(morning, '2026-12-01', 5);
  assert.deepEqual(later.list.map((m) => m.kind), morning.list.map((m) => m.kind));
  assert.equal(later.list[0].progress, Math.min(1, later.list[0].target));
  assert.equal(P.sanitizeMissions(morning, '2026-12-02', 5).day, '2026-12-02'); // new day, new missions
});
