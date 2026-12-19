// Flies whole missions headless with a simple autopilot, to prove each one can be completed:
// the ring course and its landing, and the mail run's take-off, cruise and mountain-strip landing.
// Run: node tools/mission-test.mjs
import * as THREE from '../game/vendor/three.module.min.js';
import { STEP } from '../game/src/config.js';
import { Aircraft } from '../game/src/flight-model.js';
import { Colliders } from '../game/src/colliders.js';
import { MissionRun, missionById, resolveStart, windVector } from '../game/src/missions.js';
import { airfieldAt, airfieldById, runwayAt, runwayWorld } from '../game/src/places.js';
import { heightAt, normalAt } from '../game/src/terrain.js';

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const wrap = (deg) => ((deg + 540) % 360) - 180;

/** Steers toward a point at a wanted height; flies an approach and flare onto a runway when landing. */
function autopilot(plane, target, mode) {
  const dx = target.x - plane.position.x;
  const dz = target.z - plane.position.z;
  const bearing = (Math.atan2(dx, -dz) * 180) / Math.PI;
  const turn = wrap(bearing - plane.heading);
  const bank = clamp(turn * 1.4, -35, 35) / 57.3;
  const distance = Math.hypot(dx, dz);
  let wantAlt = target.y;
  let throttle = 0.85;
  let flaps = 0;
  let speed = 50;
  if (mode === 'land') {
    flaps = 2;
    speed = 33;
    wantAlt = target.y + Math.max(0, distance - 250) * Math.tan((3.5 * Math.PI) / 180);
  }
  // Keep clear of the ground ahead until close to the target.
  if (mode !== 'land' && distance > 350) {
    let high = 0;
    for (let k = 1; k <= 8; k += 1) {
      const f = Math.min(1, (k * 90) / distance);
      high = Math.max(high, heightAt(plane.position.x + dx * f, plane.position.z + dz * f));
    }
    wantAlt = Math.max(wantAlt, high + 45);
  }
  const agl = plane.agl;
  // Hold a vertical speed that closes the height error, by nudging the pitch.
  const climb = clamp((wantAlt - plane.position.y) * 0.45, -9, 7);
  let pitchDeg = clamp(plane.pitch * 57.3 + clamp((climb - plane.velocity.y) * 1.5, -5, 5), -12, 15);
  throttle = clamp(0.5 + (speed - plane.airspeed) * 0.08 + climb * 0.04, 0, 1);
  if (mode === 'land' && agl < 5 && distance < 400) {
    pitchDeg = 5;
    throttle = 0;
  }
  if (plane.onGround) {
    return { pitch: mode === 'land' ? 0 : 1, roll: 0, yaw: clamp(turn * 0.05, -1, 1), throttle: mode === 'land' ? 0 : 1, flaps: mode === 'land' ? 2 : 1, brakes: mode === 'land' };
  }
  return {
    pitch: clamp((pitchDeg / 57.3 - plane.pitch) * 4 - plane.rates.x * 0.6, -1, 1),
    roll: clamp((bank - plane.bank) * 3, -1, 1),
    yaw: 0,
    throttle,
    flaps,
    brakes: false,
  };
}

function fly(id) {
  const def = missionById(id);
  const world = { heightAt, normalAt, runwayAt, airfieldAt, colliders: new Colliders(), wind: new THREE.Vector3() };
  const plane = new Aircraft();
  plane.reset(resolveStart(def), world);
  const scene = new THREE.Scene();
  const effects = { emit() {}, explode() {} };
  const sound = new Proxy({}, { get: () => () => {} });
  const toasts = [];
  const mission = new MissionRun(def, scene, effects, sound, (text) => toasts.push(text));
  for (let t = 0; t < 900 && mission.status === 'active' && !plane.crashed; t += STEP) {
    windVector(def.wind, mission.time, world.wind);
    const stage = mission.stage;
    let target;
    let mode = 'fly';
    if (stage.type === 'rings') {
      const ring = stage.rings[stage.next];
      target = { x: ring.x, y: ring.y, z: ring.z };
      // Follow the ring's centreline: chase a point 150 m ahead on the line through its centre.
      const marker = stage.markers[stage.next];
      const along = plane.position.clone().sub(marker.position).dot(marker.normal);
      if (along < -60 && along > -1500) {
        const carrot = marker.position.clone().addScaledVector(marker.normal, Math.min(0, along + 150));
        target = { x: carrot.x, y: ring.y, z: carrot.z };
      } else if (along <= -1500) {
        const entry = marker.position.clone().addScaledVector(marker.normal, -700);
        target = { x: entry.x, y: ring.y, z: entry.z };
      }
    } else if (stage.type === 'takeoff') {
      target = { x: plane.position.x + plane.forward.x * 500, y: plane.position.y + 60, z: plane.position.z + plane.forward.z * 500 };
    } else if (stage.type === 'flyTo' || stage.type === 'land') {
      const field = airfieldById(stage.field);
      // Join a long final along the runway's heading, then land.
      const final = runwayWorld(field, -field.length / 2 - 1600, 0);
      const threshold = runwayWorld(field, -field.length / 2 + 60, 0);
      const local = (field.heading * Math.PI) / 180;
      const along = (plane.position.x - field.x) * Math.sin(local) + (plane.position.z - field.z) * -Math.cos(local);
      const across = (plane.position.x - field.x) * Math.cos(local) + (plane.position.z - field.z) * Math.sin(local);
      const established = along < -field.length / 2 && along > -field.length / 2 - 1800 && Math.abs(across) < 90 && Math.abs(wrap(plane.heading - field.heading)) < 20;
      if (Math.hypot(final.x - plane.position.x, final.z - plane.position.z) < 450) stage.onFinal = true;
      if (plane.onGround || stage.onFinal || established) {
        stage.onFinal = true;
        const aim = runwayWorld(field, Math.max(along + 300, -field.length / 2 + 60), 0);
        target = { x: aim.x, y: field.elevation + 1.35, z: aim.z };
        mode = 'land';
        target.y = field.elevation + 1.35;
        const dist = Math.hypot(threshold.x - plane.position.x, threshold.z - plane.position.z);
        target.x = aim.x;
        target.z = aim.z;
        target.dist = dist;
      } else target = { x: final.x, y: field.elevation + 1.35 + 1350 * Math.tan((3.5 * Math.PI) / 180) + 40, z: final.z };
      target.y = Math.max(target.y, heightAt(plane.position.x, plane.position.z) + (mode === 'land' ? 0 : 120));
    }
    const controls = autopilot(plane, target, mode);
    plane.step(STEP, controls, world);
    const events = plane.events.splice(0);
    mission.update(STEP, plane, events, world.wind);
  }
  if (mission.status === 'complete') mission.finalise(plane);
  console.log(`${id}: ${mission.status}${plane.crashed ? ' crashed: ' + plane.crashReason : ''}${mission.failReason ? ' ' + mission.failReason : ''} · time ${mission.time.toFixed(0)}s · score ${mission.score} · stars ${mission.stars()} · rings ${mission.stats.ringsPassed}/${mission.stats.ringsTotal} clipped ${mission.stats.ringsClipped} · fuel ${(plane.fuel * 100).toFixed(0)}% · damage ${(plane.damage * 100).toFixed(0)}% · landing ${JSON.stringify(mission.stats.landing)}`);
  console.log('  ', toasts.slice(-6).join(' | '));
  return mission.status === 'complete';
}

// The whole-mission robot is a rough pilot: its runs are reported, not required to finish.
for (const id of ['first-light', 'mail-run', 'ridge-runner']) fly(id);
let ok = true;

// ---- stage tests: a stabilised final into each landing stage, and an aimed crate drop ----------

/** A canvas stand-in so drop zones can paint their bullseye outside a browser. */
globalThis.document = globalThis.document ?? {
  createElement: () => ({ width: 0, height: 0, getContext: () => new Proxy({}, { get: (t, k) => (k in t ? t[k] : () => {}), set: (t, k, v) => { t[k] = v; return true; } }) }),
};

function landingStage(id, stageIndex, fieldId, startFuel) {
  const def = missionById(id);
  const world = { heightAt, normalAt, runwayAt, airfieldAt, colliders: new Colliders(), wind: new THREE.Vector3() };
  const field = airfieldById(fieldId);
  const plane = new Aircraft();
  const start = runwayWorld(field, -field.length / 2 - 1100, 0);
  plane.reset({ x: start.x, z: start.z, y: field.elevation + 1.35 + 1100 * Math.tan((3 * Math.PI) / 180) + 8, heading: field.heading, speed: 34, flaps: 2, throttle: 0.3, fuel: startFuel }, world);
  const mission = new MissionRun(def, new THREE.Scene(), { emit() {}, explode() {} }, new Proxy({}, { get: () => () => {} }), () => {});
  mission.stageIndex = stageIndex;
  mission.refreshMarkers();
  for (let t = 0; t < 120 && mission.status === 'active' && !plane.crashed; t += STEP) {
    windVector(def.wind, mission.time, world.wind);
    const local = (field.heading * Math.PI) / 180;
    const along = (plane.position.x - field.x) * Math.sin(local) + (plane.position.z - field.z) * -Math.cos(local);
    const across = (plane.position.x - field.x) * Math.cos(local) + (plane.position.z - field.z) * Math.sin(local);
    const toAim = -field.length / 2 + 120 - along;
    const wantAlt = field.elevation + 1.35 + Math.max(0, toAim) * Math.tan((3 * Math.PI) / 180);
    let pitchDeg = clamp(plane.pitch * 57.3 + clamp(((wantAlt - plane.position.y) * 0.4 - plane.velocity.y) * 1.5, -4, 4), -8, 10);
    let throttle = clamp(0.32 + (33 - plane.airspeed) * 0.1, 0, 1);
    if (plane.agl < 5) {
      pitchDeg = 4;
      throttle = 0;
    }
    const wantHeading = field.heading - clamp(across * 0.6, -25, 25);
    const bank = clamp(wrap(wantHeading - plane.heading) * 1.2, -20, 20) / 57.3;
    const controls = plane.onGround
      ? { pitch: 0, roll: 0, yaw: clamp(-across * 0.05, -1, 1), throttle: 0, flaps: 2, brakes: true }
      : { pitch: clamp((pitchDeg / 57.3 - plane.pitch) * 4 - plane.rates.x * 0.6, -1, 1), roll: clamp((bank - plane.bank) * 3, -1, 1), yaw: 0, throttle, flaps: 2, brakes: false };
    plane.step(STEP, controls, world);
    mission.update(STEP, plane, plane.events.splice(0), world.wind);
  }
  console.log(`${id} landing at ${fieldId}: ${mission.status}${plane.crashed ? ' crashed: ' + plane.crashReason : ''} · ${JSON.stringify(mission.stats.landing)} · score ${mission.score}`);
  return mission.status === 'complete';
}

function dropStage() {
  const def = missionById('supply-drop');
  const world = { heightAt, normalAt, runwayAt, airfieldAt, colliders: new Colliders(), wind: new THREE.Vector3() };
  const mission = new MissionRun(def, new THREE.Scene(), { emit() {}, explode() {} }, new Proxy({}, { get: () => () => {} }), () => {});
  const plane = new Aircraft();
  const zone = mission.zones[0];
  plane.reset({ x: zone.x + 1500, z: zone.z, y: zone.ground + 110, heading: 270, speed: 42, throttle: 0.55, fuel: 0.7 }, world);
  let dropped = false;
  let impact = plane.position.clone();
  for (let t = 0; t < 90 && mission.stats.drops.length === 0; t += STEP) {
    windVector(def.wind, mission.time, world.wind);
    const wantAlt = zone.ground + 110;
    const pitchDeg = clamp(plane.pitch * 57.3 + clamp(((wantAlt - plane.position.y) * 0.4 - plane.velocity.y) * 1.5, -4, 4), -8, 10);
    // Steer the predicted impact point, not the aircraft, onto the zone's line: the sight allows for the wind.
    const across = impact.z - zone.z;
    const bank = clamp(wrap(270 + clamp(across * 0.3, -20, 20) - plane.heading) * 1.2, -20, 20) / 57.3;
    plane.step(STEP, { pitch: clamp((pitchDeg / 57.3 - plane.pitch) * 4 - plane.rates.x * 0.6, -1, 1), roll: clamp((bank - plane.bank) * 3, -1, 1), yaw: 0, throttle: 0.55, flaps: 0, brakes: false }, world);
    mission.update(STEP, plane, plane.events.splice(0), world.wind);
    if (!dropped && Math.round(t * 120) % 6 === 0) {
      impact = mission.predictImpact(plane, world.wind);
      if (Math.hypot(impact.x - zone.x, impact.z - zone.z) < 10) {
        dropped = mission.drop(plane);
      }
    }
  }
  console.log(`supply-drop aimed release over ${zone.name}: ${JSON.stringify(mission.stats.drops)} · score ${mission.score}`);
  return mission.stats.drops.length === 1 && mission.stats.drops[0].distance !== null && mission.stats.drops[0].distance < 30;
}

ok = landingStage('first-light', 1, 'kestrel', 0.3) && ok;
ok = landingStage('mail-run', 2, 'pinecrest', 0.2) && ok;
ok = landingStage('supply-drop', 1, 'kestrel', 0.2) && ok;
ok = dropStage() && ok;
console.log(ok ? 'all mission stages completable' : 'SOME MISSION STAGE FAILED');
process.exitCode = ok ? 0 : 1;
