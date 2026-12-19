// The things missions put in the world: glowing rings to fly through, bullseye drop zones on the
// ground, a light beacon over the next destination, and supply crates that fall under a parachute.
import * as THREE from '../vendor/three.module.min.js';
import { COLORS } from './config.js';
import { heightAt } from './terrain.js';

/** A ring gate. `normal` is the way through. */
export class RingMarker {
  constructor(position, normal, radius) {
    this.position = position.clone();
    this.normal = normal.clone().normalize();
    this.radius = radius;
    this.group = new THREE.Group();
    this.group.position.copy(position);
    this.group.lookAt(position.clone().add(this.normal));
    this.material = new THREE.MeshLambertMaterial({ color: COLORS.ringLater, emissive: 0x552200, flatShading: true });
    const torus = new THREE.Mesh(new THREE.TorusGeometry(radius, 1.5, 8, 36), this.material);
    torus.castShadow = true;
    this.fill = new THREE.Mesh(
      new THREE.CircleGeometry(radius - 1.2, 36),
      new THREE.MeshBasicMaterial({ color: 0xffd9a0, transparent: true, opacity: 0.0, side: THREE.DoubleSide, depthWrite: false }),
    );
    // Four chevrons on the rim point the way through.
    const chevronGeometry = new THREE.ConeGeometry(1.4, 3, 4);
    chevronGeometry.rotateX(Math.PI / 2);
    for (let index = 0; index < 4; index += 1) {
      const angle = (index / 4) * Math.PI * 2 + Math.PI / 4;
      const chevron = new THREE.Mesh(chevronGeometry, this.material);
      chevron.position.set(Math.cos(angle) * radius, Math.sin(angle) * radius, 1.5);
      this.group.add(chevron);
    }
    this.group.add(torus, this.fill);
    this.state = 'later';
  }

  /** later, next or done; `time` drives the next ring's pulse. */
  setState(state, time = 0) {
    this.state = state;
    this.group.visible = state !== 'gone';
    if (state === 'next') {
      this.material.color.setHex(COLORS.ringNext);
      this.material.emissive.setHex(0xb04000).multiplyScalar(0.7 + Math.sin(time * 5) * 0.3);
      this.fill.material.opacity = 0.14 + Math.sin(time * 5) * 0.05;
    } else if (state === 'done') {
      this.material.color.setHex(COLORS.ringDone);
      this.material.emissive.setHex(0x0f5a1c);
      this.fill.material.opacity = 0;
    } else {
      this.material.color.setHex(COLORS.ringLater);
      this.material.emissive.setHex(0x552200);
      this.fill.material.opacity = 0;
    }
  }
}

function bullseyeTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const g = canvas.getContext('2d');
  const colors = ['#d8342a', '#f4f0e6', '#d8342a', '#f4f0e6', '#d8342a'];
  colors.forEach((color, index) => {
    g.fillStyle = color;
    g.beginPath();
    g.arc(128, 128, 126 - index * 25, 0, Math.PI * 2);
    g.fill();
  });
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

let sharedBullseye = null;

/** A drop zone painted on the ground, with a tall flare pole the mission puffs smoke from. */
export class DropZone {
  constructor(x, z, radius) {
    this.x = x;
    this.z = z;
    this.radius = radius;
    this.ground = heightAt(x, z);
    if (!sharedBullseye) sharedBullseye = bullseyeTexture();
    this.group = new THREE.Group();
    const disc = new THREE.Mesh(
      new THREE.CircleGeometry(radius, 40),
      new THREE.MeshLambertMaterial({ map: sharedBullseye, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }),
    );
    disc.rotation.x = -Math.PI / 2;
    disc.position.set(x, this.ground + 0.4, z);
    disc.receiveShadow = true;
    this.disc = disc;
    this.group.add(disc);
    this.smokeAt = new THREE.Vector3(x, this.ground + 1, z);
    this.done = false;
  }
}

/** A light column over a destination, seen from across the valley. */
export function buildBeacon() {
  const geometry = new THREE.CylinderGeometry(5, 5, 600, 16, 1, true);
  geometry.translate(0, 300, 0);
  const material = new THREE.MeshBasicMaterial({
    color: 0xffd36b,
    transparent: true,
    opacity: 0.22,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    fog: false,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'beacon';
  mesh.visible = false;
  return mesh;
}

/** A supply crate: falls free, then hangs under a red-and-white parachute. */
export class Crate {
  constructor(position, velocity) {
    this.position = position.clone();
    this.velocity = velocity.clone();
    this.age = 0;
    this.landed = false;
    this.group = new THREE.Group();
    const box = new THREE.Mesh(new THREE.BoxGeometry(1.3, 1.1, 1.3), new THREE.MeshLambertMaterial({ color: 0x9a6a3a, flatShading: true }));
    const band = new THREE.Mesh(new THREE.BoxGeometry(1.34, 0.2, 1.34), new THREE.MeshLambertMaterial({ color: 0x3b2a1a }));
    box.castShadow = true;
    this.chute = new THREE.Group();
    const canopyGeometry = new THREE.SphereGeometry(3.2, 10, 5, 0, Math.PI * 2, 0, Math.PI / 2);
    const canopy = new THREE.Mesh(canopyGeometry, new THREE.MeshLambertMaterial({ color: 0xf2f0ea, flatShading: true, side: THREE.DoubleSide }));
    canopy.scale.y = 0.55;
    canopy.position.y = 5.2;
    const stripe = new THREE.Mesh(
      new THREE.SphereGeometry(3.25, 10, 2, 0, Math.PI * 2, 0, Math.PI / 6),
      new THREE.MeshLambertMaterial({ color: 0xd8342a, flatShading: true, side: THREE.DoubleSide }),
    );
    stripe.scale.y = 0.55;
    stripe.position.y = 5.2;
    this.chute.add(canopy, stripe);
    this.chute.visible = false;
    this.group.add(box, band, this.chute);
    this.group.position.copy(this.position);
  }

  /** Free fall for a second and a half, then a parachute; returns true on the step it lands. */
  update(dt, wind, surfaceAt) {
    if (this.landed) return false;
    this.age += dt;
    const open = this.age > 1.5;
    this.chute.visible = open;
    const drag = open ? 0.9 : 0.02;
    const air = this.velocity.clone().sub(wind);
    const speed = air.length();
    this.velocity.y -= 9.81 * dt;
    this.velocity.addScaledVector(air, -drag * speed * dt * 0.05);
    if (open) this.velocity.y = Math.max(this.velocity.y, -9);
    this.position.addScaledVector(this.velocity, dt);
    const ground = surfaceAt(this.position.x, this.position.z);
    if (this.position.y <= ground + 0.55) {
      this.position.y = ground + 0.55;
      this.landed = true;
      this.chute.visible = false;
    }
    this.group.position.copy(this.position);
    return this.landed;
  }
}
