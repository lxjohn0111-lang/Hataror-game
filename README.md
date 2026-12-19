# HATÁRŐR: Border Guard

A cozy, funny first-person border-inspector game for the browser, built for CrazyGames.

You are a cadet at Border Post 7 on the misty pine-forest pass into the fictional country of **Zolvania**, in 1987. Check papers, search vehicles for "contraband" (smuggled caviar, bootleg cassettes, a very loud parrot), approve, deny or arrest, and chase the runaways. Every Zolt (Ƶ) you earn goes towards your dream: restoring the legendary **Golden Comet** convertible in your carport.

The setting, characters, documents, vehicles and art are all original. Every model is procedural: sculpted from signed-distance shapes at load time. There are no external model files.

## Play loop

- **Shift (≈8 min):** press the red CALL button, talk to the driver at the window, then inspect the documents in the folder (**F**). To compare two things, click a field and then its matching field, for example: photo ↔ driver, expiry ↔ today, plate ↔ vehicle.
- **Search:** open trunks, hatches, tarps and gloveboxes. Unscrew panels, pry crates, cut seats and roof linings, and shine the UV lamp on tampered parts. Seize what you find for cash.
- **Decide:** APPROVE, DENY or ARREST. Correct calls pay out and build a streak. Mistakes cost money.
- **Each day:** new rules, three objectives, a wanted poster, and random events:
  - escaped goats and chickens
  - an undercover HQ inspector
  - bribes
  - fog
  - tourists wanting photos
  - runaway drivers you chase in the patrol van
- **Progress:**
  - ranks from Cadet to General, each with a higher wage
  - tools and upgrades from the supply phone (UV lamp, crowbar, knife, power screwdriver, Paprika the sniffer dog, spike strip, van turbo, weight scanner…)
  - 10 Golden Comet restoration stages, always shown at the top of the HUD
  - a joyride once the Comet is fully restored

## Controls

| Key | Action |
| --- | --- |
| WASD / Shift | walk / run |
| Mouse | look |
| E | interact / talk |
| Hold LMB (or E) | use the current tool |
| 1–5, wheel | switch tool |
| F | documents folder |
| Esc | pause / settings |
| In vehicles | W/S drive, A/D steer, Space handbrake, E to park |

## Development

```bash
npm install
npm run dev       # http://localhost:5173
npm run build     # outputs dist/ (≈1 MB, relative paths)
npm run preview   # serve the build
```

Debug views: `?test=chars` shows a character line-up. `?test=cars` shows every vehicle model.

## CrazyGames

- `index.html` loads the SDK v3 script. `src/sdk.js` wraps the SDK and covers:
  - `init`, `loadingStart/Stop`, `gameplayStart/Stop` and `happytime`
  - mute settings
  - midgame ads between days, with a 3-minute cooldown
  - optional rewarded ads: double the seizure bonus, or a garage sponsorship
  - cloud saves via `data`, with a localStorage fallback
- The game runs normally when the SDK or ads are blocked.
- To upload, zip the **contents** of `dist/` (with `index.html` at the root of the zip).
- Desktop only (keyboard and mouse). There are no touch controls yet.

## Code map

| File | What it does |
| --- | --- |
| `src/main.js` | boot, loop |
| `src/game.js` | shift flow, search, decisions, scoring, saves |
| `src/events.js` | random events, dog, chase, joyride |
| `src/menus.js` | shop, Comet garage, report, pause |
| `src/docs.js` | case and document generation, forgery rules |
| `src/folder.js` | the documents UI |
| `src/vehicles.js` | vehicle models |
| `src/character.js` | characters |
| `src/creatures.js` | animals |
| `src/sdf.js` | the SDF mesher |
| `src/environment.js` | the border post and forest |
| `src/engine.js` | renderer, post-processing, sky |
| `src/audio.js` | fully procedural WebAudio |
