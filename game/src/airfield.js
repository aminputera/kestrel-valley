// The two airfields as the player sees them: painted runways (threshold bars, numbers, centreline),
// edge lights, a hangar, a tower, a fuel tank and a windsock that shows the wind. Each building
// is also handed back as an obstacle for crash checks.
import * as THREE from '../vendor/three.module.min.js';
import { AIRFIELDS, runwayNumbers, runwayWorld } from './places.js';
import { heightAt } from './terrain.js';
import { AircraftModel } from './aircraft-model.js';
import { AIRCRAFT } from './config.js';

/** PAPI glide-slope angles, inner light to outer, in degrees. */
const PAPI_ANGLES = [2.5, 2.83, 3.17, 3.5];

/**
 * Precision approach path indicators beside each landing end: four lights that show white above
 * their angle and red below, so two white and two red means on the 3° glide path.
 */
function buildPapis(group, field) {
  const papis = [];
  for (const direction of [1, -1]) {
    const touchdown = -direction * field.length / 2 + direction * 130;
    const lights = PAPI_ANGLES.map((angle, index) => {
      const across = -direction * (field.width / 2 + 14 + index * 9);
      const at = runwayWorld(field, touchdown, across);
      const box = new THREE.Mesh(new THREE.BoxGeometry(2.2, 1.1, 1.4), new THREE.MeshBasicMaterial({ color: 0xffffff }));
      box.position.set(at.x, field.elevation + 0.9, at.z);
      box.rotation.y = -(field.heading * Math.PI) / 180;
      group.add(box);
      return { mesh: box, angle, x: at.x, z: at.z, y: field.elevation + 0.9 };
    });
    papis.push({ field, direction, lights });
  }
  return papis;
}

/** Sets every PAPI light red or white for an aircraft at `position`. */
export function updatePapis(papis, position) {
  for (const papi of papis) {
    for (const light of papi.lights) {
      const distance = Math.hypot(position.x - light.x, position.z - light.z);
      const angle = (Math.atan2(position.y - light.y, Math.max(1, distance)) * 180) / Math.PI;
      light.mesh.material.color.setHex(angle > light.angle ? 0xfff6e8 : 0xff2a1a);
    }
  }
}

/** A second KV-2 in its own colours, parked on the apron with its chocks in. */
function parkAircraft(group, field, along, across, livery, obstacles) {
  const model = new AircraftModel(livery);
  const at = runwayWorld(field, along, across);
  const ground = heightAt(at.x, at.z);
  model.root.position.set(at.x, ground + AIRCRAFT.gearHeight, at.z);
  model.root.rotation.y = -((field.heading + 90) * Math.PI) / 180;
  model.propDisc.visible = false;
  model.strobe.visible = false;
  group.add(model.root);
  obstacles.push({ x: at.x, z: at.z, radius: 5.5, top: ground + 3.2 });
}

/** Paints a runway's surface on a canvas: canvas top is the far end when landing along its heading. */
function paintRunway(field) {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 2048;
  const g = canvas.getContext('2d');
  const W = canvas.width;
  const H = canvas.height;
  g.fillStyle = '#3b3e42';
  g.fillRect(0, 0, W, H);
  // Worn asphalt: deterministic speckle.
  let s = field.length * 7 + field.width;
  for (let index = 0; index < 2600; index += 1) {
    s = (s * 16807) % 2147483647;
    const x = s % W;
    s = (s * 16807) % 2147483647;
    const y = s % H;
    g.fillStyle = index % 3 === 0 ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.12)';
    g.fillRect(x, y, 2, 3);
  }
  // Tyre marks near each touchdown zone.
  g.fillStyle = 'rgba(20,20,22,0.45)';
  for (const y0 of [H * 0.78, H * 0.12]) {
    for (let k = 0; k < 9; k += 1) g.fillRect(W * 0.38 + (k % 3) * 6, y0 + k * 14, 3, 60);
    for (let k = 0; k < 9; k += 1) g.fillRect(W * 0.58 + (k % 3) * 5, y0 + k * 12, 3, 60);
  }
  g.fillStyle = '#f2f2ee';
  // Side stripes.
  g.fillRect(4, 0, 3, H);
  g.fillRect(W - 7, 0, 3, H);
  // Centreline dashes.
  for (let y = 210; y < H - 210; y += 64) g.fillRect(W / 2 - 2, y, 4, 34);
  // Threshold piano keys at both ends.
  for (let k = 0; k < 8; k += 1) {
    const x = 12 + k * 13.5 + (k >= 4 ? 6 : 0);
    g.fillRect(x, H - 70, 7, 56);
    g.fillRect(x, 14, 7, 56);
  }
  // Touchdown zone bars.
  for (const y of [H - 320, H - 400]) {
    g.fillRect(22, y, 14, 40);
    g.fillRect(W - 36, y, 14, 40);
  }
  for (const y of [320, 400]) {
    g.fillRect(22, y - 40, 14, 40);
    g.fillRect(W - 36, y - 40, 14, 40);
  }
  // Runway numbers, each upright for the pilot landing toward it.
  const [near, far] = runwayNumbers(field);
  g.font = 'bold 64px sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(near, W / 2, H - 150);
  g.save();
  g.translate(W / 2, 150);
  g.rotate(Math.PI);
  g.fillText(far, 0, 0);
  g.restore();
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

function buildRunway(field) {
  const geometry = new THREE.PlaneGeometry(field.width, field.length, 1, 1);
  geometry.rotateX(-Math.PI / 2);
  const material = new THREE.MeshLambertMaterial({
    map: paintRunway(field),
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.set(field.x, field.elevation + 0.06, field.z);
  mesh.rotation.y = -(field.heading * Math.PI) / 180;
  mesh.receiveShadow = true;
  return mesh;
}

/** Edge lights in white, threshold lights in green and end lights in red, as one instanced mesh. */
function buildRunwayLights(field) {
  const spots = [];
  for (let along = -field.length / 2; along <= field.length / 2 + 0.1; along += 60) {
    spots.push({ along, across: -field.width / 2 - 2, color: 0xfff6d8 });
    spots.push({ along, across: field.width / 2 + 2, color: 0xfff6d8 });
  }
  for (let across = -field.width / 2; across <= field.width / 2 + 0.1; across += 4) {
    spots.push({ along: -field.length / 2 - 3, across, color: 0x4dff7a });
    spots.push({ along: field.length / 2 + 3, across, color: 0xff3b30 });
  }
  const geometry = new THREE.BoxGeometry(0.9, 0.6, 0.9);
  const material = new THREE.MeshBasicMaterial({ color: 0xffffff });
  const mesh = new THREE.InstancedMesh(geometry, material, spots.length);
  const matrix = new THREE.Matrix4();
  const color = new THREE.Color();
  spots.forEach((spot, index) => {
    const at = runwayWorld(field, spot.along, spot.across);
    matrix.makeTranslation(at.x, field.elevation + 0.4, at.z);
    mesh.setMatrixAt(index, matrix);
    mesh.setColorAt(index, color.setHex(spot.color));
  });
  return mesh;
}

function placeBox(group, field, along, across, size, color, obstacles, name) {
  const at = runwayWorld(field, along, across);
  const ground = heightAt(at.x, at.z);
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(size[0], size[1], size[2]), new THREE.MeshLambertMaterial({ color }));
  mesh.position.set(at.x, ground + size[1] / 2, at.z);
  mesh.rotation.y = -(field.heading * Math.PI) / 180;
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.name = name;
  group.add(mesh);
  obstacles.push({ x: at.x, z: at.z, radius: Math.max(size[0], size[2]) * 0.55, top: ground + size[1] });
  return mesh;
}

/** A windsock whose sock the game turns downwind: returns the pivot to rotate. */
function buildWindsock(group, field, obstacles) {
  const at = runwayWorld(field, -field.length / 2 + 120, field.width / 2 + 40);
  const ground = heightAt(at.x, at.z);
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.15, 7, 6), new THREE.MeshLambertMaterial({ color: 0xdddddd }));
  pole.position.set(at.x, ground + 3.5, at.z);
  group.add(pole);
  const pivot = new THREE.Group();
  pivot.position.set(at.x, ground + 6.8, at.z);
  const sockGeometry = new THREE.CylinderGeometry(0.35, 0.7, 4, 8, 1, true);
  // Wide mouth at the pole, narrow tail 4 m downwind along the pivot's +X.
  sockGeometry.rotateZ(-Math.PI / 2);
  sockGeometry.translate(2, 0, 0);
  const sock = new THREE.Mesh(sockGeometry, new THREE.MeshLambertMaterial({ color: 0xff7a1a, side: THREE.DoubleSide }));
  pivot.add(sock);
  group.add(pivot);
  obstacles.push({ x: at.x, z: at.z, radius: 1, top: ground + 7 });
  return pivot;
}

function buildHangar(group, field, along, across, obstacles) {
  const at = runwayWorld(field, along, across);
  const ground = heightAt(at.x, at.z);
  const hangar = new THREE.Group();
  const body = new THREE.Mesh(new THREE.BoxGeometry(26, 7, 22), new THREE.MeshLambertMaterial({ color: 0x8f9aa3 }));
  body.position.y = 3.5;
  const roofGeometry = new THREE.CylinderGeometry(13, 13, 22, 12, 1, false, 0, Math.PI);
  roofGeometry.rotateZ(Math.PI / 2);
  roofGeometry.rotateY(Math.PI / 2);
  const roof = new THREE.Mesh(roofGeometry, new THREE.MeshLambertMaterial({ color: 0xb04a2f }));
  roof.scale.y = 0.45;
  roof.position.y = 7;
  const door = new THREE.Mesh(new THREE.BoxGeometry(0.3, 6, 16), new THREE.MeshLambertMaterial({ color: 0x3a4249 }));
  door.position.set(13.1, 3, 0);
  hangar.add(body, roof, door);
  hangar.position.set(at.x, ground, at.z);
  hangar.rotation.y = -(field.heading * Math.PI) / 180;
  hangar.traverse((child) => {
    child.castShadow = true;
    child.receiveShadow = true;
  });
  group.add(hangar);
  obstacles.push({ x: at.x, z: at.z, radius: 17, top: ground + 12.9 });
}

/**
 * Builds every airfield. Returns the scene group, the obstacles its buildings make and the
 * windsock pivots, which the game turns to the wind.
 */
export function buildAirfields() {
  const group = new THREE.Group();
  group.name = 'airfields';
  const obstacles = [];
  const windsocks = [];
  const papis = [];
  for (const field of AIRFIELDS) {
    papis.push(...buildPapis(group, field));
    group.add(buildRunway(field));
    group.add(buildRunwayLights(field));
    const side = -(field.width / 2 + 75);
    buildHangar(group, field, 40, side, obstacles);
    const tower = placeBox(group, field, -60, side + 4, [6, 12, 6], 0xe8e2d4, obstacles, 'tower');
    const cab = new THREE.Mesh(new THREE.BoxGeometry(7.5, 3, 7.5), new THREE.MeshLambertMaterial({ color: 0x2c4a63, emissive: 0x1a3550 }));
    cab.position.y = 7.5;
    tower.add(cab);
    obstacles[obstacles.length - 1].top += 3;
    placeBox(group, field, 110, side + 10, [8, 5, 8], 0xd9d4c7, obstacles, 'office');
    const tankAt = runwayWorld(field, 0, side + 18);
    const tankGround = heightAt(tankAt.x, tankAt.z);
    const tank = new THREE.Mesh(new THREE.CylinderGeometry(3.2, 3.2, 6, 14), new THREE.MeshLambertMaterial({ color: 0xf2f0e6 }));
    tank.position.set(tankAt.x, tankGround + 3, tankAt.z);
    const band = new THREE.Mesh(new THREE.CylinderGeometry(3.25, 3.25, 1, 14), new THREE.MeshLambertMaterial({ color: 0xd2362b }));
    band.position.y = 1;
    tank.add(band);
    tank.castShadow = true;
    group.add(tank);
    obstacles.push({ x: tankAt.x, z: tankAt.z, radius: 3.5, top: tankGround + 6 });
    windsocks.push(buildWindsock(group, field, obstacles));
    parkAircraft(group, field, -10, side + 34, field.id === 'kestrel' ? { body: 0xdfe7ee, accent: 0x2d5f9a } : { body: 0xf2e3b5, accent: 0x2f7a4a }, obstacles);
  }
  return { group, obstacles, windsocks, papis };
}
