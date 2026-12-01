// Drawing only. Reads the flight state and paints the canvas; never changes it.

import { ALT_MAX, TIME_SCALE, TUNING } from './config.js';
import { clamp, dist, lerp } from './math.js';
import { objectiveOf, isCarrying } from './flight.js';

const TAU = Math.PI * 2;
const COLORS = { pickup: '#38d996', drop: '#ffb020', depot: '#4da3ff' };

export function createRenderer(canvas, miniCanvas) {
  const ctx = canvas.getContext('2d');
  const mini = miniCanvas.getContext('2d');
  let w = 0;
  let h = 0;
  let scale = 0.5;
  const cam = { x: 0, y: 0, ready: false };
  const streaks = Array.from({ length: 34 }, () => ({ x: Math.random(), y: Math.random() }));
  const drops = Array.from({ length: 150 }, () => ({ x: Math.random(), y: Math.random(), s: 0.6 + Math.random() * 0.8 }));
  let spin = 0;

  function resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    w = canvas.clientWidth;
    h = canvas.clientHeight;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    scale = clamp(Math.min(w, h * 1.6) / 1500, 0.28, 0.9);
  }

  const sx = (x) => (x - cam.x) * scale + w / 2;
  const sy = (y) => (y - cam.y) * scale + h / 2;
  const visible = (x, y, r) => sx(x) > -r && sx(x) < w + r && sy(y) > -r && sy(y) < h + r;

  function drawGround(f) {
    const { world, level } = f;
    ctx.fillStyle = level.night ? '#0a1510' : '#1b3a28';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = level.night ? '#17302a' : '#4a8a56';
    ctx.fillRect(sx(0), sy(0), world.width * scale, world.height * scale);
    // roads: a simple grid so movement is easy to see
    ctx.strokeStyle = level.night ? '#26333a' : '#6a7480';
    ctx.lineWidth = Math.max(2, 18 * scale);
    const step = 400;
    ctx.beginPath();
    for (let x = 0; x <= world.width; x += step) { ctx.moveTo(sx(x), sy(0)); ctx.lineTo(sx(x), sy(world.height)); }
    for (let y = 0; y <= world.height; y += step) { ctx.moveTo(sx(0), sy(y)); ctx.lineTo(sx(world.width), sy(y)); }
    ctx.stroke();
    ctx.setLineDash([10, 8]);
    ctx.strokeStyle = '#ff5470';
    ctx.lineWidth = 2;
    ctx.strokeRect(sx(0), sy(0), world.width * scale, world.height * scale);
    ctx.setLineDash([]);
  }

  function drawWater(f, t) {
    for (const lake of f.world.water) {
      const x = sx(lake.x);
      const y = sy(lake.y);
      const w2 = lake.w * scale;
      const d2 = lake.d * scale;
      if (x > w || y > h || x + w2 < 0 || y + d2 < 0) continue;
      ctx.fillStyle = f.level.night ? '#0b2a45' : '#2f7fc1';
      ctx.fillRect(x, y, w2, d2);
      // gentle moving waves so water reads as water
      ctx.strokeStyle = 'rgba(255,255,255,0.18)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      const step = 70;
      const shift = (t * 12) % step;
      for (let wy = y + 20; wy < y + d2; wy += 40) {
        for (let wx = x + shift; wx < x + w2 - 24; wx += step) {
          ctx.moveTo(wx, wy);
          ctx.quadraticCurveTo(wx + 8, wy - 5, wx + 16, wy);
        }
      }
      ctx.stroke();
    }
  }

  function drawNoFly(f, t) {
    for (const z of f.world.noFly) {
      if (!visible(z.x, z.y, z.r * scale)) continue;
      ctx.beginPath();
      ctx.arc(sx(z.x), sy(z.y), z.r * scale, 0, TAU);
      ctx.fillStyle = 'rgba(255, 60, 80, 0.16)';
      ctx.fill();
      ctx.setLineDash([14, 10]);
      ctx.lineDashOffset = -t * 20;
      ctx.strokeStyle = '#ff5470';
      ctx.lineWidth = 3;
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = '#ff8a9c';
      ctx.font = 'bold 13px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('NO-FLY ZONE', sx(z.x), sy(z.y) + 4);
    }
  }

  function drawPad(place, color, active, t, glyph) {
    if (!visible(place.x, place.y, place.r * scale + 60)) return;
    const x = sx(place.x);
    const y = sy(place.y);
    const pulse = active ? 1 + 0.04 * Math.sin(t * 4) : 1;
    const r = place.r * scale * pulse;
    ctx.globalAlpha = active ? 1 : 0.4;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, TAU);
    ctx.fillStyle = `${color}33`;
    ctx.fill();
    ctx.lineWidth = active ? 4 : 2;
    ctx.strokeStyle = color;
    if (active) { ctx.setLineDash([16, 10]); ctx.lineDashOffset = -t * 18; }
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.beginPath();
    ctx.arc(x, y, r * 0.22, 0, TAU);
    ctx.stroke();
    ctx.fillStyle = color;
    ctx.font = `bold ${Math.max(14, r * 0.5)}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(glyph, x, y + 1);
    ctx.font = 'bold 12px system-ui, sans-serif';
    ctx.textBaseline = 'alphabetic';
    ctx.fillText(place.name, x, y - r - 8);
    ctx.globalAlpha = 1;
  }

  function drawBuildings(f) {
    for (const b of f.world.buildings) {
      const x = sx(b.x);
      const y = sy(b.y);
      const bw = b.w * scale;
      const bd = b.d * scale;
      if (x > w + 80 || y > h + 80 || x + bw < -80 || y + bd < -80) continue;
      const lift = b.height * scale * 0.7;
      ctx.fillStyle = 'rgba(0, 0, 0, 0.3)';
      ctx.fillRect(x + lift, y + lift, bw, bd);
      const danger = f.alt < b.height + TUNING.roofClearance + 3;
      const light = clamp(80 - b.height * 0.7, 40, 80);
      ctx.fillStyle = danger ? `hsl(5, 62%, ${clamp(light - 8, 38, 60)}%)` : `hsl(215, 14%, ${light}%)`;
      ctx.fillRect(x, y, bw, bd);
      ctx.strokeStyle = 'rgba(0,0,0,0.45)';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(x, y, bw, bd);
      ctx.strokeStyle = 'rgba(255,255,255,0.18)';
      ctx.strokeRect(x + bw * 0.12, y + bd * 0.12, bw * 0.76, bd * 0.76);
      if (bw > 38) {
        ctx.fillStyle = danger ? '#fff' : 'rgba(20,30,45,0.8)';
        ctx.font = 'bold 12px system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(`${b.height}m`, x + bw / 2, y + bd / 2 + 4);
      }
    }
  }

  function drawDrone(f, dt) {
    const x = sx(f.x);
    const y = sy(f.y);
    const k = 1 + (f.alt / ALT_MAX) * 0.3;
    const size = 15 * k;
    const shadow = f.alt * 0.45 * (0.6 + scale);
    ctx.fillStyle = `rgba(0,0,0,${0.32 - (f.alt / ALT_MAX) * 0.14})`;
    ctx.beginPath();
    ctx.ellipse(x + shadow, y + shadow * 1.3, size * 1.1, size * 0.8, 0, 0, TAU);
    ctx.fill();

    const on = f.alt > TUNING.groundAlt;
    if (on) spin += dt * 40;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(f.heading + Math.PI / 2);
    ctx.strokeStyle = '#2a3447';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(-size, -size); ctx.lineTo(size, size);
    ctx.moveTo(size, -size); ctx.lineTo(-size, size);
    ctx.stroke();
    for (const [px, py] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      ctx.save();
      ctx.translate(px * size, py * size);
      ctx.beginPath();
      ctx.arc(0, 0, size * 0.62, 0, TAU);
      ctx.fillStyle = on ? 'rgba(220,235,255,0.22)' : 'rgba(220,235,255,0.5)';
      ctx.fill();
      if (on) {
        ctx.rotate(spin);
        ctx.strokeStyle = 'rgba(255,255,255,0.8)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(-size * 0.6, 0); ctx.lineTo(size * 0.6, 0);
        ctx.stroke();
      }
      ctx.restore();
    }
    ctx.beginPath();
    ctx.arc(0, 0, size * 0.55, 0, TAU);
    ctx.fillStyle = f.drone.color;
    ctx.fill();
    ctx.strokeStyle = '#0b1220';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.beginPath(); // nose: shows which way the drone is facing
    ctx.moveTo(0, -size * 0.95); ctx.lineTo(size * 0.28, -size * 0.45); ctx.lineTo(-size * 0.28, -size * 0.45);
    ctx.closePath();
    ctx.fillStyle = '#0b1220';
    ctx.fill();
    if (isCarrying(f)) {
      ctx.fillStyle = f.order.fragile ? '#ff9f5a' : '#c8924f';
      ctx.fillRect(-size * 0.32, -size * 0.1, size * 0.64, size * 0.64);
      ctx.strokeStyle = '#5b3a17';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(-size * 0.32, -size * 0.1, size * 0.64, size * 0.64);
    }
    ctx.restore();
  }

  // The support drone carrying a fresh battery, flying from the depot to you.
  function drawSwapDrone(f) {
    if (!f.swap) return;
    const { start, eta } = f.swap;
    const p = clamp((f.rt - start) / (eta - start), 0, 1);
    const x = sx(lerp(f.world.depot.x, f.x, p));
    const y = sy(lerp(f.world.depot.y, f.y, p));
    ctx.setLineDash([6, 6]);
    ctx.strokeStyle = 'rgba(77, 163, 255, 0.6)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(sx(f.x), sy(f.y));
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.beginPath();
    ctx.arc(x, y, 13, 0, TAU);
    ctx.fillStyle = '#4da3ff';
    ctx.fill();
    ctx.strokeStyle = '#fff';
    ctx.stroke();
    ctx.fillStyle = '#0b1220';
    ctx.font = 'bold 15px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('⚡', x, y + 1);
    ctx.textBaseline = 'alphabetic';
  }

  function drawWeather(f, dt) {
    // wind streaks show which way the air is moving
    const { ambientMs, dir } = f.wind;
    if (ambientMs > 0.3) {
      const vx = Math.cos(dir) * ambientMs * TIME_SCALE * scale;
      const vy = Math.sin(dir) * ambientMs * TIME_SCALE * scale;
      const len = clamp(ambientMs * 5, 8, 40);
      ctx.strokeStyle = 'rgba(255,255,255,0.22)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      for (const s of streaks) {
        s.x = (s.x + (vx * dt) / w + 1) % 1;
        s.y = (s.y + (vy * dt) / h + 1) % 1;
        const px = s.x * w;
        const py = s.y * h;
        ctx.moveTo(px, py);
        ctx.lineTo(px + Math.cos(dir) * len, py + Math.sin(dir) * len);
      }
      ctx.stroke();
    }
    if (f.level.weather !== 'clear') {
      ctx.strokeStyle = 'rgba(170,200,255,0.4)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      const slant = Math.cos(f.wind.dir) * 6;
      for (const d of drops) {
        d.y = (d.y + (d.s * 1.6 * dt)) % 1;
        d.x = (d.x + (slant * dt * 3) / w + 1) % 1;
        const px = d.x * w;
        const py = d.y * h;
        ctx.moveTo(px, py);
        ctx.lineTo(px + slant, py + 14);
      }
      ctx.stroke();
    }
  }

  function drawNight(f, objective) {
    const x = sx(f.x);
    const y = sy(f.y);
    const g = ctx.createRadialGradient(x, y, 90, x, y, Math.max(w, h) * 0.65);
    g.addColorStop(0, 'rgba(2,6,20,0)');
    g.addColorStop(1, 'rgba(2,6,20,0.86)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
    // beacon on the target so it can be found in the dark
    const p = objective.place;
    const color = COLORS[objective.kind];
    const glow = ctx.createRadialGradient(sx(p.x), sy(p.y), 0, sx(p.x), sy(p.y), p.r * scale * 1.6);
    glow.addColorStop(0, `${color}88`);
    glow.addColorStop(1, `${color}00`);
    ctx.fillStyle = glow;
    ctx.fillRect(sx(p.x) - 400, sy(p.y) - 400, 800, 800);
  }

  function drawArrow(f, objective) {
    const p = objective.place;
    const d = dist(f, p);
    if (d < p.r * 0.8) return;
    const a = Math.atan2(p.y - f.y, p.x - f.x);
    const x = sx(f.x) + Math.cos(a) * 52;
    const y = sy(f.y) + Math.sin(a) * 52;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(a);
    ctx.fillStyle = COLORS[objective.kind];
    ctx.strokeStyle = '#0b1220';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(14, 0); ctx.lineTo(-8, -10); ctx.lineTo(-3, 0); ctx.lineTo(-8, 10);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  function draw(f, dt, t) {
    if (!cam.ready) { cam.x = f.x; cam.y = f.y; cam.ready = true; }
    const follow = Math.min(1, 6 * dt);
    cam.x += (f.x - cam.x) * follow;
    cam.y += (f.y - cam.y) * follow;
    const objective = objectiveOf(f);

    drawGround(f);
    drawWater(f, t);
    drawNoFly(f, t);
    for (const p of f.world.places) {
      const active = objective.place === p;
      drawPad(p, active ? COLORS[objective.kind] : '#9fb0c3', active, t, active ? (objective.kind === 'pickup' ? '▲' : '▼') : '');
    }
    drawPad(f.world.depot, COLORS.depot, objective.kind === 'depot', t, 'H');
    drawBuildings(f);
    drawDrone(f, dt);
    drawSwapDrone(f);
    drawWeather(f, dt);
    if (f.level.night) drawNight(f, objective);
    drawArrow(f, objective);
    drawMinimap(f, objective, t);
  }

  function drawMinimap(f, objective, t) {
    const mw = miniCanvas.width;
    const mh = miniCanvas.height;
    const k = Math.min(mw / f.world.width, mh / f.world.height);
    const ox = (mw - f.world.width * k) / 2;
    const oy = (mh - f.world.height * k) / 2;
    mini.clearRect(0, 0, mw, mh);
    mini.fillStyle = '#122033';
    mini.fillRect(ox, oy, f.world.width * k, f.world.height * k);
    mini.fillStyle = '#2f7fc1';
    for (const lake of f.world.water) mini.fillRect(ox + lake.x * k, oy + lake.y * k, lake.w * k, lake.d * k);
    mini.fillStyle = '#5f6b7a';
    for (const b of f.world.buildings) mini.fillRect(ox + b.x * k, oy + b.y * k, Math.max(2, b.w * k), Math.max(2, b.d * k));
    mini.fillStyle = 'rgba(255,84,112,0.35)';
    for (const z of f.world.noFly) { mini.beginPath(); mini.arc(ox + z.x * k, oy + z.y * k, z.r * k, 0, TAU); mini.fill(); }
    mini.fillStyle = '#4da3ff';
    mini.fillRect(ox + f.world.depot.x * k - 4, oy + f.world.depot.y * k - 4, 8, 8);
    const pulse = 4 + 2 * Math.sin(t * 5);
    mini.fillStyle = COLORS[objective.kind];
    mini.beginPath();
    mini.arc(ox + objective.place.x * k, oy + objective.place.y * k, pulse, 0, TAU);
    mini.fill();
    mini.save();
    mini.translate(ox + f.x * k, oy + f.y * k);
    mini.rotate(f.heading + Math.PI / 2);
    mini.fillStyle = '#fff';
    mini.beginPath();
    mini.moveTo(0, -6); mini.lineTo(5, 5); mini.lineTo(-5, 5);
    mini.closePath();
    mini.fill();
    mini.restore();
  }

  return { resize, draw, reset: () => { cam.ready = false; } };
}
