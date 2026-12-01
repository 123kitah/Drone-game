# Exam notes (Section B helper)

Learn this file. Answer in your own words, and only about things you really understand.

## Architecture (Q4a)
- **Scenes** = screens: Title, Levels, Depot (order board), Hangar (shop), Flight (canvas + HUD), Result.
- **Scripts**: `main.js` (controller), `progress.js` (rank, stars, daily missions), `flight.js` (simulation), `physics.js`, `economy.js`, `orders.js`, `world.js`, `render.js`, `ui.js`, `input.js`, `audio.js`, `tutorial.js`, `store.js`.
- **UI flow**: Title -> Levels -> (Intro card) -> Depot -> Flight -> Result -> Depot. Hangar is reachable from Levels and Depot.
- Game logic is separate from drawing, so it can be unit tested.

## State diagram (Q4c)
```mermaid
stateDiagram-v2
  [*] --> OnGround
  OnGround --> ToPickup: take off
  ToPickup --> ToDrop: pick up (in ring, low, slow)
  ToDrop --> Returning: drop (in ring, below safe height)
  Returning --> Complete: land inside depot
  ToPickup --> Crashed: hit building
  ToDrop --> Crashed: hit building
  Returning --> Crashed: hit building
  ToPickup --> Emergency: battery 0
  ToDrop --> Emergency: battery 0
  Returning --> Emergency: battery 0
  Emergency --> ToPickup: battery swap arrives (resumes the phase you were in)
  Emergency --> Complete: lands in depot (after delivery)
  Emergency --> ToPickup: solar recharges a landed drone to 10% (daylight only)
  Emergency --> Towed: lands elsewhere with no swap coming and no sun
```

## Progression (Q2d / Q3b / Q3d)
- 12 districts unlock one by one (goal deliveries). Stars (1-3) reward replaying a district.
- XP -> pilot rank -> +3% pay per rank. Three daily missions per day, generated from the date (same
  missions for the whole day, new at midnight).
- Rush hour pays +50% on time and -30% late. Lakes: touching down on water sinks the drone.

## Collision detection and game logic (Q6b)
- Buildings: a 2D box test on x/y (drone radius added) PLUS a height test: crash only if altitude < roof height + 2 m. See `checkCollisions` in `flight.js`.
- Pads and no-fly zones: circle test, distance from centre < radius.
- Lakes: point-in-rectangle test when the drone touches down; buildings and pads are placed with a circle-vs-rectangle test so none stand in water.
- Pickup/drop: three conditions together - inside ring, low enough, slow enough (`checkAction`).

## Maths / physics (Q6a)
- Ground velocity = air velocity + wind (vector addition). Wind grows with altitude, shrinks for heavy drones.
- Battery drain per second ~ speed^2 (plus hover, payload, climb, weather). Slowing down saves battery per km.
- Time compression: 1 real second = 15 simulated seconds, so Kampala-sized distances are playable.
- Battery packs: extra packs add energy but also mass, so range = packs x (1 - 0.12 x (packs - 1)). Diminishing returns.
- Solar: drain x (1 - 0.12 x sunlight); sunlight = 1 clear, 0.35 rain, 0 storm/night.
- Why no wind turbine on the drone: conservation of energy. The air flowing past a moving drone is
  moved by the drone's own motors, so harvesting it adds drag that costs more than it returns. Only a
  descent gives "free" energy (gravity), so descending drains 30% less than hovering.

## Real problems met while building (Q4b / Q6c)
1. **Unwinnable levels**: a test showed level 5's first order was impossible for the starter drone in strong wind. Fix: each level has a recommended drone and the order board always includes one order that drone can do.
2. **Controls off screen on phones**: the touch controls were positioned inside a zero-height container, so they were drawn below the screen. Fix: make the container fill the screen.
3. **Stuck player**: no coins + empty battery = no way to continue. Fix: one free emergency charge.
5. **Battery swap arrived but the drone was still towed** (good answer for Q6c): the landing check used a
   `forced` flag saved at the START of the frame. If the swap arrived in the same frame, the flag was
   stale and the drone was towed anyway. A unit test caught it. Fix: check the drone's CURRENT status
   (`f.status === 'emergency'`) at the moment of landing.
6. **A drone with no room for solar was treated as having a panel**: the word `solar` meant "can take
   a panel" on the model ('none' is a non-empty, so truthy, string) and "panel fitted" on the owned
   drone. A physics test caught it. Fix: two names, `solarMount` (model) and `solar` (fitted, true/false).
7. **Installed app would not open, but the link worked** (deployment bug): Cloudflare redirects
   `/index.html` to `/`. The service worker had saved that redirect and served it when the app
   launched at `index.html`; browsers refuse a saved redirect when opening a page. Fix: the app
   starts at `./`, the page is cached as `./`, redirected answers are never cached, pages are
   loaded network-first, and every deploy gets a new cache name so the broken cache is deleted.
   A browser test replays the whole case: old version installed -> fix deployed -> app opens
   online and offline.
4. **Selling the only drone**: would leave the player with nothing. Fix: sell/trade-in rules in `economy.js`, with tests.

## Tools (Q5a)
HTML5 Canvas + JavaScript (no engine): runs in any browser, tiny download, works offline as a PWA, installs on iPhone without Xcode. Web Audio for sound with no files. Node's built-in test runner for logic tests. Cloudflare Pages + GitHub Actions for deployment.

## Limitation and improvement (Q5c)
Battery swap, repair and retry were added after playtesting showed a dead battery or a crash ended the fun.

Everything is saved on the player's device, so coins can be edited. Improvement: a server (Supabase) holding coins and purchases.
