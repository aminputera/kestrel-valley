// Everything the aircraft can fly into besides the ground: trees, houses and airfield buildings,
// each a vertical cylinder (centre, radius, top height), kept in a spatial hash so the crash
// check only looks at the few near the aircraft.

const BUCKET = 60;

export class Colliders {
  constructor() {
    this.buckets = new Map();
    this.count = 0;
  }

  key(ix, iz) {
    return ix * 100003 + iz;
  }

  /** Adds a cylinder obstacle: { x, z, radius, top, kind }. */
  add(obstacle) {
    const ix = Math.floor(obstacle.x / BUCKET);
    const iz = Math.floor(obstacle.z / BUCKET);
    const key = this.key(ix, iz);
    let list = this.buckets.get(key);
    if (!list) {
      list = [];
      this.buckets.set(key, list);
    }
    list.push(obstacle);
    this.count += 1;
  }

  /** The first obstacle a sphere of `radius` at (x, y, z) touches, or null. */
  hit(x, y, z, radius) {
    const ix = Math.floor(x / BUCKET);
    const iz = Math.floor(z / BUCKET);
    for (let dx = -1; dx <= 1; dx += 1) {
      for (let dz = -1; dz <= 1; dz += 1) {
        const list = this.buckets.get(this.key(ix + dx, iz + dz));
        if (!list) continue;
        for (const obstacle of list) {
          if (y - radius > obstacle.top) continue;
          const reach = obstacle.radius + radius;
          const ox = x - obstacle.x;
          const oz = z - obstacle.z;
          if (ox * ox + oz * oz < reach * reach) return obstacle;
        }
      }
    }
    return null;
  }
}
