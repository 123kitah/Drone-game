// The controller: connects the saved game, the screens, the flight simulation,
// the HUD, the sound and the renderer. Rules live elsewhere; this file only
// decides what happens next.

import { LEVELS, KMH_TO_MS, TUNING, TIME_SCALE } from './config.js';
import { createStore } from './store.js';
import * as eco from './economy.js';
import { buildWorld } from './world.js';
import { generateOrders, tutorialOrder, computeReward, pickNextJob, planJob } from './orders.js';
import { createFlight, stepFlight, drainEvents, checkAction, objectiveOf, speedKmh, abortFlight, isLanded, atDepot, callSwap, isCarrying } from './flight.js';
import { windAltitudeFactor, packStatus, batteryReach, ecoThrottle } from './physics.js';
import { createTutorial, pickTip } from './tutorial.js';
import { createInput } from './input.js';
import { createAudio } from './audio.js';
import { createRenderer } from './render.js';
import { createUI } from './ui.js';
import { fmtKm, fmtClock, dist } from './math.js';
import { rankOf, xpForDelivery, recordDelivery, sanitizeMissions, starsFor, nextStarIn } from './progress.js';

const $ = (id) => document.getElementById(id);
const store = createStore();
const audio = createAudio();
const renderer = createRenderer($('stage'), $('minimap'));
const input = createInput({
  stage: $('stage'), stick: $('stick'), knob: $('knob'), climbUp: $('btn-up'), climbDown: $('btn-down'),
  actionBtn: $('btn-action'), throttleBtns: [...document.querySelectorAll('[data-throttle]')],
});

// Local date as YYYY-MM-DD: daily missions change at the player's midnight.
const todayKey = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

let save = store.load();
save = { ...save, missions: sanitizeMissions(save.missions, todayKey(), save.unlocked) };
audio.setEnabled(save.settings.sound);

// ---- session state (not saved) ----
const game = {
  mode: 'menu', // menu | flight
  level: null, world: null, orders: [],
  flight: null, tutorial: null, paused: false,
  reward: null, deliveredThisTrip: false, levelJustDone: false,
  toastUntil: 0, tipUntil: 0,
};
let installEvent = null;

const commit = (next) => { save = next; store.save(save); ui.refresh(); };
// New day, new missions (checked whenever missions are shown or advanced).
const ensureMissions = () => {
  if (save.missions.day !== todayKey()) commit({ ...save, missions: sanitizeMissions(null, todayKey(), save.unlocked) });
};
const markSeen = (key) => { if (!save.seen[key]) commit({ ...save, seen: { ...save.seen, [key]: true } }); };

// ---- screens ----
const app = {
  get save() { return save; },
  get level() { return game.level; },
  get world() { return game.world; },
  get orders() { return game.orders; },
  canInstall: () => installEvent !== null,
  isIos: () => /iphone|ipad|ipod/i.test(navigator.userAgent),
  isStandalone: () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true,
  actions: {
    click: () => audio.play('click'),
    openTitle: () => ui.showTitle(),
    openLevels: () => { ensureMissions(); ui.showLevels(); },
    openLevel: (id) => openLevel(id),
    openHangar: () => { hangarReturn = game.level ? 'depot' : 'levels'; ui.showHangar(); },
    back: () => (hangarReturn === 'depot' && game.level ? ui.showDepot() : ui.showLevels()),
    startOrder: (order) => startFlight(order),
    toggleSound: () => {
      audio.setEnabled(!save.settings.sound);
      commit({ ...save, settings: { ...save.settings, sound: !save.settings.sound } });
    },
    install: async () => {
      if (!installEvent) return;
      installEvent.prompt();
      await installEvent.userChoice;
      installEvent = null;
      ui.refresh();
    },
    charge: () => apply(eco.charge(save, save.active)),
    emergencyCharge: () => apply(eco.emergencyCharge(save, save.active)),
    repair: (id = save.active) => apply(eco.repair(save, id), 'coin'),
    emergencyRepair: (id = save.active) => apply(eco.emergencyRepair(save, id)),
    repairFromResult: () => {
      const id = save.active;
      apply(eco.emergencyRepairAvailable(save, id) ? eco.emergencyRepair(save, id) : eco.repair(save, id), 'coin');
      ui.showResult(resultView());
    },
    retry: () => retry(),
    selectDrone: (id) => apply(eco.select(save, id)),
    buyPack: (id) => apply(eco.buyPack(save, id), 'coin'),
    buySolar: (id) => apply(eco.buySolar(save, id), 'coin'),
    buyDrone: (id, tradeInId = null) => apply(eco.buy(save, id, tradeInId), 'coin'),
    sellDrone: (id) => apply(eco.sell(save, id), 'coin'),
    afterResult: () => enterDepot(),
    nextDelivery: () => nextDelivery(),
    nextLevel: () => openLevel(game.level.id + 1),
  },
};
let hangarReturn = 'levels';
const ui = createUI({ root: $('ui-root'), modalRoot: $('modal-root'), app });

function apply(result, sound) {
  if (!result.ok) { audio.play('deny'); return; }
  if (sound) audio.play(sound);
  commit(result.save);
}

function openLevel(id) {
  const level = LEVELS[id - 1];
  game.level = level;
  game.world = buildWorld(level);
  game.orders = [];
  refillOrders();
  const first = !save.seen[`intro${id}`];
  const proceed = () => {
    if (level.tutorial && !save.tutorialDone) startFlight(tutorialOrder(game.world), { tutorial: true });
    else enterDepot();
  };
  if (first) { markSeen(`intro${id}`); ui.showLevelIntro(level, proceed); } else proceed();
}

function refillOrders(doneId = null) {
  const { level, world } = game;
  const fresh = generateOrders(level, world, (Math.random() * 2 ** 31) | 0);
  const keep = game.orders.filter((o) => o.id !== doneId);
  game.orders = keep.concat(fresh).slice(0, level.orderCount);
}

function enterDepot() {
  game.mode = 'menu';
  $('hud').classList.add('hidden');
  ui.showDepot();
}

// Everything the order rules need to know about the player right now.
// The drone is the worn copy, so damage counts.
const jobContext = () => ({
  drone: eco.effectiveDrone(save, save.active),
  battery: save.owned[save.active].battery,
  coins: save.coins,
  world: game.world,
  level: game.level,
});

const nextJob = () => pickNextJob({ orders: game.orders, ...jobContext() });
const retryJob = () => (game.lastRun?.delivered ? null : planJob({ order: game.lastRun.order, ...jobContext() }));

// Start a planned job, charging at the depot first when the plan says so.
function runJob(job, options) {
  if (!job) return enterDepot();
  if (job.chargeCost) {
    const charged = eco.charge(save, save.active);
    if (!charged.ok) return enterDepot();
    commit(charged.save);
  }
  startFlight(job.order, options);
}

const nextDelivery = () => runJob(nextJob());
const retry = () => runJob(retryJob(), { tutorial: game.lastRun.tutorial && !save.tutorialDone });

// The result screen's data. Rebuilt after a repair, so buttons stay correct.
function resultView() {
  const run = game.lastRun;
  const slot = save.owned[save.active];
  const drone = eco.droneById(save.active);
  const deliveries = save.progress[game.level.id] ?? 0;
  return {
    ...run,
    rank: rankOf(save.xp),
    stars: starsFor(game.level, deliveries),
    nextStarIn: nextStarIn(game.level, deliveries),
    next: nextJob(),
    retry: retryJob(),
    repair: slot.condition < 100 ? {
      condition: slot.condition,
      cost: eco.repairCost(drone, slot.condition),
      grounded: eco.isGrounded(save, save.active),
      free: eco.emergencyRepairAvailable(save, save.active),
      affordable: save.coins >= 1,
    } : null,
  };
}

// ---- flight ----
const hud = {
  speed: $('hud-speed'), alt: $('hud-alt'), batt: $('hud-battery'), battFill: $('hud-battery-fill'),
  swap: $('btn-swap'), wind: $('hud-wind'), windArrow: $('hud-wind-arrow'), coins: $('hud-coins'),
  objLabel: $('hud-obj-label'), objDist: $('hud-obj-dist'), range: $('hud-range'), action: $('btn-action'), hint: $('hud-hint'),
  toast: $('hud-toast'), tip: $('hud-tip'), tipTitle: $('tip-title'), tipText: $('tip-text'),
  coach: $('hud-coach'), coachStep: $('coach-step'), coachTitle: $('coach-title'), coachText: $('coach-text'), coachWhy: $('coach-why'),
  throttles: [...document.querySelectorAll('[data-throttle]')],
};
const FOCUS = { climb: ['btn-up'], down: ['btn-down'], move: ['stick'], action: ['btn-action'], throttle: ['throttle-bar'] };

function startFlight(order, { tutorial = false } = {}) {
  const { level, world } = game;
  const drone = eco.effectiveDrone(save, save.active);
  game.flight = createFlight({ level, world, drone, battery: save.owned[drone.id].battery, order });
  game.tutorial = tutorial ? createTutorial() : null;
  game.reward = null;
  game.gains = null;
  game.deliveredThisTrip = false;
  game.levelJustDone = false;
  game.paused = false;
  game.mode = 'flight';
  ui.hide();
  ui.closeModal();
  input.clear();
  renderer.reset();
  renderer.resize();
  $('hud').classList.remove('hidden');
  hud.tip.classList.add('hidden');
  hud.coach.classList.toggle('hidden', !tutorial);
  toast(tutorial ? 'Follow the steps on the left' : `Order: ${order.icon} ${order.itemName}. Fly to the pickup.`);
}

const DENY = {
  notInZone: () => 'Move over the ring first',
  tooHigh: (l) => `Too high - descend below ${l} m`,
  tooFast: (l) => `Too fast - slow below ${l} km/h`,
  none: () => 'Nothing to do here',
};
const denyText = (reason, limit) => (DENY[reason] ?? DENY.none)(limit);

function batterySwap() {
  const f = game.flight;
  if (!f || f.status === 'ended') return;
  if (f.swap) { toast('A battery is already on its way'); return; }
  const result = eco.buyBatterySwap(save, f.drone.id, f.battery);
  if (!result.ok) {
    audio.play('deny');
    toast(result.reason === 'full' ? 'Battery is nearly full' : `Not enough coins: a swap needs ${result.cost} 🪙`);
    return;
  }
  commit(result.save);
  callSwap(f, result.addPct);
}

function toast(text, ms = 2400) {
  hud.toast.textContent = text;
  hud.toast.classList.remove('hidden');
  game.toastUntil = performance.now() + ms;
}

function onDelivered(f, delivery) {
  ensureMissions();
  const level = game.level;
  const rankBefore = rankOf(save.xp);
  const reward = computeReward(f.order, level, { ...delivery, rankBonus: rankBefore.payBonus });
  game.reward = reward;
  game.deliveredThisTrip = true;

  const deliveries = (save.progress[level.id] ?? 0) + 1;
  const progress = { ...save.progress, [level.id]: deliveries };
  let unlocked = save.unlocked;
  if (deliveries === level.goal) {
    game.levelJustDone = true;
    unlocked = Math.max(unlocked, Math.min(LEVELS.length, level.id + 1));
  }
  const xpGained = xpForDelivery(f.order, reward.flags);
  const rankAfter = rankOf(save.xp + xpGained);
  const missions = recordDelivery(save.missions, { levelId: level.id, fragile: f.order.fragile, ...reward.flags, coins: reward.total });
  const missionCoins = missions.completed.reduce((sum, m) => sum + m.reward, 0);

  game.gains = {
    xp: xpGained,
    promotedTo: rankAfter.index > rankBefore.index ? rankAfter.name : null,
    missions: missions.completed,
    newStar: starsFor(level, deliveries) > starsFor(level, deliveries - 1),
  };
  commit({
    ...eco.addCoins(save, reward.total + missionCoins),
    progress, unlocked, xp: save.xp + xpGained, missions: missions.missions,
  });
  audio.play('coin');
  const done = missions.completed[0];
  toast(done ? `🎯 Mission done: +${done.reward} 🪙! Now fly home and land.` : `📦 Delivered! +${reward.total} 🪙. Now fly home and land.`, 3200);
}

function handleEvents(f) {
  for (const ev of drainEvents(f)) {
    if (ev.type === 'pickup') { audio.play('pickup'); toast('📦 Parcel picked up. Deliver it!'); }
    else if (ev.type === 'denied') { audio.play('deny'); toast(denyText(ev.reason, ev.limit)); }
    else if (ev.type === 'delivered') { audio.play('drop'); onDelivered(f, ev.delivery); }
    else if (ev.type === 'noFlyEnter') { audio.play('warn'); toast('🚫 No-fly zone! Reward reduced.'); }
    else if (ev.type === 'batteryDead') {
      audio.play('warn');
      toast(ev.solar ? '🔋 Battery empty! Landing - the solar panel will recharge it (or press R for a swap)' : '🔋 Battery empty! Emergency landing... press R for a swap', 3600);
    }
    else if (ev.type === 'autoLand') { audio.play('click'); toast('🛬 Landing... (press up to cancel)'); }
    else if (ev.type === 'packSwitch') { audio.play('pickup'); toast(`🔋 Pack empty - switched to pack ${ev.pack} of ${ev.packs}`); }
    else if (ev.type === 'solarRecovered') { audio.play('coin'); toast('☀️ Solar recharged enough to fly. Head home!'); }
    else if (ev.type === 'crash' || ev.type === 'splash') audio.play('crash');
    else if (ev.type === 'swapCalled') { audio.play('coin'); toast(`🚁 Support drone bringing a fresh battery (+${ev.addPct}%)`); }
    else if (ev.type === 'swapArrived' && f.status !== 'ended') { audio.play('pickup'); toast('⚡ Battery swapped. Keep flying!'); }
  }
}

function finishFlight() {
  const f = game.flight;
  audio.motor(false);
  let next = structuredClone(save);
  next.owned[f.drone.id].battery = Math.max(0, f.battery);
  let fee = 0;
  let damage = null;
  if (f.outcome === 'crashed' || f.outcome === 'splashed') {
    const crash = eco.applyCrash(next, f.drone.id);
    next = crash.save;
    damage = { lost: crash.lost, condition: crash.condition };
  } else if (f.outcome === 'towed') fee = eco.towFee(next);
  next = eco.addCoins(next, -fee);
  if (game.tutorial && f.outcome === 'complete') next.tutorialDone = true;
  commit(next);
  game.mode = 'menu';
  $('hud').classList.add('hidden');
  refillOrders(game.deliveredThisTrip ? f.order.id : null);
  const nextLevel = LEVELS[game.level.id];
  audio.play(f.outcome === 'complete' ? 'win' : f.outcome === 'crashed' || f.outcome === 'splashed' ? 'crash' : 'warn');
  game.lastRun = {
    order: f.order, tutorial: Boolean(game.tutorial), delivered: game.deliveredThisTrip,
    outcome: f.outcome, reward: game.reward, fee, damage, gains: game.gains,
    levelDone: game.levelJustDone, nextName: nextLevel?.name, nextLevel: game.levelJustDone ? nextLevel : null,
  };
  ui.showResult(resultView());
}

function openPause() {
  if (game.mode !== 'flight' || game.paused || game.flight.status === 'ended') return;
  game.paused = true;
  input.clear();
  audio.motor(false);
  const f = game.flight;
  ui.showPause({
    abortFee: isLanded(f) && atDepot(f) ? 0 : eco.towFee(save),
    onResume: resume,
    onAbort: () => { game.paused = false; abortFlight(f); handleEvents(f); finishFlight(); },
  });
}

function resume() {
  game.paused = false;
  ui.closeModal();
  input.clear();
}

// ---- HUD ----
function updateHud(f) {
  const kmh = speedKmh(f);
  hud.speed.textContent = Math.round(kmh);
  hud.alt.textContent = f.alt.toFixed(f.alt < 10 ? 1 : 0);
  const pack = packStatus(f.battery, f.drone.packs);
  hud.batt.textContent = f.drone.packs > 1
    ? `${Math.ceil(f.battery)}% · pack ${pack.inUse}/${f.drone.packs} at ${Math.ceil(pack.level)}%`
    : `${Math.ceil(f.battery)}%`;
  hud.battFill.style.width = `${Math.max(1, f.battery)}%`;
  hud.battFill.parentElement.className = `meter ${f.battery < 25 ? 'low' : f.battery < 50 ? 'mid' : ''}`;
  hud.coins.textContent = Math.round(save.coins).toLocaleString('en-US');
  updateSwapButton(f);
  const felt = (f.wind.ambientMs / KMH_TO_MS) * windAltitudeFactor(f.alt);
  hud.wind.textContent = `${Math.round(felt)} km/h`;
  hud.windArrow.style.transform = `rotate(${f.wind.dir}rad)`;
  for (const b of hud.throttles) b.classList.toggle('on', Math.abs(Number(b.dataset.throttle) - f.throttle) < 0.01);

  const obj = objectiveOf(f);
  const d = Math.hypot(f.x - obj.place.x, f.y - obj.place.y);
  hud.objLabel.textContent = obj.label;
  hud.objDist.textContent = `${fmtKm(d)} km`;
  updateRange(f, obj, d);

  const check = checkAction(f);
  hud.action.textContent = check.label;
  hud.action.classList.toggle('ready', check.ok);
  const near = Math.hypot(f.x - obj.place.x, f.y - obj.place.y) < obj.place.r * 2.2;
  if (f.status === 'emergency' && isLanded(f) && !f.swap) hud.hint.textContent = `☀️ Solar charging ${Math.floor(f.battery)}% - takes off at ${TUNING.solarRestartPct}%`;
  else if (f.status === 'emergency' && f.swap) hud.hint.textContent = '🚁 Waiting for the battery swap...';
  else if (check.kind && near && !check.ok) hud.hint.textContent = denyText(check.reason, check.limit);
  else if (check.ok) hud.hint.textContent = `Ready - ${input.touch ? 'tap' : 'press Space'}!`;
  else hud.hint.textContent = '';
  hud.hint.classList.toggle('hidden', !hud.hint.textContent);

  if (performance.now() > game.toastUntil) hud.toast.classList.add('hidden');
  if (game.tipUntil && performance.now() > game.tipUntil) { hud.tip.classList.add('hidden'); game.tipUntil = 0; }
}

// "How far can I still go?" next to "how far do I need to go?". Turns red
// when the battery cannot reach the target and then get home.
function updateRange(f, obj, toTarget) {
  const reach = batteryReach(f.drone, {
    battery: f.battery,
    airSpeed: Math.hypot(f.airX, f.airY),
    groundSpeed: Math.hypot(f.groundX, f.groundY),
    loadKg: isCarrying(f) ? f.order.weight : 0,
    level: f.level,
  });
  const needed = toTarget + (obj.kind === 'depot' ? 0 : dist(obj.place, f.world.depot));
  hud.range.textContent = reach.meters == null
    ? `🔋 ${fmtClock(reach.seconds / TIME_SCALE)} of hovering left`
    : `🔋 ≈ ${fmtKm(reach.meters)} km left at this speed`;
  hud.range.classList.toggle('low', reach.meters != null && reach.meters < needed);
}

function updateSwapButton(f) {
  const btn = hud.swap;
  btn.classList.remove('poor', 'coming');
  if (f.swap) {
    btn.textContent = `🚁 ${Math.max(0, Math.ceil(f.swap.eta - f.rt))}s`;
    btn.classList.add('coming');
    btn.disabled = true;
    return;
  }
  const quote = eco.quoteBatterySwap(save, f.drone.id, f.battery);
  btn.disabled = quote.reason === 'full';
  if (quote.ok) btn.textContent = `🔋 Swap +${quote.addPct}% · ${quote.cost} 🪙`;
  else if (quote.reason === 'noCoins') { btn.textContent = `🔋 Swap ${quote.cost} 🪙`; btn.classList.add('poor'); }
  else btn.textContent = '🔋 Full';
}

function updateCoach(f) {
  const tut = game.tutorial;
  if (!tut) return;
  tut.update(f);
  for (const id of Object.values(FOCUS).flat()) $(id).classList.remove('pulse');
  if (tut.finished) { hud.coach.classList.add('hidden'); return; }
  const step = tut.current();
  hud.coachStep.textContent = `Step ${tut.index + 1} of ${tut.steps.length}`;
  hud.coachTitle.textContent = step.title;
  hud.coachText.textContent = step.text(input.touch, f);
  hud.coachWhy.textContent = step.why;
  for (const id of FOCUS[step.focus]) $(id).classList.add('pulse');
}

function updateTips(f) {
  if (game.tutorial && !game.tutorial.finished) return;
  if (game.tipUntil) return;
  const tip = pickTip(f, save.seen);
  if (!tip) return;
  markSeen(tip.id);
  hud.tipTitle.textContent = tip.title;
  hud.tipText.textContent = tip.text;
  hud.tip.classList.remove('hidden');
  game.tipUntil = performance.now() + 9000;
  audio.play('warn');
}

function tick(dt, now) {
  const f = game.flight;
  const frame = { ...input.read(), action: false };
  for (const ev of input.drain()) {
    if (ev === 'action') frame.action = true;
    else if (ev === 'mute') app.actions.toggleSound();
    else if (ev === 'swap') batterySwap();
    else if (ev === 'pause') { openPause(); return; }
    else if (ev.throttle != null) frame.throttle = ev.throttle;
  }
  stepFlight(f, frame, dt);
  handleEvents(f);
  if (f.status === 'ended') { renderer.draw(f, dt, now / 1000); finishFlight(); return; }
  updateCoach(f);
  updateTips(f);
  updateHud(f);
  renderer.draw(f, dt, now / 1000);
  audio.motor(f.alt > 0.3, Math.min(1, Math.hypot(f.airX, f.airY) / (f.drone.speedKmh * KMH_TO_MS)));
}

let last = performance.now();
function loop(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  if (game.mode === 'flight' && !game.paused) tick(dt, now);
  requestAnimationFrame(loop);
}

// ---- wiring ----
$('btn-pause').addEventListener('click', openPause);
$('btn-swap').addEventListener('click', batterySwap);
$('tip-close').addEventListener('click', () => { hud.tip.classList.add('hidden'); game.tipUntil = 0; });
$('coach-skip').addEventListener('click', () => { game.tutorial = null; commit({ ...save, tutorialDone: true }); hud.coach.classList.add('hidden'); for (const id of Object.values(FOCUS).flat()) $(id).classList.remove('pulse'); });
addEventListener('keydown', (e) => { if (game.paused && (e.code === 'Escape' || e.code === 'KeyP')) { resume(); } });
addEventListener('resize', () => renderer.resize());
addEventListener('orientationchange', () => setTimeout(() => renderer.resize(), 200));
document.addEventListener('visibilitychange', () => { if (document.hidden) openPause(); });
addEventListener('pointerdown', (e) => { if (e.pointerType === 'touch') $('hud').classList.add('touch-ui'); });
if (matchMedia('(pointer: coarse)').matches) $('hud').classList.add('touch-ui');
addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installEvent = e; ui.refresh(); });
addEventListener('appinstalled', () => { installEvent = null; ui.refresh(); });

// Mark the throttle setting that flies furthest on one battery.
const ecoSpeed = ecoThrottle();
const ecoButton = hud.throttles.reduce((best, b) => (Math.abs(b.dataset.throttle - ecoSpeed) < Math.abs(best.dataset.throttle - ecoSpeed) ? b : best));
ecoButton.classList.add('eco');
ecoButton.title = 'ECO: flies furthest on one battery';

renderer.resize();
ui.showTitle();
requestAnimationFrame(loop);

if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
  navigator.serviceWorker.register('sw.js').catch(() => { /* offline mode is a bonus, never block the game */ });
}
