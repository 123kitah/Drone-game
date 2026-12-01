# DroneDash Kampala

A drone delivery game. Pick up a parcel, fly it over the Kampala traffic, drop it
from a safe height, earn coins, buy a faster drone. Works on laptop and phone,
installs as a PWA (no Xcode needed on iPhone).

## Run it

```bash
npm start          # serves ./public on http://localhost:8080
npm run build      # makes dist/, the folder to deploy
# or: python3 -m http.server 8080 -d public
npm test           # 77 unit tests (physics, money rules, orders, flight, save, PWA)
```

It uses ES modules, so open it through a server (above), not by double-clicking the file.

## What keeps you playing

- 12 districts, each adding something new: wind, towers, fragile parcels, gusts, night, rain, storm,
  lakes (a dead battery over water sinks the drone), rush hour (late = -30%), long medical runs.
- Orders never run out. Every delivery earns coins, XP, district stars and mission progress.
- Stars per district: 1 at the goal, 2 at 2x the goal, 3 at 4x the goal (36 stars in total).
- Pilot rank (Trainee -> Legend): XP from every delivery; each rank adds +3% pay.
- 3 daily missions, new every midnight (player's time), paying coins.
- No energy timers, loot boxes or paid currency on purpose: the game should be fun, not compulsive.

## Controls

| Action | Keyboard | Touch |
|---|---|---|
| Fly | W A S D / arrows | left stick |
| Climb / descend | E / Q | ▲ / ▼ buttons |
| Speed 25/50/75/100% | 1 2 3 4 | speed bar |
| Pick up / drop | Space | big button |
| Battery swap | R | 🔋 button next to the battery |
| Pause | Esc | ⏸ |

## The rules

- Pick up only when inside the ring, below 3.5 m and slow. Drop below 3 m (fragile: 1.5 m).
- Land at the depot to finish the trip. Battery 0 = forced landing; away from depot = tow fee.
- Wind adds to your speed and is stronger higher up. Heavy drones resist it better.
- Battery use grows with speed squared, payload, climbing and rain.
- Buy / trade-in: trade-in pays 55% of the price. A trade-in is refused unless coins + trade-in value
  cover the price, so you can never end up with no drone. Selling is blocked if it is your last drone.
- Zero coins and almost empty battery? One free emergency charge (to 30%) so you are never stuck.
- Battery swap (R): a support drone brings a fresh battery while you fly. Costs a 10-coin call-out plus
  3x the depot price, arrives after 4 seconds. If the battery dies before it arrives, the drone lands and
  waits instead of being towed. Orders too long for your drone are still locked, so bigger drones matter.
- Battery packs (Hangar): each drone holds 1-4 packs and switches to the next one by itself. Packs are
  heavy: 2 packs give ~1.76x range (not 2x) and -15% payload; charging costs more per pack.
- Solar panel: none on Sparrow/Kite (no room), buyable on Falcon/Osprey, built into Condor/Atlas.
  Cuts power use 12% in clear sun (less in rain, zero at night or in storms) and slowly recharges a
  landed drone, so a dead battery in daylight means waiting, not a tow.
- Descending uses 30% less power than hovering (gravity helps).
- NOT built: wind turbines that charge while flying. The airflow they would use is made by the drone's
  own motors, so a turbine adds drag that costs more battery than it gives back (energy is conserved).
- Crash = -40% condition (no instant fee). Damage makes the drone slower, shorter-range and worth less.
  Below 25% it is grounded until repaired (depot, hangar or result screen). Broke and grounded? One
  free emergency repair to 25%.
- After a trip the result screen offers: Retry (failed trips, same order), Next delivery (best order
  you can fly, charging first if needed), Next district (when you just unlocked it).

## Where things are

```
public/js/config.js    all numbers: drones, levels, prices, tuning
public/js/physics.js   wind, speed, battery            (pure)
public/js/economy.js   buy / sell / trade-in / charge  (pure)
public/js/orders.js    orders, feasibility, rewards    (pure)
public/js/world.js     seeded city generator           (pure)
public/js/flight.js    one trip simulation + collisions (pure)
public/js/progress.js  pilot rank, district stars, daily missions (pure)
public/js/tutorial.js  scripted tutorial + one-time tips
public/js/render.js    canvas drawing only
public/js/ui.js        menu screens only
public/js/main.js      connects everything
tests/                 node --test, no browser needed
```

"Pure" = no DOM, so it is tested without a browser.

## Deploy (Cloudflare)

The site to upload is `dist/`, made by `npm run build`. The build copies `public/` and gives
the service worker a new cache name per commit, so installed copies of the game update.

**Cloudflare connected to the GitHub repo (Workers & Pages > your project > Settings > Build):**

| Setting | Value |
|---|---|
| Build command | `npm run build` |
| Build output directory | `dist` |

(On a Workers project, set the build command as above and point the static assets
directory at `./dist`.)

**Or deploy from GitHub Actions** (`.github/workflows/deploy.yml`): add the repo secrets
`CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`. Until they exist the deploy step is skipped
with a notice (tests still run). Use one of the two ways, not both.

Security headers (strict CSP) come from `public/_headers`.

### Why the app opens at "./" (do not change this)

Cloudflare redirects `/index.html` to `/`. A browser will not open a page from a saved redirect,
so an installed app that starts at `index.html`, or a service worker that caches it, fails to
launch even though the normal link works. The manifest starts at `./`, and the service worker
caches the page as `./` and never stores redirected responses (tests check both).

## Security notes

- Strict CSP: no inline scripts or styles, no third-party requests.
- Screens are built with text nodes only (a test forbids `innerHTML`/`eval`).
- Saves are validated on load, so a corrupted or edited save cannot crash the game.
- Everything is client-side: a player CAN edit their own coins. Fine for a game and an exam.
  If real money (mobile money) is ever added, coins and purchases must move to a server.

## Not done yet

- No human playtest on a real phone / iPhone. Balance (speed, rewards, time compression) is untuned.
- Levels 2-8 load and generate correctly (tested) but only the tutorial was flown end to end.
- No leaderboards, accounts or cloud save. No music; sound effects are synthesised.
- Icons are generated placeholders.
