// All menu screens (title, levels, depot, hangar, results, dialogs).
// This file only DRAWS screens and forwards clicks to `app.actions`.
// The rules (money, orders) live in economy.js / orders.js, never here.

import { h, clear } from './dom.js';
import { DRONES, LEVELS, TUNING } from './config.js';
import * as eco from './economy.js';
import { assessOrder, previewReward } from './orders.js';
import { findPlace } from './world.js';
import { fmtCoins, fmtKm, fmtClock, compassName } from './math.js';
import { rankOf, starsFor, nextStarIn, totalStars, maxStars, missionText, RANKS } from './progress.js';

const CONDITION_ICON = { rain: '🌧️', storm: '⛈️' };
// Longest range any drone can reach (all packs fitted): the end of the Range bar.
const MAX_RANGE_KM = Math.max(...DRONES.map((d) => d.rangeKm * eco.packRangeFactor(d.maxPacks)));

export function createUI({ root, modalRoot, app }) {
  let render = () => {};

  const show = (build) => {
    render = build;
    clear(root);
    root.classList.remove('hidden');
    root.append(build());
  };
  const hide = () => { root.classList.add('hidden'); clear(root); render = () => {}; };
  const refresh = () => { if (!root.classList.contains('hidden')) show(render); };

  const closeModal = () => { clear(modalRoot); modalRoot.classList.add('hidden'); };
  const modal = (...content) => {
    clear(modalRoot);
    modalRoot.classList.remove('hidden');
    modalRoot.append(h('div', { class: 'modal-backdrop' }, h('div', { class: 'modal', role: 'dialog', 'aria-modal': 'true' }, ...content)));
  };

  // ---------- small building blocks ----------
  const button = (label, onClick, cls = '', disabled = false) =>
    h('button', { class: `btn ${cls}`, onClick: () => { app.actions.click(); onClick(); }, disabled }, label);
  const coinChip = () => h('div', { class: 'chip coins' }, '🪙 ', fmtCoins(app.save.coins));
  const topbar = (title, { back, right } = {}) =>
    h('header', { class: 'topbar' },
      back ? button('← Back', back, 'ghost small') : h('span'),
      h('h1', {}, title),
      h('div', { class: 'topbar-right' }, right, coinChip()));
  const batteryMeter = (pct) => {
    const bar = h('div', { class: `meter ${pct < 25 ? 'low' : pct < 50 ? 'mid' : ''}` });
    const fill = h('div', { class: 'meter-fill' });
    fill.style.width = `${Math.max(2, Math.min(100, pct))}%`;
    bar.append(fill);
    return bar;
  };
  const starText = (n) => '★'.repeat(n) + '☆'.repeat(3 - n);
  const progressMeter = (fraction, cls = '') => {
    const fill = h('div', { class: 'meter-fill' });
    fill.style.width = `${Math.round(Math.max(0.02, Math.min(1, fraction)) * 100)}%`;
    return h('div', { class: `meter ${cls}` }, fill);
  };

  // Pilot rank: name, XP bar, what the next rank gives.
  function pilotCard() {
    const rank = rankOf(app.save.xp);
    return h('section', { class: 'card pilot' },
      h('div', { class: 'pilot-head' },
        h('span', { class: 'pilot-badge' }, `${rank.index + 1}`),
        h('div', {}, h('p', { class: 'fine' }, 'PILOT RANK'), h('h2', {}, rank.name)),
        h('div', { class: 'pilot-stars' }, h('b', {}, `★ ${totalStars(app.save.progress)}`), h('span', { class: 'fine' }, ` / ${maxStars()} stars`))),
      progressMeter(rank.fraction, 'xp'),
      h('p', { class: 'fine' }, rank.next
        ? `${fmtCoins(app.save.xp)} XP · ${fmtCoins(rank.next.xp - app.save.xp)} XP to ${rank.next.name} (+${Math.round(TUNING.rankPayBonus * 100)}% pay per rank)`
        : `${fmtCoins(app.save.xp)} XP · top rank reached (${RANKS.length - 1} rank bonuses)`));
  }

  // Today's 3 missions with progress.
  function missionsCard() {
    const { list } = app.save.missions;
    const done = list.filter((m) => m.progress >= m.target).length;
    return h('section', { class: 'card missions' },
      h('div', { class: 'missions-head' }, h('h2', {}, "🎯 Today's missions"), h('span', { class: 'fine' }, `${done}/${list.length} done · new ones at midnight`)),
      list.map((m) => {
        const complete = m.progress >= m.target;
        return h('div', { class: `mission ${complete ? 'complete' : ''}` },
          h('div', { class: 'mission-row' }, h('span', {}, complete ? '✅ ' : '', missionText(m)), h('b', { class: 'reward-small' }, `🪙 ${fmtCoins(m.reward)}`)),
          progressMeter(m.progress / m.target, 'thin'),
          h('span', { class: 'fine' }, `${fmtCoins(m.progress)} / ${fmtCoins(m.target)}`));
      }));
  }

  // Drone condition with its repair buttons (depot panel).
  const conditionPanel = (drone, condition) => {
    if (condition >= 100) return h('p', { class: 'stat-line' }, '🔧 Condition 100%');
    const grounded = eco.isGrounded(app.save, drone.id);
    const free = eco.emergencyRepairAvailable(app.save, drone.id);
    return h('div', { class: 'stack' },
      h('p', { class: 'stat-line' }, `🔧 Condition ${Math.round(condition)}%${grounded ? ' · GROUNDED' : ''}`),
      batteryMeter(condition),
      free
        ? button(`🔧 Free emergency repair to ${TUNING.minFlyCondition}%`, () => app.actions.emergencyRepair(), 'warn')
        : button(`🔧 Repair (${fmtCoins(eco.repairCost(drone, condition))} 🪙)`, () => app.actions.repair(), grounded ? 'warn' : '', app.save.coins < 1));
  };
  const statBar = (label, fraction, text) => {
    const fill = h('div', { class: 'meter-fill' });
    fill.style.width = `${Math.round(Math.max(0.05, Math.min(1, fraction)) * 100)}%`;
    return h('div', { class: 'statbar' }, h('span', {}, label), h('div', { class: 'meter thin' }, fill), h('b', {}, text));
  };
  const conditionChips = (level) => {
    const wind = Math.round(level.windKmh);
    const [dx, dy] = [Math.cos((level.windDeg * Math.PI) / 180), Math.sin((level.windDeg * Math.PI) / 180)];
    return [
      wind > 0 ? h('span', { class: 'chip' }, `🌬️ ${wind} km/h → ${compassName(dx, dy)}`) : h('span', { class: 'chip' }, '🌤️ Calm'),
      level.gustKmh ? h('span', { class: 'chip warn' }, `💨 gusts ±${level.gustKmh}`) : null,
      CONDITION_ICON[level.weather] ? h('span', { class: 'chip warn' }, `${CONDITION_ICON[level.weather]} ${level.weather}`) : null,
      level.night ? h('span', { class: 'chip warn' }, '🌙 night') : null,
      level.noFly ? h('span', { class: 'chip warn' }, `🚫 ${level.noFly} no-fly`) : null,
    ];
  };

  // ---------- screens ----------
  function showTitle() {
    show(() =>
      h('main', { class: 'screen title' },
        h('div', { class: 'logo' }, '🚁'),
        h('h1', { class: 'brand' }, 'DroneDash ', h('span', {}, 'Kampala')),
        h('p', { class: 'tagline' }, 'Roads jammed? Go over them. Pick up, fly, drop safely, earn coins, buy a better drone.'),
        h('div', { class: 'stack' },
          button(app.save.tutorialDone ? '▶ Play' : '▶ Start your first flight', () => app.actions.openLevels(), 'primary big'),
          app.canInstall() ? button('⬇ Install app', () => app.actions.install(), 'big') : null,
          button(app.save.settings.sound ? '🔊 Sound on' : '🔇 Sound off', () => app.actions.toggleSound(), 'ghost')),
        h('p', { class: 'fine' }, app.isIos() && !app.isStandalone() ? 'On iPhone: tap Share, then "Add to Home Screen" to install.' : 'Keyboard: W A S D move · E / Q altitude · 1-4 speed · Space action. Touch: on-screen controls.')));
  }

  function showLevels() {
    show(() =>
      h('main', { class: 'screen' },
        topbar('Choose a district', { back: () => app.actions.openTitle(), right: button('🛠 Hangar', () => app.actions.openHangar(), 'small') }),
        h('div', { class: 'overview' }, pilotCard(), missionsCard()),
        h('p', { class: 'muted pad' }, `${app.save.unlocked} of ${LEVELS.length} districts open. Orders never run out: every delivery earns coins, XP, stars and mission progress.`),
        h('div', { class: 'grid levels' },
          LEVELS.map((level) => {
            const locked = level.id > app.save.unlocked;
            const done = app.save.progress[level.id] ?? 0;
            const easy = DRONES.find((d) => d.id === level.easyDrone);
            return h('button', { class: `card level ${locked ? 'locked' : ''}`, disabled: locked, onClick: () => { app.actions.click(); app.actions.openLevel(level.id); } },
              h('div', { class: 'level-num' }, locked ? '🔒' : level.id),
              h('h3', {}, level.name),
              h('p', { class: 'muted' }, level.district),
              h('div', { class: 'chips' }, conditionChips(level)),
              h('p', { class: 'fine' }, level.tutorial ? 'Includes a guided tutorial' : `Recommended: ${easy.name} or better`),
              locked
                ? h('div', { class: 'progress' }, 'Finish the previous district')
                : h('div', { class: 'progress' },
                  h('span', { class: 'stars' }, starText(starsFor(level, done))),
                  ` ${done} deliveries`,
                  h('span', { class: 'fine' }, nextStarIn(level, done) == null ? ' · complete!' : ` · next ★ in ${nextStarIn(level, done)}`)));
          }))));
  }

  const reasonText = (reason, drone) => {
    if (reason.code === 'damaged') return `${drone.name} is too damaged to fly. Repair it first.`;
    if (reason.code === 'weight') return `Too heavy for ${drone.name} (max ${reason.max} kg)`;
    if (reason.code === 'range') return `Too far for ${drone.name}: needs ${reason.needPct}% battery`;
    return `Battery too low: needs ${reason.needPct}%, you have ${reason.have}%. Charge first.`;
  };

  function orderCard(order, drone, battery) {
    const { level, world } = app;
    const a = assessOrder(order, drone, battery, world, level);
    const from = findPlace(world, order.fromId);
    const to = findPlace(world, order.toId);
    return h('article', { class: `card order ${a.ok ? '' : 'blocked'}` },
      h('div', { class: 'order-head' },
        h('span', { class: 'order-icon' }, order.icon),
        h('div', {}, h('h3', {}, order.itemName, ' · ', `${order.weight} kg`), h('p', { class: 'muted' }, `${from.name} → ${to.name}`)),
        h('div', { class: 'reward' }, '🪙 ', fmtCoins(previewReward(order, level.id - 1)))),
      h('div', { class: 'chips' },
        order.fragile ? h('span', { class: 'chip warn' }, `🥚 fragile · drop < ${TUNING.fragileDropAlt} m`) : null,
        level.rush
          ? h('span', { class: 'chip warn' }, `⏱️ rush: ≤ ${fmtClock(order.expressSec)} = +${Math.round(TUNING.rushOnTimeBonus * 100)}%, late −${Math.round(TUNING.rushLatePenalty * 100)}%`)
          : h('span', { class: 'chip' }, `⚡ express ≤ ${fmtClock(order.expressSec)}`),
        h('span', { class: 'chip' }, `📏 ${fmtKm(order.tripM)} km round trip`),
        h('span', { class: 'chip' }, `🔋 ~${a.needPct}% battery`)),
      a.ok
        ? button('Fly this order', () => app.actions.startOrder(order), 'primary')
        : h('div', { class: 'blocked-why' }, a.reasons.map((r) => h('p', {}, '⛔ ', reasonText(r, drone)))));
  }

  function showDepot() {
    show(() => {
      const { save, level } = app;
      const drone = eco.droneById(save.active);
      const worn = eco.effectiveDrone(save, drone.id);
      const { battery, condition } = save.owned[drone.id];
      const missingCost = eco.chargeCost(worn, battery, 100);
      const stuck = eco.emergencyChargeAvailable(save, drone.id);
      const done = save.progress[level.id] ?? 0;
      return h('main', { class: 'screen' },
        topbar(`${level.id}. ${level.name}`, { back: () => app.actions.openLevels(), right: button('🛠 Hangar', () => app.actions.openHangar(), 'small') }),
        h('div', { class: 'chips conditions' }, conditionChips(level), h('span', { class: 'chip stars' }, `${starText(starsFor(level, done))} ${done} deliveries${nextStarIn(level, done) == null ? '' : ` · next ★ in ${nextStarIn(level, done)}`}`)),
        h('div', { class: 'depot' },
          h('section', { class: 'card drone-panel' },
            h('h2', {}, 'Your drone'),
            h('div', { class: 'drone-name', 'data-color': drone.id }, h('span', { class: 'dot' }), h('b', {}, drone.name), h('span', { class: 'muted' }, drone.tagline)),
            h('p', { class: 'stat-line' }, `🔋 Battery ${Math.floor(battery)}%`),
            batteryMeter(battery),
            h('div', { class: 'stack' },
              battery >= 100
                ? h('p', { class: 'muted' }, 'Fully charged.')
                : button(`⚡ Charge to full (${missingCost} 🪙)`, () => app.actions.charge(), 'primary', save.coins < 1),
              stuck ? button('☀️ Free emergency charge', () => app.actions.emergencyCharge(), 'warn') : null,
              stuck ? h('p', { class: 'fine' }, `You cannot afford a charge, so you get a free emergency top-up to ${TUNING.emergencyBatteryPct}%.`) : null),
            conditionPanel(drone, condition),
            h('p', { class: 'fine' }, `Carries ${worn.payloadKg} kg · top speed ${Math.round(worn.speedKmh)} km/h · range ${worn.rangeKm.toFixed(1)} km${condition < 100 ? ' (reduced by damage)' : ''}`),
            h('p', { class: 'fine' }, `🔋 ${worn.packs} battery pack${worn.packs > 1 ? 's' : ''}${worn.solar ? ' · ☀️ solar panel' : ''} · upgrades in the Hangar`)),
          h('section', { class: 'orders' },
            h('h2', {}, 'Orders waiting'),
            app.orders.length ? app.orders.map((o) => orderCard(o, worn, battery)) : h('p', { class: 'muted' }, 'No orders right now.'))));
    });
  }

  function showHangar() {
    show(() => {
      const { save } = app;
      const active = eco.droneById(save.active);
      return h('main', { class: 'screen' },
        topbar('Hangar', { back: () => app.actions.back() }),
        h('p', { class: 'muted pad' }, `Selling is only possible if you keep at least one drone. Trade-in pays ${Math.round(TUNING.tradeInRate * 100)}% of what the drone and its upgrades cost new; damage lowers it.`),
        h('div', { class: 'grid drones' }, DRONES.map((drone) => droneCard(drone, save, active))));
    });
  }

  function droneCard(drone, save, active) {
    const owned = save.owned[drone.id];
    const isActive = save.active === drone.id;
    const real = owned ? eco.effectiveDrone(save, drone.id) : drone; // with upgrades and damage
    const actions = [];
    if (owned) {
      if (!isActive) actions.push(button('Select', () => app.actions.selectDrone(drone.id), 'primary'));
      if (owned.condition < 100) {
        actions.push(button(`🔧 Repair (${fmtCoins(eco.repairCost(drone, owned.condition))} 🪙)`, () => app.actions.repair(drone.id), '', save.coins < 1));
      }
      actions.push(...upgradeButtons(drone, save));
      const sale = eco.canSell(save, drone.id);
      actions.push(button(sale.ok ? `Sell for ${fmtCoins(sale.value)} 🪙` : 'Sell', () => confirmSell(drone, sale.value), 'ghost', !sale.ok));
      if (!sale.ok) actions.push(h('p', { class: 'fine' }, 'Keep at least one drone - you could not earn without one.'));
    } else {
      const plain = eco.quoteBuy(save, drone.id);
      actions.push(button(`Buy · ${fmtCoins(drone.price)} 🪙`, () => app.actions.buyDrone(drone.id), 'primary', !plain.ok));
      if (!plain.ok) actions.push(h('p', { class: 'fine' }, `Need ${fmtCoins(plain.shortfall)} more coins.`));
      const activeValue = active ? eco.tradeInValue(active, save.owned[active.id]) : 0;
      if (activeValue > 0) {
        const trade = eco.quoteBuy(save, drone.id, active.id);
        actions.push(button(`Trade in ${active.name} · pay ${fmtCoins(Math.max(0, trade.cost ?? 0))} 🪙`, () => confirmTrade(drone, active, trade), '', !trade.ok));
        actions.push(h('p', { class: 'fine' }, trade.ok
          ? `${active.name} is worth ${fmtCoins(trade.credit)} 🪙 as trade-in.`
          : `Even with ${active.name} (${fmtCoins(activeValue)} 🪙) you need ${fmtCoins(trade.shortfall ?? 0)} more. Nothing is sold.`));
      }
    }
    const solarText = { none: 'no room (too small)', optional: owned?.solar ? 'fitted' : 'can be fitted', builtin: 'built in' }[drone.solarMount];
    return h('article', { class: `card drone ${isActive ? 'active' : ''} ${owned ? 'owned' : ''}`, 'data-color': drone.id },
      h('div', { class: 'drone-head' }, h('span', { class: 'dot' }), h('h3', {}, drone.name), isActive ? h('span', { class: 'badge' }, 'ACTIVE') : owned ? h('span', { class: 'badge soft' }, 'OWNED') : null),
      h('p', { class: 'muted' }, drone.tagline),
      owned ? statBar('Condition', owned.condition / 100, `${Math.round(owned.condition)}%`) : null,
      statBar('Speed', real.speedKmh / 110, `${Math.round(real.speedKmh)} km/h`),
      statBar('Range', real.rangeKm / MAX_RANGE_KM, `${Math.round(real.rangeKm)} km`),
      statBar('Payload', real.payloadKg / 25, `${real.payloadKg} kg`),
      statBar('Wind', (1 - drone.windSens) / 0.65, drone.windSens > 0.8 ? 'weak' : drone.windSens > 0.5 ? 'ok' : 'strong'),
      h('p', { class: 'fine' }, `🔋 Packs: ${owned ? `${owned.packs} of ` : 'up to '}${drone.maxPacks} · ☀️ Solar: ${solarText} · full charge ${real.chargeFull} 🪙`),
      h('div', { class: 'stack' }, actions));
  }

  // Extra battery pack and solar panel for a drone you own.
  function upgradeButtons(drone, save) {
    const slot = save.owned[drone.id];
    const out = [];
    const pack = eco.quotePack(save, drone.id);
    if (pack.reason !== 'max') {
      const gain = Math.round((eco.packRangeFactor(slot.packs + 1) / eco.packRangeFactor(slot.packs) - 1) * 100);
      out.push(button(`🔋 Add battery pack (${fmtCoins(eco.packPrice(drone))} 🪙)`, () => app.actions.buyPack(drone.id), '', !pack.ok));
      out.push(h('p', { class: 'fine' }, `+${gain}% range, −${Math.round(TUNING.packPayloadCost * 100)}% payload (packs are heavy). Switches packs by itself in flight.`));
    }
    const solar = eco.quoteSolar(save, drone.id);
    if (drone.solarMount === 'optional' && !slot.solar) {
      out.push(button(`☀️ Fit solar panel (${fmtCoins(eco.solarPrice(drone))} 🪙)`, () => app.actions.buySolar(drone.id), '', !solar.ok));
      out.push(h('p', { class: 'fine' }, `Uses ${Math.round(TUNING.solarFlightShare * 100)}% less power in sun, recharges slowly when landed. Useless at night.`));
    }
    return out;
  }

  function confirmSell(drone, value) {
    modal(h('h2', {}, `Sell ${drone.name}?`), h('p', {}, `You get ${fmtCoins(value)} 🪙. You cannot undo this.`),
      h('div', { class: 'row' }, button('Cancel', closeModal, 'ghost'), button('Sell', () => { closeModal(); app.actions.sellDrone(drone.id); }, 'warn')));
  }
  function confirmTrade(drone, old, trade) {
    modal(h('h2', {}, `Trade in ${old.name} for ${drone.name}?`),
      h('p', {}, `${old.name} is traded in for ${fmtCoins(trade.credit)} 🪙. You pay ${fmtCoins(trade.cost)} 🪙. You will own ${drone.name} only.`),
      h('div', { class: 'row' }, button('Cancel', closeModal, 'ghost'), button('Trade in', () => { closeModal(); app.actions.buyDrone(drone.id, old.id); }, 'primary')));
  }

  // ---------- dialogs ----------
  function showLevelIntro(level, onDone) {
    modal(h('h2', {}, `${level.id}. ${level.name}`),
      level.news.map((n) => h('div', { class: 'news' }, h('span', { class: 'news-icon' }, n.icon), h('div', {}, h('b', {}, n.title), h('p', {}, n.body)))),
      h('div', { class: 'row' }, button(level.tutorial ? "Let's fly" : 'Got it', () => { closeModal(); onDone(); }, 'primary')));
  }

  function showPause({ onResume, onAbort, abortFee }) {
    const sound = () => { app.actions.toggleSound(); showPause({ onResume, onAbort, abortFee }); };
    modal(h('h2', {}, 'Paused'),
      h('ul', { class: 'keys' },
        h('li', {}, h('b', {}, 'W A S D / arrows'), ' fly'), h('li', {}, h('b', {}, 'E / Q'), ' up / down'),
        h('li', {}, h('b', {}, '1 2 3 4'), ' speed 25 / 50 / 75 / 100%'), h('li', {}, h('b', {}, 'Space'), ' pick up / drop'),
        h('li', {}, h('b', {}, 'R'), ' battery swap (a support drone brings a fresh battery, costs more than the depot)'),
        h('li', {}, h('b', {}, 'Esc'), ' pause · ', h('b', {}, 'M'), ' sound')),
      h('div', { class: 'stack' },
        button('▶ Resume', () => { closeModal(); onResume(); }, 'primary'),
        button(app.save.settings.sound ? '🔊 Sound on' : '🔇 Sound off', sound, 'ghost'),
        button(abortFee ? `Abort trip (tow fee ${abortFee} 🪙)` : 'Abort trip (free)', () => { closeModal(); onAbort(); }, 'warn')));
  }

  const OUTCOME = {
    complete: ['✅', 'Trip complete'],
    crashed: ['💥', 'Crashed!'],
    splashed: ['💦', 'Sank in the lake!'],
    towed: ['🚚', 'Drone towed home'],
    failed: ['🔋', 'Battery died at the depot'],
    aborted: ['↩️', 'Trip aborted'],
  };

  function showResult(r) {
    const [icon, title] = OUTCOME[r.outcome];
    modal(h('div', { class: 'result-icon' }, icon), h('h2', {}, title),
      r.reward
        ? h('table', { class: 'lines' }, r.reward.lines.map((l) => h('tr', {}, h('td', {}, l.label), h('td', { class: l.amount < 0 ? 'neg' : 'pos' }, `${l.amount > 0 ? '+' : ''}${fmtCoins(l.amount)}`))))
        : h('p', { class: 'muted' }, 'No delivery was made, so no reward.'),
      r.fee ? h('p', { class: 'neg' }, `Tow fee: −${fmtCoins(r.fee)} 🪙`) : null,
      r.damage && r.repair ? h('p', { class: 'neg' }, `🔧 Drone damaged: −${r.damage.lost}% condition (now ${r.repair.condition}%). Damaged drones are slower, fly shorter and sell for less.`) : null,
      r.damage && !r.repair ? h('p', { class: 'pos' }, '✅ Drone repaired to 100%.') : null,
      r.reward ? h('p', { class: 'total' }, `Earned ${fmtCoins(r.reward.total)} 🪙`) : null,
      r.levelDone ? h('p', { class: 'unlock' }, r.nextName ? `🎉 District complete! "${r.nextName}" unlocked.` : '🎉 Final district complete!') : null,
      progressSummary(r),
      h('div', { class: 'stack' }, resultActions(r)));
  }

  // XP, rank, stars and missions earned on this trip.
  function progressSummary(r) {
    const g = r.gains;
    return h('div', { class: 'gains' },
      h('p', {}, g ? h('b', {}, `+${g.xp} XP · `) : null, `Pilot rank: ${r.rank.name}`),
      progressMeter(r.rank.fraction, 'xp'),
      g?.promotedTo ? h('p', { class: 'unlock' }, `🎖️ Promoted to ${g.promotedTo}! Deliveries now pay +${Math.round(r.rank.payBonus * 100)}%.`) : null,
      g?.newStar ? h('p', { class: 'unlock' }, `⭐ New star in ${app.level.name}!`) : null,
      h('p', { class: 'fine' }, `${app.level.name}: ${starText(r.stars)}${r.nextStarIn == null ? ' - all stars earned' : ` - ${r.nextStarIn} more deliver${r.nextStarIn > 1 ? 'ies' : 'y'} for the next star`}`),
      (g?.missions ?? []).map((m) => h('p', { class: 'pos' }, `🎯 Mission done: ${missionText(m)} +${fmtCoins(m.reward)} 🪙`)));
  }

  // What to do next: the next district (if just unlocked), the best next
  // order (charging first if needed), or back to the depot.
  function resultActions(r) {
    const go = (action) => () => { closeModal(); action(); };
    const actions = [];
    const failed = !r.delivered;
    if (r.repair) {
      const { condition, cost, grounded, free, affordable } = r.repair;
      if (free) actions.push(button(`🔧 Free emergency repair to ${TUNING.minFlyCondition}%`, app.actions.repairFromResult, 'warn'));
      else actions.push(button(`🔧 Repair drone (${condition}% → up to 100%, ${fmtCoins(cost)} 🪙)`, app.actions.repairFromResult, grounded ? 'warn' : '', !affordable));
      if (grounded) actions.push(h('p', { class: 'fine' }, 'Your drone is grounded until it is repaired.'));
    }
    if (failed) {
      if (r.retry) {
        const label = r.retry.chargeCost ? `↻ Charge (${r.retry.chargeCost} 🪙) and retry this delivery` : '↻ Retry this delivery';
        actions.push(button(label, go(app.actions.retry), 'primary'));
      } else {
        actions.push(h('p', { class: 'fine' }, 'Retry is not possible yet: repair or charge the drone, or earn coins with a shorter order.'));
      }
    }
    if (r.nextLevel) actions.push(button(`Next district: ${r.nextLevel.name} →`, go(app.actions.nextLevel), 'primary'));
    if (r.next) {
      const { order, chargeCost: cost } = r.next;
      const what = `${order.icon} ${order.itemName} · 🪙 ${fmtCoins(previewReward(order, app.level.id - 1))}`;
      const label = cost ? `⚡ Charge (${cost} 🪙) and fly next: ${what}` : `Next delivery: ${what}`;
      actions.push(button(label, go(app.actions.nextDelivery), r.nextLevel || (failed && r.retry) ? '' : 'primary'));
    } else {
      actions.push(h('p', { class: 'fine' }, 'No order fits your drone, battery and coins right now. Visit the depot or the hangar.'));
    }
    actions.push(button('Back to depot', go(app.actions.afterResult), 'ghost'));
    return actions;
  }

  return { showTitle, showLevels, showDepot, showHangar, showLevelIntro, showPause, showResult, hide, refresh, closeModal };
}
