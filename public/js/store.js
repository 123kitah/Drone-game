// Saving and loading. localStorage can be missing, full, or edited by hand, so
// everything read from it goes through sanitizeSave().

import { DRONES, LEVELS, TUNING } from './config.js';
import { clamp } from './math.js';
import { newSlot } from './economy.js';

const KEY = 'dronedash.save.v1';

export const defaultSave = () => ({
  v: 1,
  coins: TUNING.startCoins,
  owned: { sparrow: newSlot(DRONES[0]) },
  active: 'sparrow',
  unlocked: 1,
  progress: {},
  seen: {},
  tutorialDone: false,
  settings: { sound: true },
  xp: 0,
  missions: null, // rebuilt for today by progress.sanitizeMissions
});

const num = (value, lo, hi, fallback) => (Number.isFinite(value) ? clamp(value, lo, hi) : fallback);

// Turn anything (including garbage) into a valid save.
export function sanitizeSave(raw) {
  const base = defaultSave();
  if (!raw || typeof raw !== 'object') return base;
  const owned = {};
  for (const drone of DRONES) {
    const slot = raw.owned?.[drone.id];
    if (slot && typeof slot === 'object') {
      owned[drone.id] = {
        battery: num(slot.battery, 0, 100, 100),
        condition: num(slot.condition, 0, 100, 100),
        packs: Math.floor(num(slot.packs, 1, drone.maxPacks, 1)),
        // solar only where the drone has room for it; built-in can't be removed
        solar: drone.solarMount === 'builtin' || (drone.solarMount === 'optional' && slot.solar === true),
      };
    }
  }
  if (!Object.keys(owned).length) owned.sparrow = newSlot(DRONES[0]);
  const progress = {};
  for (const level of LEVELS) progress[level.id] = Math.floor(num(raw.progress?.[level.id], 0, 9999, 0));
  const seen = {};
  for (const [key, value] of Object.entries(raw.seen ?? {})) if (value === true && key.length < 40) seen[key] = true;
  return {
    v: 1,
    coins: Math.floor(num(raw.coins, 0, 1e9, base.coins)),
    owned,
    active: owned[raw.active] ? raw.active : Object.keys(owned)[0],
    unlocked: Math.floor(num(raw.unlocked, 1, LEVELS.length, 1)),
    progress,
    seen,
    tutorialDone: raw.tutorialDone === true,
    settings: { sound: raw.settings?.sound !== false },
    xp: Math.floor(num(raw.xp, 0, 1e7, 0)),
    // Only the day, the basis and progress numbers are kept; mission text and
    // targets are regenerated from the date, so storage cannot inject them.
    missions: raw.missions && typeof raw.missions === 'object' && Array.isArray(raw.missions.list)
      ? {
        day: String(raw.missions.day ?? '').slice(0, 10),
        basis: Number.isInteger(raw.missions.basis) ? raw.missions.basis : null,
        list: raw.missions.list.slice(0, 3).map((m) => ({ progress: num(m?.progress, 0, 1e6, 0) })),
      }
      : null,
  };
}

function pickStorage() {
  try {
    const probe = '__dd_probe__';
    window.localStorage.setItem(probe, '1');
    window.localStorage.removeItem(probe);
    return window.localStorage;
  } catch {
    const memory = new Map(); // private mode: keep working, just don't persist
    return { getItem: (k) => memory.get(k) ?? null, setItem: (k, v) => memory.set(k, v) };
  }
}

export function createStore(storage = pickStorage()) {
  return {
    load() {
      try {
        return sanitizeSave(JSON.parse(storage.getItem(KEY)));
      } catch {
        return defaultSave();
      }
    },
    save(save) {
      try {
        storage.setItem(KEY, JSON.stringify(save));
      } catch {
        /* storage full or blocked: the game keeps running without saving */
      }
    },
  };
}
