// Every tunable number lives in this file. To rebalance the game, change a
// number here - never inside the game logic.

// 1 real second = TIME_SCALE simulated seconds for horizontal flight and
// battery. Without this a 3 km delivery would take minutes of real time.
// Altitude is NOT compressed (heights are small, and it keeps controls snappy).
export const TIME_SCALE = 15;
export const ALT_MAX = 60; // metres, flight ceiling
export const KMH_TO_MS = 1 / 3.6;

export const TUNING = Object.freeze({
  // flight feel
  climbRate: 12, // m/s going up
  descendMax: 10, // m/s fastest descent
  descendEase: 1.2, // descent speed = altitude * this (slows near the ground)
  descendMin: 1.5, // m/s slowest descent, so landing never takes forever
  accel: 2.2, // how quickly the drone reaches the commanded speed
  groundAlt: 0.3, // below this the motors are off ("landed")
  flightAlt: 1.0, // below this the drone cannot move sideways
  // collisions
  droneRadius: 14, // metres
  roofClearance: 2, // metres above a roof that is still safe
  // world
  padRadius: 90,
  depotRadius: 100,
  // delivery rules
  pickupAlt: 3.5,
  pickupMaxKmh: 12,
  dropMaxKmh: 15,
  safeDropAlt: 3,
  fragileDropAlt: 1.5,
  // battery model (see physics.js)
  hoverDrain: 0.15, // share of cruise drain used just to hover
  loadDrain: 0.6, // +60% drain at full payload
  climbDrain: 0.5, // +50% drain while climbing
  loadSlow: 0.15, // -15% top speed at full payload
  descentDrain: 0.7, // descending needs less thrust than hovering (gravity helps)
  takeoffOverheadPct: 3,
  reservePct: 10, // safety margin the order board insists on
  // economy
  tradeInRate: 0.55,
  emergencyBatteryPct: 30,
  towFee: 20,
  // battery swap: a support drone flies a fresh battery out to you
  swapCallout: 10, // flat call-out fee, coins
  swapRate: 3, // each % costs 3x the depot price
  swapMinPct: 10, // smallest top-up worth sending a drone for
  swapDelay: 4, // real seconds until the support drone reaches you
  // battery packs: each extra pack adds a full battery, but its weight costs
  // some range and payload, so 2 packs = about 1.76x range, not 2x
  packMassPenalty: 0.12, // each extra pack: -12% efficiency of all packs
  packPayloadCost: 0.15, // each extra pack: -15% payload capacity
  packPriceRate: 0.25, // a pack costs 25% of the drone's price...
  packPriceMin: 80, // ...but never less than this
  // solar skin: only on drones with room on top. Helps a little in sun, nothing at night
  solarFlightShare: 0.12, // in clear sun, cuts power use by 12%
  solarLandedRate: 0.03, // % of battery per simulated second while landed in clear sun
  solarRestartPct: 10, // after a dead battery, the drone may take off again at this level
  solarPayloadCost: 0.05, // the panel's weight: -5% payload
  solarPriceRate: 0.3,
  solarPriceMin: 200,
  // damage and repair (condition 0-100%, stored per drone)
  crashDamage: 40, // condition lost per crash
  minFlyCondition: 25, // below this the drone is grounded until repaired
  repairBase: 20, // coins to fix 100% damage on any drone...
  repairRate: 0.12, // ...plus 12% of the drone's price
  wornSpeed: 0.25, // a 0% drone is 25% slower...
  wornRange: 0.4, // ...and has 40% less range
  wornResale: 0.6, // ...and its trade-in value drops by up to 60%
  baseReward: 15,
  rewardPerKm: 40,
  rewardPerKg: 4,
  levelBonus: 0.12,
  expressMetersPerSec: 7.5, // express deadline assumes this average speed
  startCoins: 60,
  // long-term progress
  rankPayBonus: 0.03, // each pilot rank adds 3% to delivery pay
  rushOnTimeBonus: 0.5, // rush hour: on time pays +50%...
  rushLatePenalty: 0.3, // ...late pays -30%
});

// A drone's real-world stats. rangeKm = distance on one battery pack, empty, no
// wind, flying at top speed. windSens = how much wind pushes it (1 = a lot).
// maxPacks = battery packs it can carry. solarMount: 'none' (too small for a useful
// panel), 'optional' (can be fitted in the hangar) or 'builtin' (comes with one).
export const DRONES = Object.freeze([
  { id: 'sparrow', name: 'Sparrow', tagline: 'Starter. Light parcels, short hops.', color: '#8be9fd', price: 0, speedKmh: 36, rangeKm: 12, payloadKg: 1, windSens: 1.0, chargeFull: 2, maxPacks: 2, solarMount: 'none' },
  { id: 'kite', name: 'Kite', tagline: 'A bit faster, carries a laptop.', color: '#a6e22e', price: 400, speedKmh: 48, rangeKm: 20, payloadKg: 2, windSens: 0.85, chargeFull: 3, maxPacks: 2, solarMount: 'none' },
  { id: 'falcon', name: 'Falcon', tagline: 'Good all-rounder for town runs.', color: '#ffd166', price: 1100, speedKmh: 62, rangeKm: 32, payloadKg: 4, windSens: 0.7, chargeFull: 5, maxPacks: 3, solarMount: 'optional' },
  { id: 'osprey', name: 'Osprey', tagline: 'Heavy groceries, long distance.', color: '#ff9f5a', price: 2600, speedKmh: 78, rangeKm: 52, payloadKg: 8, windSens: 0.55, chargeFull: 8, maxPacks: 3, solarMount: 'optional' },
  { id: 'condor', name: 'Condor', tagline: 'Cargo hauler. Shrugs off wind.', color: '#ff6b9d', price: 6000, speedKmh: 95, rangeKm: 80, payloadKg: 15, windSens: 0.45, chargeFull: 13, maxPacks: 4, solarMount: 'builtin' },
  { id: 'atlas', name: 'Atlas', tagline: 'The flagship. Fast, huge, steady.', color: '#c792ea', price: 13000, speedKmh: 110, rangeKm: 120, payloadKg: 25, windSens: 0.35, chargeFull: 20, maxPacks: 4, solarMount: 'builtin' },
]);

// windDeg: direction the wind blows TOWARD (0 = east, 90 = south).
// easyDrone: the drone the order board is guaranteed to have a doable first order for.
// tripRangeM: allowed length of the pickup -> drop leg.
// water: lake areas as [x, y, width, height] fractions of the map. A drone
//   that touches down on water sinks (counts as a crash).
// rush: rush hour - on-time deliveries pay much more, late ones pay less.
export const LEVELS = Object.freeze([
  {
    id: 1, easyDrone: 'sparrow', name: 'First Flight', district: 'Nakasero', tutorial: true,
    size: [2600, 1800], seed: 101, goal: 1,
    windKmh: 0, windDeg: 0, gustKmh: 0, weather: 'clear', night: false,
    buildingCount: 10, heightRange: [6, 12], placeCount: 4, noFly: 0,
    orderCount: 3, maxWeight: 1, fragileChance: 0, tripRangeM: [500, 1200],
    layout: { depot: [350, 900], places: [['Nakasero Market', 1000, 650], ['Kololo Hill', 1700, 1000], ['Garden City', 900, 1350], ['Makerere Gate', 1900, 450]] },
    news: [
      { icon: '🚁', title: 'Welcome, pilot', body: 'Kampala roads are jammed. Your drone skips the traffic. A short guide will teach you the controls.' },
    ],
  },
  {
    id: 2, easyDrone: 'sparrow', name: 'Kololo Breeze', district: 'Kololo', tutorial: false,
    size: [3200, 2200], seed: 202, goal: 3,
    windKmh: 9, windDeg: 20, gustKmh: 0, weather: 'clear', night: false,
    buildingCount: 16, heightRange: [8, 20], placeCount: 6, noFly: 0,
    orderCount: 3, maxWeight: 2, fragileChance: 0, tripRangeM: [500, 1400],
    news: [
      { icon: '🌬️', title: 'Wind', body: 'Wind pushes your drone sideways and slows you when it blows against you. The wind arrow at the top shows where it blows. Wind is stronger the higher you fly.' },
    ],
  },
  {
    id: 3, easyDrone: 'sparrow', name: 'Wandegeya Towers', district: 'Wandegeya', tutorial: false,
    size: [3600, 2600], seed: 303, goal: 3,
    windKmh: 8, windDeg: 200, gustKmh: 0, weather: 'clear', night: false,
    buildingCount: 40, heightRange: [15, 45], placeCount: 8, noFly: 0,
    orderCount: 4, maxWeight: 4, fragileChance: 0, tripRangeM: [600, 1800],
    news: [
      { icon: '🏢', title: 'Tall buildings', body: 'Buildings turn red when they are taller than you. Fly above them or you will crash. Climb to travel, then come down only at the pad.' },
    ],
  },
  {
    id: 4, easyDrone: 'sparrow', name: 'Ntinda Fragile', district: 'Ntinda', tutorial: false,
    size: [4000, 2800], seed: 404, goal: 3,
    windKmh: 10, windDeg: 120, gustKmh: 0, weather: 'clear', night: false,
    buildingCount: 30, heightRange: [10, 30], placeCount: 9, noFly: 0,
    orderCount: 4, maxWeight: 6, fragileChance: 0.7, tripRangeM: [700, 2200],
    news: [
      { icon: '🥚', title: 'Fragile parcels', body: 'Phones, laptops and vaccines break if dropped from high. Fragile orders pay 25% more, but you must drop below 1.5 m instead of 3 m.' },
    ],
  },
  {
    id: 5, easyDrone: 'kite', name: 'Kawempe Gusts', district: 'Kawempe', tutorial: false,
    size: [4600, 3200], seed: 505, goal: 3,
    windKmh: 14, windDeg: 300, gustKmh: 8, weather: 'clear', night: false,
    buildingCount: 30, heightRange: [10, 35], placeCount: 9, noFly: 0,
    orderCount: 5, maxWeight: 8, fragileChance: 0.4, tripRangeM: [800, 2800],
    news: [
      { icon: '💨', title: 'Gusts', body: 'The wind now rises and falls in sudden gusts. Keep correcting your direction, and keep extra battery for the fight.' },
    ],
  },
  {
    id: 6, easyDrone: 'falcon', name: 'Night Run', district: 'Kisenyi', tutorial: false,
    size: [5200, 3600], seed: 606, goal: 3,
    windKmh: 12, windDeg: 45, gustKmh: 6, weather: 'clear', night: true,
    buildingCount: 36, heightRange: [10, 40], placeCount: 10, noFly: 2,
    orderCount: 5, maxWeight: 12, fragileChance: 0.4, tripRangeM: [900, 3500],
    news: [
      { icon: '🌙', title: 'Night flying', body: 'You only see around your drone. Follow the arrow around it - it always points to your next target.' },
      { icon: '🚫', title: 'No-fly zones', body: 'Red circles are restricted airspace (airport, army, hospital helipad). Flying through one cuts 25% off your reward. Go around.' },
    ],
  },
  {
    id: 7, easyDrone: 'falcon', name: 'Rain Season', district: 'Makindye', tutorial: false,
    size: [6000, 4000], seed: 707, goal: 3,
    windKmh: 16, windDeg: 160, gustKmh: 8, weather: 'rain', night: false,
    buildingCount: 40, heightRange: [10, 40], placeCount: 10, noFly: 1,
    orderCount: 6, maxWeight: 16, fragileChance: 0.4, tripRangeM: [1000, 4500],
    news: [
      { icon: '🌧️', title: 'Heavy rain', body: 'Rain cuts your top speed by about 12% and drains the battery about 20% faster. Plan trips with a bigger battery reserve.' },
    ],
  },
  {
    id: 8, easyDrone: 'osprey', name: 'Entebbe Express', district: 'Entebbe', tutorial: false,
    size: [8000, 5200], seed: 808, goal: 3,
    windKmh: 24, windDeg: 190, gustKmh: 10, weather: 'storm', night: true,
    buildingCount: 44, heightRange: [10, 45], placeCount: 12, noFly: 3,
    orderCount: 6, maxWeight: 22, fragileChance: 0.5, tripRangeM: [1200, 7000],
    news: [
      { icon: '⛈️', title: 'Storm run', body: 'Night, storm, strong wind, long distance and no-fly zones - all at once. Only a big drone with a full battery should try this.' },
    ],
  },
  {
    id: 9, easyDrone: 'falcon', name: 'Ggaba Shore', district: 'Ggaba', tutorial: false,
    size: [6000, 4000], seed: 909, goal: 3,
    windKmh: 14, windDeg: 250, gustKmh: 6, weather: 'clear', night: false,
    buildingCount: 30, heightRange: [8, 30], placeCount: 10, noFly: 0,
    orderCount: 5, maxWeight: 10, fragileChance: 0.4, tripRangeM: [1200, 4500],
    water: [[0.38, 0, 0.22, 0.72], [0.72, 0.74, 0.28, 0.26]],
    news: [
      { icon: '🌊', title: 'Lake Victoria', body: 'Blue areas are water. Crossing the bay is the short way, but if your battery dies over water the drone sinks - a crash, not a tow. Keep a reserve, or fly around the shore.' },
    ],
  },
  {
    id: 10, easyDrone: 'falcon', name: 'Rush Hour', district: 'Kampala CBD', tutorial: false,
    size: [5000, 3400], seed: 1010, goal: 4,
    windKmh: 10, windDeg: 80, gustKmh: 6, weather: 'clear', night: false,
    buildingCount: 60, heightRange: [20, 55], placeCount: 12, noFly: 1,
    orderCount: 6, maxWeight: 12, fragileChance: 0.3, tripRangeM: [800, 3000], rush: true,
    news: [
      { icon: '⏱️', title: 'Rush hour', body: 'Everyone is waiting. On-time deliveries pay +50%, late ones lose 30%. Towers reach 55 m, so fly high and fast.' },
    ],
  },
  {
    id: 11, easyDrone: 'osprey', name: 'Mukono Medical Run', district: 'Mukono', tutorial: false,
    size: [9000, 5600], seed: 1111, goal: 3,
    windKmh: 18, windDeg: 20, gustKmh: 8, weather: 'rain', night: false,
    buildingCount: 40, heightRange: [10, 35], placeCount: 12, noFly: 2,
    orderCount: 6, maxWeight: 16, fragileChance: 0.7, tripRangeM: [2000, 8000],
    news: [
      { icon: '🏥', title: 'Long haul', body: 'Clinics far out of town need vaccines and medicine. Routes are long and rainy: extra battery packs (Hangar) and a solar panel make the difference here.' },
    ],
  },
  {
    id: 12, easyDrone: 'condor', name: 'Ssese Crossing', district: 'Ssese Islands', tutorial: false,
    size: [10000, 6400], seed: 1212, goal: 3,
    windKmh: 26, windDeg: 170, gustKmh: 12, weather: 'storm', night: true,
    buildingCount: 36, heightRange: [8, 30], placeCount: 12, noFly: 2,
    orderCount: 6, maxWeight: 24, fragileChance: 0.5, tripRangeM: [2500, 9000],
    water: [[0.28, 0, 0.18, 0.78], [0.6, 0.22, 0.18, 0.78]],
    news: [
      { icon: '🏝️', title: 'The final crossing', body: 'Storm, night, strong wind and two stretches of open water. Nothing here forgives a bad battery plan. Earn three stars here and you are a legend.' },
    ],
  },
]);

export const PLACE_NAMES = Object.freeze([
  'Nakasero Market', 'Kololo Hill', 'Garden City', 'Makerere Gate', 'Wandegeya Stage', 'Ntinda Shops',
  'Bugolobi Flats', 'Kabalagala Hub', 'Mulago Clinic', 'Kisenyi Yard', 'Namirembe Hill', 'Rubaga Road',
  'Kamwokya Corner', 'Kansanga Plaza', 'Munyonyo Pier', 'Najjera Estate', 'Kyambogo Gate', 'Naguru Court',
  'Luzira Depot', 'Bweyogerere Mill', 'Kajjansi Farm', 'Lubowa Villas', 'Namugongo Shrine', 'Banda Campus',
]);
