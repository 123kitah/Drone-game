// Builds the city for a level: depot, pickup/drop places, buildings, no-fly zones.
// Seeded, so a level always has the same map.

import { TUNING, PLACE_NAMES } from './config.js';
import { createRng } from './rng.js';
import { dist, clamp } from './math.js';

const circleHitsRect = (c, b, pad) => {
  const nx = clamp(c.x, b.x, b.x + b.w);
  const ny = clamp(c.y, b.y, b.y + b.d);
  return Math.hypot(c.x - nx, c.y - ny) < c.r + pad;
};

const rectsOverlap = (a, b, pad) =>
  a.x < b.x + b.w + pad && a.x + a.w + pad > b.x && a.y < b.y + b.d + pad && a.y + a.d + pad > b.y;

export function findPlace(world, id) {
  return id === 'depot' ? world.depot : world.places.find((p) => p.id === id);
}

export function buildWorld(level) {
  const rng = createRng(level.seed);
  const [width, height] = level.size;
  const names = rng.shuffle(PLACE_NAMES);
  const depot = { id: 'depot', name: `${level.district} Hub`, kind: 'depot', r: TUNING.depotRadius, x: 0, y: 0 };
  const places = [];
  const noFly = [];
  const buildings = [];
  const water = (level.water ?? []).map(([fx, fy, fw, fh]) => ({ x: fx * width, y: fy * height, w: fw * width, d: fh * height }));
  const onWater = (circle, pad) => water.some((lake) => circleHitsRect(circle, lake, pad));

  if (level.layout) {
    [depot.x, depot.y] = level.layout.depot;
    level.layout.places.forEach(([name, x, y], i) => places.push({ id: `p${i}`, name, x, y, r: TUNING.padRadius, kind: 'place' }));
  } else {
    depot.x = width * 0.1;
    depot.y = height * 0.5 + rng.range(-height * 0.1, height * 0.1);
    const margin = 250;
    let minSep = Math.max(450, Math.min(width, height) * 0.12);
    for (let i = 0; i < level.placeCount; i++) {
      for (let tries = 0; tries < 900; tries++) {
        if (tries > 0 && tries % 150 === 0) minSep *= 0.85; // relax if the map is crowded
        const spot = { x: rng.range(margin, width - margin), y: rng.range(margin, height - margin) };
        const d = dist(spot, depot);
        const distanceOk = i < 2 ? d >= 350 && d <= Math.min(900, width * 0.22) : d >= 350;
        if (!distanceOk || places.some((p) => dist(p, spot) < minSep)) continue;
        if (onWater({ ...spot, r: TUNING.padRadius }, 60)) continue; // pads stand on dry land
        places.push({ id: `p${i}`, name: names[i], ...spot, r: TUNING.padRadius, kind: 'place' });
        break;
      }
    }
  }

  for (let i = 0; i < level.noFly; i++) {
    for (let tries = 0; tries < 400; tries++) {
      const r = rng.range(280, 400);
      const zone = { x: rng.range(r + 100, width - r - 100), y: rng.range(r + 100, height - r - 100), r };
      const clear =
        dist(zone, depot) > r + depot.r + 150 &&
        places.every((p) => dist(zone, p) > r + p.r + 150) &&
        noFly.every((z) => dist(zone, z) > r + z.r + 100);
      if (clear) {
        noFly.push(zone);
        break;
      }
    }
  }

  const keepClear = [depot, ...places];
  for (let tries = 0; tries < level.buildingCount * 25 && buildings.length < level.buildingCount; tries++) {
    const w = rng.range(90, 200);
    const d = rng.range(90, 200);
    const b = { x: rng.range(40, width - w - 40), y: rng.range(40, height - d - 40), w, d, height: Math.round(rng.range(...level.heightRange)) };
    if (keepClear.some((c) => circleHitsRect(c, b, 60))) continue;
    if (water.some((lake) => rectsOverlap(b, lake, 20))) continue;
    if (buildings.some((o) => rectsOverlap(b, o, 30))) continue;
    buildings.push(b);
  }

  return { width, height, depot, places, noFly, buildings, water };
}
