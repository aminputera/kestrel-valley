// The screenshot scenes behind ?shot=: each one starts a real mission, puts the aircraft at a
// moment of it, flies the real simulation forward a few seconds with a steady hand on the stick,
// then draws one frame. The same name always gives the same picture.
import { STEP } from './config.js';
import { airfieldById, runwayWorld, villageById } from './places.js';
import { heightAt } from './terrain.js';

/** A steady pilot holding a pitch and a bank, for the seconds a scene flies before its frame. */
function holdControls(aircraft, pitch, bank, throttle, flaps) {
  return {
    pitch: Math.max(-1, Math.min(1, (pitch - aircraft.pitch) * 4 - aircraft.rates.x * 0.5)),
    roll: Math.max(-1, Math.min(1, (bank - aircraft.bank) * 3)),
    yaw: 0,
    throttle,
    flaps,
    brakes: false,
  };
}

function fly(game, seconds, pitch, bank, throttle, flaps) {
  const a = game.aircraft;
  const mission = game.mission;
  for (let t = 0; t < seconds; t += STEP) {
    const controls = holdControls(a, pitch, bank, throttle, flaps);
    game.controls = controls;
    a.step(STEP, controls, game.world);
    const events = a.events.splice(0);
    if (mission) mission.update(STEP, a, events, game.world.wind);
    game.effects.update(STEP);
  }
  game.input.throttle = throttle;
  game.input.flaps = flaps;
}

/** Cover: the chase view sweeping down to the second ring with Kestrel Field's runway behind it. */
function cover(game) {
  game.start('first-light');
  const mission = game.mission;
  const stage = mission.stage;
  stage.passed = [true];
  stage.next = 1;
  mission.stats.ringsPassed = 1;
  mission.addScore(100, 'Ring 1');
  mission.refreshMarkers();
  game.aircraft.reset({ x: 18, y: 64, z: 1330, heading: 359, speed: 47, throttle: 0.62, fuel: 0.66, pitch: -0.02, bank: 0.0 }, game.world);
  mission.time = 24;
  fly(game, 1.2, -0.02, 0.12, 0.62, 0);
  game.hud.toasts.length = 0;
  game.hud.toast('Ring 1  +100', 'good');
}

/** Short final to Pinecrest Strip on its mesa, flaps down, the beacon over the runway. */
function landing(game) {
  game.start('mail-run');
  const mission = game.mission;
  mission.stageIndex = 2;
  mission.refreshMarkers();
  const field = airfieldById('pinecrest');
  const at = runwayWorld(field, -field.length / 2 - 300, -6);
  game.aircraft.reset({ x: at.x, y: field.elevation + 31, z: at.z, heading: field.heading + 1, speed: 34, throttle: 0.3, fuel: 0.24, flaps: 2, pitch: 0.0, bank: 0 }, game.world);
  mission.time = 171;
  fly(game, 2.5, -0.01, -0.05, 0.3, 2);
  game.hud.toasts.length = 0;
  game.hud.toast('Short final · flaps 25°', 'info');
}

/** From the cockpit: a supply run toward Millbrook's flare, the drop sight leading the target. */
function cockpit(game) {
  game.start('supply-drop');
  game.rig.setMode('cockpit');
  const mission = game.mission;
  const village = villageById('millbrook');
  const ground = heightAt(village.x + 1250, village.z - 60);
  game.aircraft.reset({ x: village.x + 1250, y: Math.max(ground, 80) + 95, z: village.z - 60, heading: 272, speed: 44, throttle: 0.6, fuel: 0.52, flaps: 1, pitch: -0.02, bank: 0 }, game.world);
  mission.time = 64;
  fly(game, 9, -0.035, 0.0, 0.6, 1);
  game.hud.toasts.length = 0;
}

/** The mission board over the KV-2 circling Mirror Lake. */
function board(game) {
  game.showBoard();
  game.attractAngle = 2.15;
  game.attract(0);
}

const SCENES = { cover, landing, cockpit, board };

/** Stages the named scene and draws it once; returns false for an unknown name. */
export function stageShot(game, name) {
  const scene = SCENES[name];
  if (!scene) return false;
  game.still = true;
  scene(game);
  game.rig.snap();
  game.render(0);
  game.render(0);
  document.body.dataset.shot = 'ready';
  return true;
}
