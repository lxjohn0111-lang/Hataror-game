# Checkpoint Zolvania

A cozy, funny first-person border-inspector game for the browser, built for CrazyGames. Plays on desktop (keyboard and mouse) and on phones and tablets (touch).

You are a cadet at Border Post 7 on the misty pine-forest pass into the fictional country of **Zolvania**, in 1987. Check papers, search vehicles for "contraband" (smuggled caviar, bootleg cassettes, a very loud parrot), approve, deny or arrest, and chase the runaways. Every Zolt (Ƶ) you earn goes towards your dream: restoring the legendary **Golden Comet** convertible in your carport.

The setting, characters, documents, vehicles and art are all original. The vehicles and the cast of characters are sculpted models in `public/models`, generated with Tripo and prepared offline by `tools/process-models.mjs`: `node tools/process-models.mjs cars` splits each car into body, wheels, steering wheel and lid and gives it a paint mask; `node tools/process-models.mjs chars` skins each character to the game's 18-bone skeleton (joint guesses and placements live in `tools/models.config.mjs`). Everything else is procedural: sculpted from signed-distance shapes at load time. If a model fails to load, the game falls back to the SDF body.

## Play loop

- **Shift (≈8 min):** the shift opens with cars already waiting in line. Press the red CALL button once; from then on each next car pulls up by itself when the last one leaves. Talk to the driver at the window, then inspect the documents in the folder (**F**). To compare two things, click a field and then its matching field, for example: photo ↔ driver, expiry ↔ today, plate ↔ vehicle.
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
  - tools and upgrades from the shop stall beside the lane, marked by a lit sign and a floating pin, or from anywhere with **B** / the SHOP button (UV lamp, crowbar, knife, power screwdriver, Paprika the sniffer dog, spike strip, van turbo, weight scanner…). Picking a tool you don't own yet opens the shop right at it: one click buys it and puts it in your hand.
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
| B | shop |
| Esc | pause / settings |
| In vehicles | W/S drive, A/D steer, Space handbrake, E to park |

On touch screens: a floating stick on the left half moves you (push it all the way to run, or to drive), dragging on the right half looks around, **E** interacts (hold it to use a tool or shine the UV lamp), **F** opens the documents, tap a tool in the hotbar to switch (a locked one opens the shop), **SHOP** under the clock opens the shop, and **II** pauses. Documents are dragged and compared by tapping. The game asks to be played in landscape.

## Development

```bash
npm install
npm run dev       # http://localhost:5173
npm run build     # outputs dist/ (≈1 MB, relative paths)
npm run preview   # serve the build
```

Debug views: `?test=chars` shows the cast (`&state=walk|sit|cuffed`, `&hand=1` reaching out, `&portraits=passport`, `&wdbg=1` skin weights). `?test=cars` shows every vehicle model (`&drivers=1` seats a driver in each). `?touch=1` forces the touch layout on a desktop browser (`?touch=0` turns it off), and `?prof` logs boot timings.

### Loading

Everything is generated at load time, so loading is mostly CPU work. To keep it short:

- SDF meshes and the procedural textures are built in a small pool of module workers (`src/worker.js`, `src/workers.js`) with a priority queue. Boot only waits for what the first frame needs: the patrol van, the Golden Comet, one car type, the first-person hands and the textures. The other vehicle types finish in the background, and traffic only spawns types that are ready.
- Character bodies are meshed in the workers too, so a car arriving never stalls the frame.
- Shaders compile asynchronously where the browser supports it.
- On phones, vehicle meshes are built about 30% coarser and textures at half size; faces and hands always stay at full detail.

## CrazyGames

- `index.html` loads the SDK v3 script. `src/sdk.js` wraps the SDK and covers:
  - `init`, `loadingStart/Stop`, `gameplayStart/Stop` and `happytime`
  - mute settings
  - midgame ads between days, with a 3-minute cooldown
  - optional rewarded ads: double the seizure bonus, or a garage sponsorship
  - cloud saves via `data`, with a localStorage fallback
- The game runs normally when the SDK or ads are blocked.
- To upload, zip the **contents** of `dist/` (with `index.html` at the root of the zip).
- Desktop and mobile. On phones the game renders at a lower pixel ratio, without MSAA or bloom by default (the pause menu's quality setting can raise it), and the HUD and folder scale to the screen.

## Code map

| File | What it does |
| --- | --- |
| `src/main.js` | boot, loop |
| `src/game.js` | shift flow, search, decisions, scoring, saves |
| `src/events.js` | random events, dog, chase, joyride |
| `src/menus.js` | shop, Comet garage, report, pause |
| `src/docs.js` | case and document generation, forgery rules |
| `src/folder.js` | the documents UI |
| `src/vehicles.js` | vehicles: sculpted models with paint, lamps, plates, lids and search spots |
| `src/models.js` | loads the GLB car and character models (meshopt-compressed) |
| `src/character.js` | characters |
| `src/creatures.js` | animals |
| `src/sdfcore.js` | the SDF mesher (pure, runs in workers) |
| `src/sdf.js` | three.js geometry from mesher output, `meshAsync` |
| `src/texgen.js` | procedural texture pixels (pure, runs in workers) |
| `src/textures.js` | textures for materials |
| `src/workers.js`, `src/worker.js` | worker pool and worker entry |
| `src/touch.js` | touch controls and small-screen UI scaling |
| `src/environment.js` | the border post and forest |
| `src/engine.js` | renderer, post-processing, sky |
| `src/audio.js` | fully procedural WebAudio |
