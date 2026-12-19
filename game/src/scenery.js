// The living valley around the terrain: the sky dome and its sun, the lights, forests of pines and
// broadleaf trees, the villages' houses and the clouds. Trees and houses register themselves as
// obstacles, so flying through a forest ends the way it should.
import * as THREE from '../vendor/three.module.min.js';
import { COLORS, WORLD } from './config.js';
import { AIRFIELDS, VILLAGES, runwayLocal } from './places.js';
import { heightAt, normalAt } from './terrain.js';
import { createRandom, fbm } from './noise.js';

export const SUN_DIRECTION = new THREE.Vector3(0.45, 0.72, 0.53).normalize();

/** A gradient sky with a soft sun glow, drawn behind everything and untouched by fog. */
export function buildSky() {
  const geometry = new THREE.SphereGeometry(11000, 32, 16);
  const material = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      zenith: { value: new THREE.Color(COLORS.skyZenith) },
      horizon: { value: new THREE.Color(COLORS.skyHorizon) },
      sun: { value: SUN_DIRECTION.clone() },
    },
    vertexShader: `
      varying vec3 vDirection;
      void main() {
        vDirection = normalize(position);
        vec4 world = modelMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * viewMatrix * world;
      }`,
    fragmentShader: `
      uniform vec3 zenith;
      uniform vec3 horizon;
      uniform vec3 sun;
      varying vec3 vDirection;
      void main() {
        float up = clamp(vDirection.y, 0.0, 1.0);
        vec3 color = mix(horizon, zenith, pow(up, 0.55));
        float glow = max(dot(normalize(vDirection), sun), 0.0);
        color += vec3(1.0, 0.86, 0.6) * (pow(glow, 400.0) * 3.0 + pow(glow, 12.0) * 0.18);
        if (vDirection.y < 0.0) color = horizon;
        gl_FragColor = vec4(color, 1.0);
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false;
  mesh.renderOrder = -1;
  mesh.name = 'sky';
  return mesh;
}

/** Hemisphere fill and a warm sun whose shadow follows the aircraft. */
export function buildLights() {
  const hemi = new THREE.HemisphereLight(COLORS.hemiSky, COLORS.hemiGround, 1.45);
  const sun = new THREE.DirectionalLight(COLORS.sunLight, 3.1);
  sun.position.copy(SUN_DIRECTION).multiplyScalar(400);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  const box = sun.shadow.camera;
  box.left = -45;
  box.right = 45;
  box.top = 45;
  box.bottom = -45;
  box.near = 10;
  box.far = 900;
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.4;
  return { hemi, sun };
}

function nearRunway(x, z, margin) {
  for (const field of AIRFIELDS) {
    const local = runwayLocal(field, x, z);
    if (Math.abs(local.along) < field.length / 2 + margin + 60 && Math.abs(local.across) < field.width / 2 + margin) return true;
  }
  return false;
}

function nearVillage(x, z, scale) {
  return VILLAGES.some((village) => Math.hypot(x - village.x, z - village.z) < village.radius * scale);
}

/** Pines and broadleaf trees, instanced; every tree also becomes an obstacle in `colliders`. */
export function buildForests(colliders) {
  const random = createRandom(WORLD.seed + 404);
  const pines = [];
  const broadleaves = [];
  for (let attempt = 0; attempt < 26000 && pines.length + broadleaves.length < 5200; attempt += 1) {
    const x = (random() * 2 - 1) * (WORLD.half - 200);
    const z = (random() * 2 - 1) * (WORLD.half - 200);
    const density = fbm(x / 650, z / 650, WORLD.seed + 11, 3);
    const roll = random();
    if (density < 0.02 || roll > 0.35 + density) continue;
    const h = heightAt(x, z);
    if (h < 4 || h > 780) continue;
    if (normalAt(x, z)[1] < 0.8) continue;
    if (nearRunway(x, z, 150) || nearVillage(x, z, 0.95) || nearRoad(x, z, 9)) continue;
    const scale = 0.75 + random() * 0.75;
    const tree = { x, z, h, scale, turn: random() * Math.PI * 2, shade: random() };
    if (h > 230 || random() < 0.45) pines.push(tree);
    else broadleaves.push(tree);
    colliders.add({ x, z, radius: 2.4 * scale, top: h + 10.5 * scale, kind: 'tree' });
  }

  const group = new THREE.Group();
  group.name = 'forests';
  const trunkGeometry = new THREE.CylinderGeometry(0.35, 0.5, 3, 5);
  trunkGeometry.translate(0, 1.5, 0);
  const pineGeometry = new THREE.ConeGeometry(3.1, 9, 7);
  pineGeometry.translate(0, 7, 0);
  const crownGeometry = new THREE.IcosahedronGeometry(3.6, 0);
  crownGeometry.translate(0, 6.4, 0);
  const trunkMaterial = new THREE.MeshLambertMaterial({ color: 0x6b4a2e, flatShading: true });
  const leafMaterial = new THREE.MeshLambertMaterial({ color: 0xffffff, flatShading: true });
  const all = pines.concat(broadleaves);
  const trunks = new THREE.InstancedMesh(trunkGeometry, trunkMaterial, all.length);
  const pineMesh = new THREE.InstancedMesh(pineGeometry, leafMaterial, Math.max(1, pines.length));
  const crownMesh = new THREE.InstancedMesh(crownGeometry, leafMaterial, Math.max(1, broadleaves.length));
  const matrix = new THREE.Matrix4();
  const rotation = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  const color = new THREE.Color();
  const place = (tree) => {
    rotation.setFromAxisAngle(up, tree.turn);
    matrix.compose(new THREE.Vector3(tree.x, tree.h - 0.3, tree.z), rotation, new THREE.Vector3(tree.scale, tree.scale, tree.scale));
    return matrix;
  };
  all.forEach((tree, index) => trunks.setMatrixAt(index, place(tree)));
  pines.forEach((tree, index) => {
    pineMesh.setMatrixAt(index, place(tree));
    pineMesh.setColorAt(index, color.setRGB(0.16 + tree.shade * 0.06, 0.33 + tree.shade * 0.1, 0.17, THREE.SRGBColorSpace));
  });
  broadleaves.forEach((tree, index) => {
    crownMesh.setMatrixAt(index, place(tree));
    crownMesh.setColorAt(index, color.setRGB(0.32 + tree.shade * 0.14, 0.52 + tree.shade * 0.1, 0.2, THREE.SRGBColorSpace));
  });
  pineMesh.count = pines.length;
  crownMesh.count = broadleaves.length;
  for (const mesh of [trunks, pineMesh, crownMesh]) {
    mesh.castShadow = false;
    mesh.receiveShadow = true;
    group.add(mesh);
  }
  return group;
}

/** Each village's houses: whitewashed walls and pitched roofs, instanced; each one an obstacle. */
export function buildVillages(colliders) {
  const random = createRandom(WORLD.seed + 808);
  const houses = [];
  for (const village of VILLAGES) {
    for (let index = 0; index < 18; index += 1) {
      const angle = random() * Math.PI * 2;
      const distance = 40 + random() * village.radius * 0.85;
      const x = village.x + Math.cos(angle) * distance;
      const z = village.z + Math.sin(angle) * distance;
      if (houses.some((house) => Math.hypot(house.x - x, house.z - z) < 16)) continue;
      const h = heightAt(x, z);
      const w = 6 + random() * 4;
      const d = 5 + random() * 3;
      houses.push({ x, z, h, w, d, turn: random() * Math.PI, wall: random(), roof: random() });
      colliders.add({ x, z, radius: Math.max(w, d) * 0.6, top: h + 9, kind: 'house' });
    }
  }
  const wallGeometry = new THREE.BoxGeometry(1, 1, 1);
  wallGeometry.translate(0, 0.5, 0);
  const roofGeometry = new THREE.ConeGeometry(0.75, 1, 4, 1);
  roofGeometry.rotateY(Math.PI / 4);
  roofGeometry.translate(0, 0.5, 0);
  const material = new THREE.MeshLambertMaterial({ color: 0xffffff, flatShading: true });
  const walls = new THREE.InstancedMesh(wallGeometry, material, houses.length);
  const roofs = new THREE.InstancedMesh(roofGeometry, material, houses.length);
  const matrix = new THREE.Matrix4();
  const rotation = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  const color = new THREE.Color();
  const wallColors = [0xf3ecdc, 0xe9dcc0, 0xf7f4ee, 0xdcc9a6];
  const roofColors = [0xb4432f, 0x8e3a2a, 0x5b6470, 0xa8592e];
  houses.forEach((house, index) => {
    rotation.setFromAxisAngle(up, house.turn);
    matrix.compose(new THREE.Vector3(house.x, house.h - 0.5, house.z), rotation, new THREE.Vector3(house.w, 5, house.d));
    walls.setMatrixAt(index, matrix);
    walls.setColorAt(index, color.setHex(wallColors[Math.floor(house.wall * wallColors.length)]));
    matrix.compose(new THREE.Vector3(house.x, house.h + 4.5, house.z), rotation, new THREE.Vector3(house.w * 1.25, 3.5, house.d * 1.35));
    roofs.setMatrixAt(index, matrix);
    roofs.setColorAt(index, color.setHex(roofColors[Math.floor(house.roof * roofColors.length)]));
  });
  const group = new THREE.Group();
  group.name = 'villages';
  for (const mesh of [walls, roofs]) {
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
  }
  return group;
}

/** The valley's gravel roads, as waypoints: Kestrel Field to each village, and the west shore road. */
export const ROADS = [
  [[-60, 1150], [-700, 1000], [-1500, 880], [-2300, 800]],
  [[60, 450], [500, 300], [1100, 60], [1750, -250]],
  [[-2300, 800], [-2250, 0], [-2050, -1000], [-1900, -2000], [-1650, -3000]],
  [[60, 1150], [600, 1500], [1300, 1700], [2100, 1600]],
];

/**
 * Gravel roads draped over the ground: a ribbon sampled every 12 m along each road, each edge
 * lifted just above the terrain it crosses.
 */
export function buildRoads() {
  const positions = [];
  const indices = [];
  for (const road of ROADS) {
    const samples = [];
    for (let leg = 0; leg < road.length - 1; leg += 1) {
      const [ax, az] = road[leg];
      const [bx, bz] = road[leg + 1];
      const length = Math.hypot(bx - ax, bz - az);
      const steps = Math.max(1, Math.round(length / 12));
      for (let k = 0; k < steps; k += 1) samples.push([ax + ((bx - ax) * k) / steps, az + ((bz - az) * k) / steps]);
    }
    samples.push(road[road.length - 1]);
    const base = positions.length / 3;
    samples.forEach(([x, z], index) => {
      const [px, pz] = samples[Math.max(0, index - 1)];
      const [nx, nz] = samples[Math.min(samples.length - 1, index + 1)];
      const dx = nx - px;
      const dz = nz - pz;
      const length = Math.hypot(dx, dz) || 1;
      const sideX = (-dz / length) * 3.5;
      const sideZ = (dx / length) * 3.5;
      for (const sign of [-1, 1]) {
        const ex = x + sideX * sign;
        const ez = z + sideZ * sign;
        positions.push(ex, Math.max(heightAt(ex, ez), WORLD.waterLevel) + 0.45, ez);
      }
      if (index > 0) {
        const a = base + (index - 1) * 2;
        indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
      }
    });
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  const material = new THREE.MeshLambertMaterial({ color: 0xa8957a, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.receiveShadow = true;
  mesh.name = 'roads';
  return mesh;
}

/** True within `margin` metres of a road, so trees keep off them. */
export function nearRoad(x, z, margin) {
  for (const road of ROADS) {
    for (let leg = 0; leg < road.length - 1; leg += 1) {
      const [ax, az] = road[leg];
      const [bx, bz] = road[leg + 1];
      const vx = bx - ax;
      const vz = bz - az;
      const t = Math.max(0, Math.min(1, ((x - ax) * vx + (z - az) * vz) / (vx * vx + vz * vz)));
      if (Math.hypot(x - (ax + vx * t), z - (az + vz * t)) < margin) return true;
    }
  }
  return false;
}

/** Fair-weather cumulus: clusters of low-poly puffs drifting high over the valley. */
export function buildClouds() {
  const random = createRandom(WORLD.seed + 1212);
  const puffs = [];
  for (let cluster = 0; cluster < 42; cluster += 1) {
    const cx = (random() * 2 - 1) * 5200;
    const cz = (random() * 2 - 1) * 5200;
    const cy = 820 + random() * 380;
    const size = 40 + random() * 40;
    const count = 4 + Math.floor(random() * 5);
    for (let index = 0; index < count; index += 1) {
      puffs.push({
        x: cx + (random() * 2 - 1) * size * 1.6,
        y: cy + random() * size * 0.5,
        z: cz + (random() * 2 - 1) * size,
        s: size * (0.55 + random() * 0.6),
      });
    }
  }
  const geometry = new THREE.IcosahedronGeometry(1, 1);
  const material = new THREE.MeshLambertMaterial({ color: 0xffffff, emissive: 0x9aa7b4, flatShading: true });
  const mesh = new THREE.InstancedMesh(geometry, material, puffs.length);
  const matrix = new THREE.Matrix4();
  puffs.forEach((puff, index) => {
    matrix.makeScale(puff.s, puff.s * 0.62, puff.s);
    matrix.setPosition(puff.x, puff.y, puff.z);
    mesh.setMatrixAt(index, matrix);
  });
  mesh.name = 'clouds';
  return mesh;
}
