// The shape of the ground: a height for every point of the valley, built once into a grid, and the
// exact height of the rendered triangles anywhere on it, so wheels, crates and crashes meet the
// same surface the player sees. Pure data, no rendering: terrain-mesh.js draws it.
import { WORLD } from './config.js';
import { AIRFIELDS, LAKE, VILLAGES, runwayLocal } from './places.js';
import { clamp, fbm, hash2, lerp, ridged, smoothstep } from './noise.js';

const SEED = WORLD.seed;
const HALF = WORLD.half;
const CELLS = WORLD.cells;
const CELL = (HALF * 2) / CELLS;
const SIDE = CELLS + 1;

/** Rolling hills, the mountain wall around the valley and the lake bowl, before any flattening. */
function naturalHeight(x, z) {
  const hills = 70 + fbm(x / 1500, z / 1500, SEED, 5) * 115;
  const detail = fbm(x / 380, z / 380, SEED + 7, 3) * 14;
  const rim = smoothstep(2800, 4500, Math.hypot(x, z + 700));
  const peaks = rim * (260 + ridged(x / 1100, z / 1100, SEED + 31, 5) * 880);
  let h = hills + detail + peaks;
  const shore = Math.hypot(x - LAKE.x, z - LAKE.z) / LAKE.radius + fbm(x / 520, z / 520, SEED + 3, 3) * 0.14;
  h = lerp(h, -LAKE.depth, smoothstep(1.0, 0.55, shore));
  return h;
}

const villageElevation = VILLAGES.map((village) => Math.max(8, naturalHeight(village.x, village.z)));

/** The height the game uses everywhere: natural ground, villages levelled, airfields flattened. */
export function shapedHeight(x, z) {
  let h = naturalHeight(x, z);
  VILLAGES.forEach((village, index) => {
    const d = Math.hypot(x - village.x, z - village.z);
    h = lerp(villageElevation[index], h, smoothstep(village.radius * 0.7, village.radius * 1.9, d));
  });
  for (const field of AIRFIELDS) {
    const local = runwayLocal(field, x, z);
    const outside = Math.max(Math.abs(local.along) - (field.length / 2 + 110), Math.abs(local.across) - (field.width / 2 + 80), 0);
    h = lerp(field.elevation, h, smoothstep(0, 340, outside));
  }
  return h;
}

/** Heights at every grid vertex, row by row (z), then column (x). */
export const heights = new Float32Array(SIDE * SIDE);
for (let j = 0; j < SIDE; j += 1) {
  for (let i = 0; i < SIDE; i += 1) heights[j * SIDE + i] = shapedHeight(-HALF + i * CELL, -HALF + j * CELL);
}

export const GRID = { side: SIDE, cells: CELLS, cell: CELL, half: HALF };

function vertex(i, j) {
  return heights[clamp(j, 0, CELLS) * SIDE + clamp(i, 0, CELLS)];
}

/**
 * Height of the rendered ground at (x, z). Each grid cell is two triangles split from its
 * north-east corner to its south-west corner, the same split terrain-mesh.js draws.
 */
export function heightAt(x, z) {
  const gx = clamp((x + HALF) / CELL, 0, CELLS - 1e-6);
  const gz = clamp((z + HALF) / CELL, 0, CELLS - 1e-6);
  const i = Math.floor(gx);
  const j = Math.floor(gz);
  const fx = gx - i;
  const fz = gz - j;
  const h00 = vertex(i, j);
  const h10 = vertex(i + 1, j);
  const h01 = vertex(i, j + 1);
  if (fx + fz <= 1) return h00 + (h10 - h00) * fx + (h01 - h00) * fz;
  const h11 = vertex(i + 1, j + 1);
  return h11 + (h01 - h11) * (1 - fx) + (h10 - h11) * (1 - fz);
}

/** Upward unit normal of the ground at (x, z), as [x, y, z]. */
export function normalAt(x, z) {
  const e = 2;
  const dx = heightAt(x + e, z) - heightAt(x - e, z);
  const dz = heightAt(x, z + e) - heightAt(x, z - e);
  const nx = -dx / (2 * e);
  const nz = -dz / (2 * e);
  const length = Math.hypot(nx, 1, nz);
  return [nx / length, 1 / length, nz / length];
}

/** True where the ground lies under Mirror Lake's surface. */
export function isWater(x, z) {
  return heightAt(x, z) < WORLD.waterLevel;
}

/** Height of whatever a falling body meets first: the ground, or the lake's surface. */
export function surfaceAt(x, z) {
  return Math.max(heightAt(x, z), WORLD.waterLevel);
}

const PALETTE = {
  lakebed: [0.42, 0.46, 0.38],
  sand: [0.84, 0.77, 0.55],
  meadow: [0.47, 0.66, 0.25],
  meadowLight: [0.58, 0.72, 0.3],
  forest: [0.3, 0.48, 0.2],
  highland: [0.55, 0.56, 0.33],
  rock: [0.52, 0.48, 0.44],
  rockLight: [0.64, 0.61, 0.56],
  snow: [0.95, 0.96, 0.98],
  mown: [0.55, 0.74, 0.32],
};

/** Crop colours for the valley's fields: wheat, young barley, pasture, clover and fresh ploughing. */
const FIELDS = [
  [0.82, 0.72, 0.36],
  [0.64, 0.75, 0.3],
  [0.44, 0.62, 0.24],
  [0.36, 0.55, 0.22],
  [0.56, 0.43, 0.29],
  [0.72, 0.78, 0.38],
];

function mix(a, b, t) {
  return [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
}

/** sRGB colour [r, g, b] of a ground face from its centre, height and upward normal component. */
export function groundColor(x, z, h, ny) {
  let color;
  if (h < -1) color = PALETTE.lakebed;
  else if (h < 2.5) color = PALETTE.sand;
  else {
    const patch = fbm(x / 260, z / 260, SEED + 77, 2) * 0.5 + 0.5;
    if (h < 160) {
      color = mix(PALETTE.meadow, PALETTE.meadowLight, patch);
      // Farmland on the flat valley floor: a patchwork of fields on a slightly turned grid.
      if (h > 6 && ny > 0.965 && fbm(x / 900, z / 900, SEED + 21, 2) > -0.08) {
        const u = x * 0.94 + z * 0.34;
        const v = -x * 0.34 + z * 0.94;
        const field = hash2(Math.floor(u / 170), Math.floor(v / 130), SEED + 9);
        color = FIELDS[Math.floor(field * FIELDS.length)];
      }
    }
    else if (h < 430) color = mix(PALETTE.meadow, PALETTE.forest, smoothstep(160, 300, h) * (0.5 + patch * 0.5));
    else if (h < 720) color = mix(PALETTE.forest, PALETTE.highland, smoothstep(430, 620, h));
    else color = mix(PALETTE.highland, PALETTE.rockLight, smoothstep(720, 860, h));
    if (ny < 0.8) color = mix(color, PALETTE.rock, smoothstep(0.8, 0.62, ny));
    if (h > 900 && ny > 0.55) color = mix(color, PALETTE.snow, smoothstep(900, 1010, h));
    for (const field of AIRFIELDS) {
      const local = runwayLocal(field, x, z);
      if (Math.abs(local.along) < field.length / 2 + 90 && Math.abs(local.across) < field.width / 2 + 60) {
        const stripe = Math.floor((local.along + 2000) / 40) % 2 === 0 ? 0 : 0.035;
        color = [PALETTE.mown[0] + stripe, PALETTE.mown[1] + stripe, PALETTE.mown[2] + stripe];
      }
    }
  }
  const jitter = 0.94 + hash2(Math.floor(x), Math.floor(z), SEED + 5) * 0.12;
  return [clamp(color[0] * jitter, 0, 1), clamp(color[1] * jitter, 0, 1), clamp(color[2] * jitter, 0, 1)];
}
