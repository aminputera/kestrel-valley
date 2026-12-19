// Where the player looks from. Chase: behind and above the aircraft, following its heading and
// climb with a soft lag and only a little of its bank, so the horizon stays readable and the camera
// never fights the pilot. Cockpit: the pilot's eye. Watch: a fixed spot that keeps a crash or a
// stopped aircraft in frame. Orbit: a slow circle for menus.
import * as THREE from '../vendor/three.module.min.js';
import { CAMERA, KNOTS_PER_MS } from './config.js';
import { heightAt } from './terrain.js';

const WORLD_UP = new THREE.Vector3(0, 1, 0);

export class CameraRig {
  constructor(camera) {
    this.camera = camera;
    this.mode = 'chase';
    this.heading = new THREE.Vector3(0, 0, -1);
    this.position = new THREE.Vector3();
    this.target = new THREE.Vector3();
    this.up = new THREE.Vector3(0, 1, 0);
    this.shake = 0;
    this.orbitAngle = 0;
    this.scratch = { a: new THREE.Vector3(), b: new THREE.Vector3(), eye: new THREE.Vector3() };
    this.snapNext = true;
  }

  setMode(mode) {
    if (mode !== this.mode) this.snapNext = true;
    this.mode = mode;
  }

  /** Jumps straight to the framing on the next update instead of easing in. */
  snap() {
    this.snapNext = true;
  }

  /** Begins watching a crash from just behind and above where it happened. */
  watch(aircraft) {
    this.mode = 'watch';
    const back = this.scratch.a.copy(aircraft.velocity).setY(0);
    if (back.lengthSq() < 1) back.copy(aircraft.forward).setY(0);
    back.normalize().multiplyScalar(-75);
    back.x += back.z * 0.4;
    back.z -= back.x * 0.4;
    this.position.copy(aircraft.position).add(back);
    this.position.y = Math.max(this.position.y + 28, heightAt(this.position.x, this.position.z) + 20);
    this.snapNext = false;
  }

  update(dt, aircraft, model) {
    const camera = this.camera;
    const s = this.scratch;
    const speedKt = aircraft.airspeed * KNOTS_PER_MS;
    const wantFov = CAMERA.baseFov + CAMERA.speedFov * Math.min(1, Math.max(0, (speedKt - 60) / 70));
    // On the mission board the view slides left so the circling aircraft sits beside the menu.
    if (this.mode === 'orbit') camera.setViewOffset(1600, 900, -540, 0, 1600, 900);
    else if (camera.view && camera.view.enabled) camera.clearViewOffset();
    camera.fov += (wantFov - camera.fov) * Math.min(1, dt * 2);

    if (this.mode === 'cockpit') {
      model.setCockpitView(true);
      s.eye.fromArray(CAMERA.cockpitEye).applyQuaternion(aircraft.quaternion).add(aircraft.position);
      camera.position.copy(s.eye);
      camera.quaternion.copy(aircraft.quaternion);
      if (this.shake > 0) camera.position.y += (Math.random() - 0.5) * this.shake * 0.1;
    } else {
      model.setCockpitView(false);
      if (this.mode === 'chase') this.chase(dt, aircraft);
      else if (this.mode === 'orbit') this.orbit(dt, aircraft);
      else this.target.copy(aircraft.position);
      camera.position.copy(this.position);
      if (this.shake > 0) {
        camera.position.x += (Math.random() - 0.5) * this.shake;
        camera.position.y += (Math.random() - 0.5) * this.shake;
      }
      camera.up.copy(this.up);
      camera.lookAt(this.target);
    }
    this.shake = Math.max(0, this.shake - dt * 2.5);
    camera.updateProjectionMatrix();
    this.snapNext = false;
  }

  chase(dt, aircraft) {
    const s = this.scratch;
    // Follow the direction of flight, leaning toward the nose, so a sideslip or a stall shows.
    const travel = s.a.copy(aircraft.velocity);
    if (travel.lengthSq() < 4) travel.copy(aircraft.forward);
    travel.normalize().lerp(aircraft.forward, 0.55).normalize();
    const ease = this.snapNext ? 1 : 1 - Math.exp(-dt * 3.2);
    this.heading.lerp(travel, ease).normalize();
    const lift = s.b.copy(WORLD_UP).lerp(aircraft.up, 0.25).normalize();
    const desired = s.eye.copy(aircraft.position)
      .addScaledVector(this.heading, -CAMERA.chaseDistance)
      .addScaledVector(lift, CAMERA.chaseHeight);
    const floor = heightAt(desired.x, desired.z) + 2.5;
    if (desired.y < floor) desired.y = floor;
    if (this.snapNext) this.position.copy(desired);
    else this.position.lerp(desired, 1 - Math.exp(-dt * 7));
    this.target.copy(aircraft.position).addScaledVector(this.heading, CAMERA.lookAhead).addScaledVector(lift, 1.2);
    const bankUp = s.b.copy(WORLD_UP).lerp(aircraft.up, 0.3).normalize();
    this.up.lerp(bankUp, this.snapNext ? 1 : 1 - Math.exp(-dt * 4)).normalize();
  }

  orbit(dt, aircraft) {
    this.orbitAngle += dt * 0.12;
    const radius = 26;
    this.position.set(
      aircraft.position.x + Math.cos(this.orbitAngle) * radius,
      aircraft.position.y + 6,
      aircraft.position.z + Math.sin(this.orbitAngle) * radius,
    );
    const floor = heightAt(this.position.x, this.position.z) + 3;
    if (this.position.y < floor) this.position.y = floor;
    this.target.copy(aircraft.position);
    this.up.copy(WORLD_UP);
  }
}
