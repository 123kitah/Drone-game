// Flight physics: wind, speed, battery. Pure functions, no DOM.
//
// Battery model (per simulated second, in % of a full battery):
//   drain = cruiseDrain * (hover + (1 - hover) * speedFraction^2) * load * climb * solar * weather
// - climb: +50% going up, -30% coming down (gravity helps, rotors need less power).
// - solar: a panel cuts drain by up to 12% in clear daylight, 0 at night.
// - cruiseDrain is chosen so a drone flying at top speed, empty, in calm air
//   goes exactly `rangeKm` on a full battery.
// - Drain depends on AIR speed (speed through the air), so fighting a headwind
//   costs battery while the ground speed is low. That is real physics.

import { TUNING, ALT_MAX, KMH_TO_MS } from './config.js';
import { clamp, deg2rad } from './math.js';

// sun = how much sunlight reaches a solar panel (0 at night).
const WEATHER = {
  clear: { speed: 1, drain: 1, sun: 1 },
  rain: { speed: 0.88, drain: 1.2, sun: 0.35 },
  storm: { speed: 0.8, drain: 1.35, sun: 0 },
};
export const weatherOf = (level) => WEATHER[level.weather] ?? WEATHER.clear;
export const sunlight = (level) => (level.night ? 0 : weatherOf(level).sun);

// Solar panel output, as % of battery per simulated second, while landed.
export const solarChargeRate = (drone, level) => (drone.solar ? TUNING.solarLandedRate * sunlight(level) : 0);

// Wind is weak near the ground and stronger higher up.
export const windAltitudeFactor = (alt) => 0.4 + 0.8 * clamp(alt / ALT_MAX, 0, 1);

// Wind vector (m/s) felt by `drone` at time t (real seconds) and altitude alt.
// `ambientMs` is the raw wind speed before altitude/drone effects (for the HUD).
export function windAt(level, t, alt, drone) {
  const base = level.windKmh * KMH_TO_MS;
  const gustAmp = level.gustKmh * KMH_TO_MS;
  const gust = gustAmp * (0.5 * Math.sin(t * 0.45) + 0.3 * Math.sin(t * 1.3 + 1.3) + 0.2 * Math.sin(t * 2.9 + 0.4));
  const ambientMs = Math.max(0, base + gust);
  const dir = deg2rad(level.windDeg) + 0.25 * Math.sin(t * 0.12);
  const k = windAltitudeFactor(alt) * drone.windSens;
  return { x: Math.cos(dir) * ambientMs * k, y: Math.sin(dir) * ambientMs * k, ambientMs, dir };
}

export function effectiveMaxSpeed(drone, loadKg, level) {
  const loadPenalty = 1 - (TUNING.loadSlow * loadKg) / drone.payloadKg;
  return drone.speedKmh * KMH_TO_MS * loadPenalty * weatherOf(level).speed;
}

export function cruiseDrainPerSec(drone) {
  return (100 * drone.speedKmh * KMH_TO_MS) / (drone.rangeKm * 1000);
}

// vertical: 1 = climbing, -1 = descending, 0 = level flight.
export function drainPerSimSecond(drone, { airSpeed, loadKg = 0, vertical = 0, level }) {
  const speedFraction = clamp(airSpeed / (drone.speedKmh * KMH_TO_MS), 0, 1.2);
  const hover = TUNING.hoverDrain;
  const load = 1 + (TUNING.loadDrain * loadKg) / drone.payloadKg;
  const climb = vertical > 0 ? 1 + TUNING.climbDrain : vertical < 0 ? TUNING.descentDrain : 1;
  const solar = drone.solar ? 1 - TUNING.solarFlightShare * sunlight(level) : 1;
  return cruiseDrainPerSec(drone) * (hover + (1 - hover) * speedFraction ** 2) * load * climb * solar * weatherOf(level).drain;
}

// The throttle that flies furthest per % of battery in calm air. It minimises
// drain per metre, (hover + (1 - hover) f^2) / f, which is lowest at
// f = sqrt(hover / (1 - hover)) - about 42% with the default tuning.
export const ecoThrottle = () => Math.sqrt(TUNING.hoverDrain / (1 - TUNING.hoverDrain));

// How long the battery lasts at the current speed and load (simulated
// seconds), and how far that gets you over the ground (metres; null when
// hovering, because "distance left" means nothing when you are not moving).
export function batteryReach(drone, { battery, airSpeed, groundSpeed, loadKg = 0, level }) {
  const seconds = battery / drainPerSimSecond(drone, { airSpeed, loadKg, level });
  return { seconds, meters: groundSpeed > 1 ? seconds * groundSpeed : null };
}

// Packs are used one after another. Battery is stored as % of ALL packs;
// this says which pack is in use (1 = first) and how full that pack is.
export function packStatus(battery, packs) {
  const filled = (battery * packs) / 100; // e.g. 1.4 packs' worth of energy
  const remaining = Math.max(1, Math.ceil(filled - 1e-9)); // packs not yet empty
  return { inUse: packs - remaining + 1, level: battery <= 0 ? 0 : (filled - (remaining - 1)) * 100 };
}

// Vertical speed (m/s, real time) for a climb command in [-1, 1].
// Descending slows down near the ground so precise drops are possible.
export function altitudeRate(alt, cmd) {
  if (cmd > 0) return TUNING.climbRate * cmd;
  if (cmd < 0) {
    const down = clamp(alt * TUNING.descendEase, TUNING.descendMin, TUNING.descendMax);
    return down * cmd;
  }
  return 0;
}

// Move `current` toward `target` smoothly (exponential easing).
export const approach = (current, target, dt) => current + (target - current) * Math.min(1, TUNING.accel * dt);

// Planning estimate used by the order board. `legs` = [{ meters, loadKg }].
// Deliberately a little pessimistic: it assumes 80% throttle and that wind
// costs 70% of its speed on every leg.
export function estimateTrip(drone, legs, level, planThrottle = 0.8) {
  const windMs = (level.windKmh + 0.6 * level.gustKmh) * KMH_TO_MS * 0.8 * drone.windSens;
  let percent = TUNING.takeoffOverheadPct;
  let seconds = 0;
  for (const leg of legs) {
    const air = effectiveMaxSpeed(drone, leg.loadKg, level) * planThrottle;
    const ground = Math.max(air * 0.35, air - windMs * 0.7);
    const t = leg.meters / ground;
    percent += drainPerSimSecond(drone, { airSpeed: air, loadKg: leg.loadKg, level }) * t;
    seconds += t;
  }
  return { percent: Math.ceil(percent), seconds: Math.ceil(seconds) };
}
