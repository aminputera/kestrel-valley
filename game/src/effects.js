// Low-poly particle puffs for everything that should read at a glance: engine smoke from a damaged
// aircraft, a crash's fireball and smoke column, tyre dust on touchdown, lake spray, and the
// coloured smoke rising from supply-drop flares. One instanced mesh, a fixed pool, no allocation
// per frame.
import * as THREE from '../vendor/three.module.min.js';

const POOL = 700;

const KINDS = {
  smoke: { color: 0x6c6c6c, end: 0xb9bcc0, life: 3.2, size: [1.2, 6], rise: 2.5, drag: 1.2, gravity: 0 },
  darkSmoke: { color: 0x3a3a3c, end: 0x9a9da2, life: 7, size: [2, 9], rise: 10, drag: 0.5, gravity: 0 },
  fire: { color: 0xffd04a, end: 0xe2461f, life: 1.2, size: [2, 6], rise: 5, drag: 1.5, gravity: 0 },
  dust: { color: 0xcdb68a, end: 0xe3d6bb, life: 1.6, size: [0.6, 3.5], rise: 0.8, drag: 2.5, gravity: 0 },
  spray: { color: 0xe8f4ff, end: 0xffffff, life: 1.4, size: [1, 2.5], rise: 0, drag: 0.6, gravity: 9.8 },
  debris: { color: 0x3a3a3a, end: 0x222222, life: 2.6, size: [0.5, 0.4], rise: 0, drag: 0.3, gravity: 9.8 },
  flareRed: { color: 0xff3d2e, end: 0xffc2b8, life: 8, size: [3, 17], rise: 7, drag: 0.35, gravity: 0 },
  sparkle: { color: 0xfff2a8, end: 0xffffff, life: 0.8, size: [0.8, 0.1], rise: 0, drag: 2, gravity: 0 },
};

export class Effects {
  constructor(scene) {
    const geometry = new THREE.IcosahedronGeometry(1, 0);
    const material = new THREE.MeshLambertMaterial({ color: 0xffffff, flatShading: true, emissive: 0x222222 });
    this.mesh = new THREE.InstancedMesh(geometry, material, POOL);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.name = 'effects';
    scene.add(this.mesh);
    this.particles = [];
    for (let index = 0; index < POOL; index += 1) {
      this.particles.push({ active: false, position: new THREE.Vector3(), velocity: new THREE.Vector3(), age: 0, life: 1, kind: KINDS.smoke, spin: 0 });
    }
    this.cursor = 0;
    this.matrix = new THREE.Matrix4();
    this.quaternion = new THREE.Quaternion();
    this.scale = new THREE.Vector3();
    this.color = new THREE.Color();
    this.endColor = new THREE.Color();
    this.hidden = new THREE.Matrix4().makeScale(0, 0, 0);
    for (let index = 0; index < POOL; index += 1) {
      this.mesh.setMatrixAt(index, this.hidden);
      this.mesh.setColorAt(index, this.color.setHex(0xffffff));
    }
    this.seed = 1;
  }

  /** Deterministic jitter so screenshot scenes always place puffs the same way. */
  random() {
    this.seed = (this.seed * 16807) % 2147483647;
    return this.seed / 2147483647;
  }

  /** Emits `count` puffs of `kindName` at `position`, carried by `velocity` with `spread` m/s of scatter. */
  emit(kindName, position, velocity, count = 1, spread = 2) {
    const kind = KINDS[kindName];
    for (let n = 0; n < count; n += 1) {
      const p = this.particles[this.cursor];
      this.cursor = (this.cursor + 1) % POOL;
      p.active = true;
      p.kind = kind;
      p.age = 0;
      p.life = kind.life * (0.7 + this.random() * 0.6);
      p.position.copy(position);
      p.position.x += (this.random() - 0.5) * spread * 0.4;
      p.position.z += (this.random() - 0.5) * spread * 0.4;
      p.velocity.set((this.random() - 0.5) * spread, (this.random() - 0.3) * spread + kind.rise, (this.random() - 0.5) * spread);
      if (velocity) p.velocity.add(velocity);
      p.spin = this.random() * Math.PI * 2;
    }
  }

  /** A crash: a fireball, a column of black smoke and scattered debris. */
  explode(position, velocity) {
    this.emit('fire', position, velocity ? velocity.clone().multiplyScalar(0.15) : null, 26, 16);
    this.emit('darkSmoke', position, null, 10, 14);
    this.emit('debris', position, velocity ? velocity.clone().multiplyScalar(0.3) : null, 30, 22);
  }

  clear() {
    for (const p of this.particles) p.active = false;
  }

  update(dt) {
    for (let index = 0; index < POOL; index += 1) {
      const p = this.particles[index];
      if (!p.active) {
        this.mesh.setMatrixAt(index, this.hidden);
        continue;
      }
      p.age += dt;
      if (p.age >= p.life) {
        p.active = false;
        this.mesh.setMatrixAt(index, this.hidden);
        continue;
      }
      const k = p.kind;
      p.velocity.y -= k.gravity * dt;
      p.velocity.multiplyScalar(Math.exp(-k.drag * dt));
      p.position.addScaledVector(p.velocity, dt);
      const t = p.age / p.life;
      const grow = k.size[0] + (k.size[1] - k.size[0]) * Math.sqrt(t);
      const size = grow * (t > 0.75 ? (1 - t) / 0.25 : 1);
      this.quaternion.setFromAxisAngle(this.scale.set(0.3, 1, 0.2).normalize(), p.spin + t * 2);
      this.scale.set(size, size, size);
      this.matrix.compose(p.position, this.quaternion, this.scale);
      this.mesh.setMatrixAt(index, this.matrix);
      this.color.setHex(k.color).lerp(this.endColor.setHex(k.end), t);
      this.mesh.setColorAt(index, this.color);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }
}
