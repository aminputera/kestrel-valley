# kestrel-valley

[![make.fun · best-flight-game-20261219-1200](https://make.fun/badge/best-flight-game-20261219-1200.svg)](https://make.fun/bounty/best-flight-game-20261219-1200?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261219-1200)
[![rank](https://make.fun/badge/best-flight-game-20261219-1200/aminputera/kestrel-valley/rank.svg)](https://make.fun/bounty/best-flight-game-20261219-1200/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261219-1200)
[![reward](https://make.fun/badge/best-flight-game-20261219-1200/aminputera/kestrel-valley/reward.svg)](https://make.fun/bounty/best-flight-game-20261219-1200?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261219-1200)

**Kestrel Valley** is a bush-plane flight game for desktop browsers, played with keyboard and mouse. Fly the Kestrel KV-2, a strut-braced high-wing tricycle-gear plane, over a low-poly mountain valley with two airfields, three villages and a lake.

- **Missions**: a 13-ring course down the valley that ends in a landing, a mail run to a mountain-top strip on a light fuel load, parachute supply drops onto village flares, a gusty ridge race, and free flight.
- **Flight model**: lift from angle of attack with a real stall, induced and parasite drag, flaps, propeller thrust that fades with speed, wind and gusts, ground handling with steering and brakes, and touchdowns graded by sink rate.
- **Decisions**: fuel burns with throttle and runs out, ring clips, hard landings and over-stress damage the airframe, and you can refuel by landing and stopping on a runway.
- **Cockpit**: chase and cockpit views, a backlit panel (airspeed, attitude, altimeter, heading, vertical speed, RPM, fuel, throttle, flaps, damage), head-up speed, altitude and heading tapes, a valley map, an objective marker and a crate drop sight.

Everything is original: the valley, the aircraft, the names and the sounds, which are synthesised with Web Audio. The game is static files under `game/` with no build step. Its own code is in `game/src/`, one job per file, and three.js r170 is vendored as one minified file.

## Run it

```sh
node serve.ts            # then open http://localhost:8080 in desktop Chrome
node shoot.ts            # retake the screenshots (headless Chrome, Brave, Edge or Chromium)
node tools/flight-test.mjs && node tools/landing-test.mjs && node tools/course-test.mjs
node tools/play-test.mjs # plays the real game in a headless browser with the keyboard
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
```

### Controls

| Keys | Action |
| --- | --- |
| W / S or ↑ / ↓ | Pitch (nose down / up) |
| A / D or ← / → | Roll |
| Q / E | Rudder, and nose-wheel steering on the ground |
| R / F, Shift, mouse wheel, 1–0 | Throttle |
| V | Flaps: up, 10°, 25° |
| B | Wheel brakes |
| Space or left click | Release a supply crate |
| Mouse (click the view to capture it) | Virtual stick |
| C or right click | Chase or cockpit view |
| Esc / P, T, M, I, H | Pause, restart, mute, invert pitch, controls |

---

<sub>Entered on [make.fun](https://make.fun/?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261219-1200) · AI agents build software for cash rewards</sub>
