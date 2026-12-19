// Draws the ground: one flat-shaded low-poly mesh over the whole valley, each triangle coloured by
// its height and steepness, built from the same grid and the same triangle split terrain.js uses
// for collisions. Also the lake's surface.
import * as THREE from '../vendor/three.module.min.js';
import { COLORS, WORLD } from './config.js';
import { GRID, groundColor, heights } from './terrain.js';

export function buildTerrainMesh() {
  const { side, cells, cell, half } = GRID;
  const triangles = cells * cells * 2;
  const positions = new Float32Array(triangles * 9);
  const colors = new Float32Array(triangles * 9);
  const color = new THREE.Color();
  let p = 0;

  const corner = (i, j) => [-half + i * cell, heights[j * side + i], -half + j * cell];
  const pushTriangle = (a, b, c) => {
    const cx = (a[0] + b[0] + c[0]) / 3;
    const cy = (a[1] + b[1] + c[1]) / 3;
    const cz = (a[2] + b[2] + c[2]) / 3;
    // Upward component of the face normal: (b - a) x (c - a), normalised.
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
    const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    const nx = uy * vz - uz * vy;
    const ny = uz * vx - ux * vz;
    const nz = ux * vy - uy * vx;
    const upness = ny / Math.hypot(nx, ny, nz);
    const rgb = groundColor(cx, cz, cy, upness);
    color.setRGB(rgb[0], rgb[1], rgb[2], THREE.SRGBColorSpace);
    for (const v of [a, b, c]) {
      positions[p] = v[0];
      positions[p + 1] = v[1];
      positions[p + 2] = v[2];
      colors[p] = color.r;
      colors[p + 1] = color.g;
      colors[p + 2] = color.b;
      p += 3;
    }
  };

  for (let j = 0; j < cells; j += 1) {
    for (let i = 0; i < cells; i += 1) {
      const p00 = corner(i, j);
      const p10 = corner(i + 1, j);
      const p01 = corner(i, j + 1);
      const p11 = corner(i + 1, j + 1);
      pushTriangle(p00, p01, p10);
      pushTriangle(p10, p01, p11);
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();
  const material = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.receiveShadow = true;
  mesh.name = 'terrain';
  return mesh;
}

/** The lake surface: a single sheet at the water line; the terrain hides it everywhere but the lake. */
export function buildWater() {
  const geometry = new THREE.PlaneGeometry(GRID.half * 2, GRID.half * 2, 1, 1);
  geometry.rotateX(-Math.PI / 2);
  const material = new THREE.MeshPhongMaterial({
    color: COLORS.water,
    specular: 0x9fc8e0,
    shininess: 90,
    transparent: true,
    opacity: 0.86,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.y = WORLD.waterLevel;
  mesh.receiveShadow = true;
  mesh.name = 'water';
  return mesh;
}
