// Long-term goals that keep the game going after a district is finished:
//  - pilot rank: XP from every delivery; each rank pays a bit more
//  - district stars: 1-3 stars from how many deliveries you made there
//  - daily missions: 3 small goals that change every day and pay coins
// Pure functions: no DOM, no clock. The caller passes today's date.

import { LEVELS, TUNING } from './config.js';
import { createRng } from './rng.js';

// ---- pilot rank ------------------------------------------------------------

export const RANKS = Object.freeze([
  { name: 'Trainee', xp: 0 },
  { name: 'Courier', xp: 120 },
  { name: 'Pilot', xp: 350 },
  { name: 'Senior Pilot', xp: 800 },
  { name: 'Captain', xp: 1600 },
  { name: 'Ace', xp: 3000 },
  { name: 'Legend', xp: 5000 },
]);

export function rankOf(xp) {
  let index = 0;
  while (index + 1 < RANKS.length && xp >= RANKS[index + 1].xp) index++;
  const here = RANKS[index];
  const next = RANKS[index + 1] ?? null;
  return {
    index,
    name: here.name,
    next,
    fraction: next ? (xp - here.xp) / (next.xp - here.xp) : 1,
    payBonus: index * TUNING.rankPayBonus,
  };
}

// flags come from orders.computeReward: { onTime, bullseye, gentle }
export function xpForDelivery(order, flags) {
  return Math.round(
    10 + 6 * (order.carryM / 1000) + (order.fragile ? 5 : 0) + (flags.onTime ? 5 : 0) + (flags.bullseye ? 5 : 0),
  );
}

// ---- district stars ----------------------------------------------------------

export const starThresholds = (level) => [level.goal, level.goal * 2, level.goal * 4];
export const starsFor = (level, deliveries) => starThresholds(level).filter((t) => deliveries >= t).length;

// Deliveries still needed for the next star (null when all 3 are earned).
export function nextStarIn(level, deliveries) {
  const next = starThresholds(level).find((t) => deliveries < t);
  return next == null ? null : next - deliveries;
}

export const totalStars = (progress) => LEVELS.reduce((sum, level) => sum + starsFor(level, progress[level.id] ?? 0), 0);
export const maxStars = () => LEVELS.length * 3;

// ---- daily missions ----------------------------------------------------------

// count: [min, max] target; pay: coins per unit of target.
const MISSION_KINDS = {
  deliver: { count: [3, 6], pay: 12 },
  fragile: { count: [1, 3], pay: 30, minUnlocked: 4 },
  bullseye: { count: [2, 4], pay: 18 },
  onTime: { count: [2, 4], pay: 18 },
  earn: { count: [3, 8], step: 50, pay: 0.3 },
  district: { count: [2, 4], pay: 20 },
};

export function missionText(mission) {
  const n = mission.target;
  switch (mission.kind) {
    case 'deliver': return `Deliver ${n} parcels`;
    case 'fragile': return `Deliver ${n} fragile parcel${n > 1 ? 's' : ''}`;
    case 'bullseye': return `Make ${n} bullseye drops`;
    case 'onTime': return `Deliver ${n} parcels on time`;
    case 'earn': return `Earn ${n} coins from deliveries`;
    case 'district': return `Make ${n} deliveries in ${LEVELS[mission.levelId - 1].name}`;
    default: return 'Mission';
  }
}

const hashDay = (day) => [...day].reduce((h, c) => (Math.imul(h, 31) + c.charCodeAt(0)) >>> 0, 7);

// The same day always gives the same 3 missions. Rewards grow as more
// districts are unlocked, so missions stay worth doing. `basis` (the unlock
// count they were made from) is saved, so unlocking a district mid-day does
// not reshuffle today's missions.
export function dailyMissions(day, unlocked) {
  const rng = createRng(hashDay(day));
  const kinds = Object.keys(MISSION_KINDS).filter((k) => unlocked >= (MISSION_KINDS[k].minUnlocked ?? 1));
  const scale = 1 + 0.25 * (unlocked - 1);
  const list = rng.shuffle(kinds).slice(0, 3).map((kind, i) => {
    const spec = MISSION_KINDS[kind];
    const target = rng.int(...spec.count) * (spec.step ?? 1);
    const mission = { id: `${day}-${i}`, kind, target, progress: 0, reward: Math.round(target * spec.pay * scale) };
    if (kind === 'district') mission.levelId = rng.int(1, unlocked);
    return mission;
  });
  return { day, basis: unlocked, list };
}

// How much a delivery moves a mission forward.
function stepOf(mission, delivery) {
  switch (mission.kind) {
    case 'deliver': return 1;
    case 'fragile': return delivery.fragile ? 1 : 0;
    case 'bullseye': return delivery.bullseye ? 1 : 0;
    case 'onTime': return delivery.onTime ? 1 : 0;
    case 'earn': return delivery.coins;
    case 'district': return delivery.levelId === mission.levelId ? 1 : 0;
    default: return 0;
  }
}

// delivery = { levelId, fragile, bullseye, onTime, coins }
// Returns the updated missions and those completed by THIS delivery (each
// mission completes, and pays, exactly once).
export function recordDelivery(missions, delivery) {
  const completed = [];
  const list = missions.list.map((m) => {
    if (m.progress >= m.target) return m;
    const progress = Math.min(m.target, m.progress + stepOf(m, delivery));
    if (progress >= m.target) completed.push({ ...m, progress });
    return { ...m, progress };
  });
  return { missions: { ...missions, list }, completed };
}

// Validates missions read from storage; anything odd is replaced by fresh ones.
export function sanitizeMissions(raw, day, unlocked) {
  if (!raw || raw.day !== day || !Array.isArray(raw.list)) return dailyMissions(day, unlocked);
  const basis = Number.isInteger(raw.basis) ? Math.max(1, Math.min(unlocked, raw.basis)) : unlocked;
  const fresh = dailyMissions(day, basis);
  if (raw.list.length !== fresh.list.length) return fresh;
  const list = fresh.list.map((m, i) => {
    const saved = raw.list[i];
    const progress = Number.isFinite(saved?.progress) ? Math.max(0, Math.min(m.target, Math.floor(saved.progress))) : 0;
    return { ...m, progress };
  });
  return { day, basis, list };
}
