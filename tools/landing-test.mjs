// Headless landing check: a stabilised approach to Kestrel Field, a flare and a braked roll-out.
import { Aircraft } from '../game/src/flight-model.js';
import { heightAt, normalAt } from '../game/src/terrain.js';
import { runwayAt, airfieldAt, airfieldById } from '../game/src/places.js';
import { Colliders } from '../game/src/colliders.js';
import * as THREE from '../game/vendor/three.module.min.js';
import { STEP } from '../game/src/config.js';

const world = { heightAt, normalAt, runwayAt, airfieldAt, colliders: new Colliders(), wind: new THREE.Vector3() };
const field = airfieldById('kestrel');
const plane = new Aircraft();
const threshold = field.z + field.length / 2; // south end, landing north
plane.reset({ x: 0, y: field.elevation + 1.35 + 60, z: threshold + 1000, heading: 0, speed: 36, flaps: 2, throttle: 0.3, fuel: 0.5 }, world);
const events = [];
let next = 0;
for (let t = 0; t < 120 && !plane.crashed; t += STEP) {
  const dist = plane.position.z - (threshold - 150);
  const wantAlt = field.elevation + Math.max(0, dist) * Math.tan(3 * Math.PI / 180);
  const agl = plane.agl;
  let pitchDeg = -1 + (wantAlt - (plane.position.y - 1.35)) * 0.15;
  let throttle = 0.32 + (32 - plane.airspeed) * 0.08;
  if (agl < 6) { pitchDeg = 4; throttle = 0; }
  const controls = {
    pitch: Math.max(-1, Math.min(1, (pitchDeg / 57.3 - plane.pitch) * 4 - plane.rates.x * 0.5)),
    roll: Math.max(-1, Math.min(1, -plane.bank * 3)), yaw: 0,
    throttle: Math.max(0, Math.min(1, throttle)), flaps: 2, brakes: plane.onGround,
  };
  if (plane.onGround) { controls.pitch = 0; controls.throttle = 0; }
  plane.step(STEP, controls, world);
  for (const e of plane.events) events.push({ t: plane.time.toFixed(1), ...e });
  plane.events.length = 0;
  if (t >= next) { next += 3; console.log(`t=${plane.time.toFixed(1)} z=${plane.position.z.toFixed(0)} spd=${(plane.airspeed*1.944).toFixed(0)}kt agl=${plane.agl.toFixed(1)} vs=${plane.verticalSpeed.toFixed(2)} pitch=${(plane.pitch*57.3).toFixed(1)} thr=${plane.throttle.toFixed(2)} gnd=${plane.onGround} gs=${plane.groundSpeed.toFixed(1)}`); }
  if (plane.onGround && plane.groundSpeed < 0.05) { console.log('stopped at z', plane.position.z.toFixed(0), 'runway', runwayAt(plane.position.x, plane.position.z)?.id); break; }
}
console.log(events, plane.crashReason, 'damage', plane.damage.toFixed(3));
