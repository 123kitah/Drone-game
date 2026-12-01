// Small shared helpers. Pure functions only - no DOM, so tests can import them.

export const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
export const lerp = (a, b, t) => a + (b - a) * t;
export const deg2rad = (d) => (d * Math.PI) / 180;
export const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

const COMPASS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];

// Name of the direction a vector points TOWARD, with north = up the screen.
export function compassName(vx, vy) {
  const bearing = (Math.atan2(vx, -vy) * 180) / Math.PI;
  const index = Math.round(((bearing + 360) % 360) / 45) % 8;
  return COMPASS[index];
}

export const fmtCoins = (n) => Math.round(n).toLocaleString('en-US');
export const fmtKm = (m) => (m / 1000).toFixed(m < 10000 ? 1 : 0);
export const fmtClock = (simSeconds) => {
  const s = Math.max(0, Math.round(simSeconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};
