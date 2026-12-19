// The geography of Kestrel Valley: its two airfields, its villages and Mirror Lake. Terrain,
// scenery and missions all read these, so moving a runway here moves its flattened ground, its
// paint, its lights and the missions that use it together.

export const LAKE = { name: 'Mirror Lake', x: -200, z: -1300, radius: 1050, depth: 28 };

export const AIRFIELDS = [
  {
    id: 'kestrel',
    name: 'Kestrel Field',
    x: 0,
    z: 800,
    heading: 0,
    length: 1000,
    width: 30,
    elevation: 24,
    fuel: true,
  },
  {
    id: 'pinecrest',
    name: 'Pinecrest Strip',
    x: 2900,
    z: -2700,
    heading: 60,
    length: 720,
    width: 24,
    elevation: 300,
    fuel: true,
  },
];

export const VILLAGES = [
  { id: 'millbrook', name: 'Millbrook', x: -2300, z: 800, radius: 210 },
  { id: 'fernhollow', name: 'Fernhollow', x: 1750, z: -250, radius: 190 },
  { id: 'stonegate', name: 'Stonegate', x: -1650, z: -3000, radius: 200 },
];

/** Unit vector along a runway's heading (degrees, 0 = north = -Z) and the one to its right. */
export function runwayAxes(field) {
  const h = (field.heading * Math.PI) / 180;
  return {
    dirX: Math.sin(h),
    dirZ: -Math.cos(h),
    rightX: Math.cos(h),
    rightZ: Math.sin(h),
  };
}

/** A point's position in a runway's frame: `along` the centreline from its middle, `across` to the right. */
export function runwayLocal(field, x, z) {
  const axes = runwayAxes(field);
  const dx = x - field.x;
  const dz = z - field.z;
  return {
    along: dx * axes.dirX + dz * axes.dirZ,
    across: dx * axes.rightX + dz * axes.rightZ,
  };
}

/** World position of a point given in a runway's frame. */
export function runwayWorld(field, along, across) {
  const axes = runwayAxes(field);
  return {
    x: field.x + axes.dirX * along + axes.rightX * across,
    z: field.z + axes.dirZ * along + axes.rightZ * across,
  };
}

/** The airfield whose paved runway holds (x, z), or null. */
export function runwayAt(x, z) {
  for (const field of AIRFIELDS) {
    const local = runwayLocal(field, x, z);
    if (Math.abs(local.along) <= field.length / 2 && Math.abs(local.across) <= field.width / 2) return field;
  }
  return null;
}

/** The airfield whose mown grounds (runway plus its grass margins) hold (x, z), or null. */
export function airfieldAt(x, z) {
  for (const field of AIRFIELDS) {
    const local = runwayLocal(field, x, z);
    if (Math.abs(local.along) <= field.length / 2 + 110 && Math.abs(local.across) <= field.width / 2 + 80) return field;
  }
  return null;
}

/** The two runway numbers painted at the ends: the one read landing along the heading first. */
export function runwayNumbers(field) {
  const number = (deg) => {
    const n = Math.round((((deg % 360) + 360) % 360) / 10);
    return String(n === 0 ? 36 : n).padStart(2, '0');
  };
  return [number(field.heading), number(field.heading + 180)];
}

export function airfieldById(id) {
  return AIRFIELDS.find((field) => field.id === id);
}

export function villageById(id) {
  return VILLAGES.find((village) => village.id === id);
}
