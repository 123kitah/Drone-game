// Teaching. Two separate things live here:
//  1. The scripted tutorial (level 1 only, first time): a checklist of steps,
//     each with a "done" test that looks at the flight state.
//  2. Contextual tips (all later levels): short hints shown ONCE, the first
//     time the player meets something new. They never repeat.

import { TUNING } from './config.js';
import { dist } from './math.js';
import { checkAction, objectiveOf, isCarrying, overWater } from './flight.js';
import { safeDropHeight } from './orders.js';

const key = (touch, keyboardText, touchText) => (touch ? touchText : keyboardText);

export function createTutorial() {
  const steps = [
    {
      id: 'climb', focus: 'climb',
      title: 'Take off',
      text: (t) => key(t, 'Hold E to climb to 15 m. Watch the ALT number go up.', 'Hold the ▲ button to climb to 15 m. Watch ALT go up.'),
      why: 'A drone on the ground cannot move sideways. It must lift off first.',
      done: (f) => f.alt >= 15,
    },
    {
      id: 'throttle', focus: 'throttle',
      title: 'Set your speed',
      text: (t) => key(t, 'Press 3 to set the throttle to 75%.', 'Tap 75% in the speed bar.'),
      why: 'Faster = more battery per km. The ECO speed (50%) flies furthest on one battery. The 🔋 number at the top shows how far you can still go.',
      done: (f) => f.throttle >= 0.75,
    },
    {
      id: 'toPickup', focus: 'move',
      title: 'Fly to the pickup',
      text: (t) => key(t, 'Use W A S D (or arrow keys) to fly to the green ring. The arrow around your drone points the way.', 'Drag the left stick to fly to the green ring. The arrow around your drone points the way.'),
      why: 'Check SPEED in km/h and the distance in the top bar.',
      done: (f) => dist(f, objectiveOf(f).place) < TUNING.padRadius * 0.8,
    },
    {
      id: 'descendPickup', focus: 'down',
      title: 'Come down to the pad',
      text: (t) => key(t, `Slow down and hold Q until ALT is below ${TUNING.pickupAlt} m.`, `Hold ▼ until ALT is below ${TUNING.pickupAlt} m.`),
      why: 'You can only pick up a parcel when you are low and slow.',
      done: (f) => f.phase !== 'toPickup' || (dist(f, objectiveOf(f).place) < f.world.places[0].r && f.alt <= TUNING.pickupAlt),
    },
    {
      id: 'pickup', focus: 'action',
      title: 'Pick up the parcel',
      text: (t) => key(t, 'Press SPACE.', 'Tap the big PICK UP button.'),
      why: 'The button glows green when the pickup is allowed. If it refuses, read the message - it tells you what to fix.',
      done: (f) => f.phase !== 'toPickup',
    },
    {
      id: 'toDrop', focus: 'climb',
      title: 'Deliver it',
      text: (t) => key(t, 'Climb a little and fly to the orange ring.', 'Climb a little with ▲ and fly to the orange ring.'),
      why: 'Fly high over buildings. Stay inside the ring when you come down.',
      done: (f) => f.phase === 'returning' || (isCarrying(f) && dist(f, objectiveOf(f).place) < TUNING.padRadius * 0.8),
    },
    {
      id: 'drop', focus: 'action',
      title: 'Drop it safely',
      text: (t, f) => key(t, `Hold Q until ALT is below ${safeDropHeight(f.order)} m, then press SPACE.`, `Hold ▼ until ALT is below ${safeDropHeight(f.order)} m, then tap DROP.`),
      why: 'Dropped from high up, a parcel breaks. The closer to the centre, the more you earn.',
      done: (f) => f.phase === 'returning',
    },
    {
      id: 'home', focus: 'move',
      title: 'Fly home and land',
      text: (t) => key(t, 'Fly back into the blue H ring, slow down, and press SPACE to land.', 'Fly back into the blue H ring, slow down, and tap LAND.'),
      why: 'Always keep enough battery to come back. A dead battery means a tow fee.',
      done: (f) => f.status === 'ended',
    },
  ];

  let index = 0;
  return {
    steps,
    get index() { return index; },
    get finished() { return index >= steps.length; },
    current: () => steps[index] ?? null,
    update(f) {
      while (index < steps.length && steps[index].done(f)) index++;
    },
  };
}

// ---- contextual tips -------------------------------------------------------

export const TIPS = [
  {
    id: 'tipBuilding',
    title: 'Red building ahead',
    text: 'It is taller than your drone. Climb above it before you reach it, or you crash.',
    when: (f) => f.world.buildings.some((b) => b.height + TUNING.roofClearance + 3 > f.alt && nearRect(f, b, 220)),
  },
  {
    id: 'tipFragile',
    title: 'Fragile parcel',
    text: `Fragile parcels need a drop below ${TUNING.fragileDropAlt} m. Descend slowly over the ring.`,
    when: (f) => f.order.fragile && f.phase === 'toDrop',
  },
  {
    id: 'tipNoFly',
    title: 'Restricted airspace',
    text: 'You flew into a no-fly zone. This costs 25% of your reward. Fly around the red circle.',
    when: (f) => f.inNoFly,
  },
  {
    id: 'tipWater',
    title: 'Over water',
    text: 'If the battery dies here, the drone sinks - that is a crash. Keep battery for the crossing, or fly around the shore.',
    when: (f) => f.world.water.length > 0 && overWater(f) && f.battery < 45,
  },
  {
    id: 'tipBattery',
    title: 'Low battery',
    text: 'Below 25%: head home, slow down, or order a BATTERY SWAP (R key or 🔋 button): a support drone brings a fresh battery, at a higher price than the depot. At 0% with no swap coming (and no sun on a solar panel), the drone lands and you pay a tow fee.',
    when: (f) => f.battery < 25 && f.phase !== 'returning',
  },
  {
    id: 'tipHeadwind',
    title: 'Fighting the wind',
    text: 'You are barely moving over the ground. Wind is weaker near the ground, so lower your altitude (but stay above roofs).',
    when: (f) => f.level.windKmh >= 12 && f.alt > 25 && f.rt > 6 && Math.hypot(f.groundX, f.groundY) < 0.35 * Math.hypot(f.airX, f.airY) && Math.hypot(f.airX, f.airY) > 3,
  },
  {
    id: 'tipPickupDenied',
    title: 'Pickup refused?',
    text: 'You must be inside the ring, below the height limit and moving slowly. Wind pushes you, so steer against it.',
    when: (f) => f.phase === 'toPickup' && dist(f, objectiveOf(f).place) < 130 && !checkAction(f).ok && f.rt > 15,
  },
];

function nearRect(f, b, range) {
  const dx = Math.max(b.x - f.x, 0, f.x - (b.x + b.w));
  const dy = Math.max(b.y - f.y, 0, f.y - (b.y + b.d));
  return Math.hypot(dx, dy) < range;
}

// Returns the first tip that applies and has never been shown, or null.
export function pickTip(f, seen) {
  return TIPS.find((tip) => !seen[tip.id] && tip.when(f)) ?? null;
}
