// Checks every mission's flight path clears the terrain: start to first ring, ring to ring,
// and each ring's whole circle above the ground.
import { MISSIONS, resolveStart } from '../game/src/missions.js';
import { surfaceAt, heightAt } from '../game/src/terrain.js';
import { airfieldById } from '../game/src/places.js';
let problems = 0;
for (const m of MISSIONS) {
  const start = resolveStart(m);
  const sy = start.onGround ? heightAt(start.x, start.z) : start.y;
  console.log(`${m.id}: start (${start.x.toFixed(0)}, ${sy.toFixed(0)}, ${start.z.toFixed(0)}) ground ${heightAt(start.x, start.z).toFixed(0)}`);
  for (const stage of m.stages) {
    if (stage.type !== 'rings') continue;
    let prev = { x: start.x, y: sy + (start.onGround ? 150 : 0), z: start.z };
    stage.rings.forEach((r, i) => {
      let minClear = Infinity, at = null;
      for (let t = 0; t <= 1; t += 0.01) {
        const x = prev.x + (r.x - prev.x) * t, z = prev.z + (r.z - prev.z) * t, y = prev.y + (r.y - prev.y) * t;
        const c = y - surfaceAt(x, z);
        if (c < minClear) { minClear = c; at = [x, z]; }
      }
      let ringLow = Infinity;
      for (let a = 0; a < Math.PI * 2; a += 0.2) ringLow = Math.min(ringLow, r.y + Math.sin(a) * r.radius - surfaceAt(r.x + Math.cos(a) * r.radius, r.z));
      const len = Math.hypot(r.x - prev.x, r.z - prev.z);
      const grade = Math.atan2(r.y - prev.y, len) * 57.3;
      const flag = minClear < 25 || ringLow < 6 || Math.abs(grade) > 12 ? '  <-- CHECK' : '';
      if (flag) problems++;
      console.log(`  ring ${i + 1} y=${r.y.toFixed(0)} leg ${len.toFixed(0)}m grade ${grade.toFixed(1)}° minClear ${minClear.toFixed(0)} at ${at.map(v=>v.toFixed(0))} ringLow ${ringLow.toFixed(0)}${flag}`);
      prev = r;
    });
    const land = m.stages.find((s) => s.type === 'land');
    if (land) { const f = airfieldById(land.field); console.log(`  then land at ${f.id}: dist from last ring ${Math.hypot(f.x - prev.x, f.z - prev.z).toFixed(0)}m`); }
  }
}
console.log('problems', problems);
