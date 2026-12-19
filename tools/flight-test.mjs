// Headless checks of the flight model and terrain: takeoff, cruise, stall, landing.
// Run: node tools/flight-test.mjs
import { Aircraft } from '../game/src/flight-model.js';
import { heightAt, normalAt } from '../game/src/terrain.js';
import { runwayAt, airfieldAt, airfieldById } from '../game/src/places.js';
import { Colliders } from '../game/src/colliders.js';
import * as THREE from '../game/vendor/three.module.min.js';
import { STEP } from '../game/src/config.js';

const world = { heightAt, normalAt, runwayAt, airfieldAt, colliders: new Colliders(), wind: new THREE.Vector3() };
const field = airfieldById('kestrel');
const plane = new Aircraft();
const log = [];
const run = (seconds, controls, every = 2) => {
  let next = 0;
  for (let t = 0; t < seconds; t += STEP) {
    plane.step(STEP, controls, world);
    for (const e of plane.events) log.push({ t: plane.time.toFixed(1), ...e });
    plane.events.length = 0;
    if (plane.crashed) break;
    if (t >= next) {
      next += every;
      console.log(`t=${plane.time.toFixed(1)} spd=${(plane.airspeed*1.944).toFixed(0)}kt alt=${plane.altitude.toFixed(0)} agl=${plane.agl.toFixed(1)} vs=${plane.verticalSpeed.toFixed(1)} pitch=${(plane.pitch*57.3).toFixed(1)} bank=${(plane.bank*57.3).toFixed(1)} hdg=${plane.heading.toFixed(0)} aoa=${(plane.alpha*57.3).toFixed(1)} g=${plane.gLoad.toFixed(2)} fuel=${plane.fuel.toFixed(3)} gnd=${plane.onGround}`);
    }
  }
};
const c = (o) => ({ pitch: 0, roll: 0, yaw: 0, throttle: 1, flaps: 0, brakes: false, ...o });
/** A simple pilot: holds a pitch (deg) and bank (deg) with proportional stick. */
const hold = (pitchDeg, bankDeg, extra) => () => c({
  pitch: Math.max(-1, Math.min(1, (pitchDeg / 57.3 - plane.pitch) * 4 - plane.rates.x * 0.5)),
  roll: Math.max(-1, Math.min(1, (bankDeg / 57.3 - plane.bank) * 3)),
  ...extra,
});
const fly = (seconds, pilot, every = 2) => {
  let next = 0;
  for (let t = 0; t < seconds; t += STEP) {
    plane.step(STEP, pilot(), world);
    for (const e of plane.events) log.push({ t: plane.time.toFixed(1), ...e });
    plane.events.length = 0;
    if (plane.crashed) break;
    if (t >= next) {
      next += every;
      console.log(`t=${plane.time.toFixed(1)} spd=${(plane.airspeed*1.944).toFixed(0)}kt alt=${plane.altitude.toFixed(0)} agl=${plane.agl.toFixed(1)} vs=${plane.verticalSpeed.toFixed(1)} pitch=${(plane.pitch*57.3).toFixed(1)} bank=${(plane.bank*57.3).toFixed(1)} hdg=${plane.heading.toFixed(0)} aoa=${(plane.alpha*57.3).toFixed(1)} g=${plane.gLoad.toFixed(2)} fuel=${plane.fuel.toFixed(3)} gnd=${plane.onGround} stall=${plane.stallWarning}`);
    }
  }
};
console.log('--- takeoff roll');
plane.reset({ x: field.x, z: field.z + 450, heading: 0, speed: 0, onGround: true, throttle: 0, fuel: 1 }, world);
fly(10, () => c({ throttle: 1, flaps: 1 }));
console.log('--- rotate to 10deg and climb');
fly(25, hold(10, 0, { throttle: 1, flaps: 1 }), 3);
console.log('--- flaps up, climb 6deg');
fly(30, hold(6, 0, { throttle: 1 }), 5);
console.log('--- hands off cruise 70%');
fly(40, () => c({ throttle: 0.7 }), 5);
console.log('--- 30deg bank turn hold pitch 3');
fly(30, hold(3, 30, { throttle: 0.7 }), 5);
console.log('--- hands off from bank');
fly(15, () => c({ throttle: 0.7 }), 3);
console.log('--- power idle, hold nose 12deg up: stall');
fly(25, hold(12, 0, { throttle: 0 }), 2);
console.log('--- recover: release, full power');
fly(15, () => c({ throttle: 1 }), 2);
console.log(log);
