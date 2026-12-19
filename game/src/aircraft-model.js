// The Kestrel KV-2 as a built object: a lathed fuselage, a strut-braced high wing, tail feathers,
// tricycle gear with wheel spats, a spinning propeller and nav lights. Its control surfaces move
// with the pilot's inputs, its flaps with the flap lever, its propeller with the engine.
// Local axes: nose toward -Z, up +Y, right wing +X.
import * as THREE from '../vendor/three.module.min.js';

const CREAM = 0xf0e7d2;
const RED = 0xc8392b;
const NAVY = 0x1f3550;
const METAL = 0x5c6168;
const TYRE = 0x1c1c1e;

function material(color, extra = {}) {
  return new THREE.MeshLambertMaterial({ color, flatShading: true, ...extra });
}

/** A thin round strut from point a to point b. */
function strut(a, b, radius, mat) {
  const from = new THREE.Vector3(...a);
  const to = new THREE.Vector3(...b);
  const length = from.distanceTo(to);
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, length, 6), mat);
  mesh.position.copy(from).add(to).multiplyScalar(0.5);
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), to.clone().sub(from).normalize());
  return mesh;
}

/** The fuselage, lathed from a side profile (radius, station) then turned to run nose-forward. */
function buildFuselage(color) {
  const profile = [
    [0.0, -4.7], [0.12, -4.6], [0.28, -4.1], [0.44, -3.0], [0.6, -1.7], [0.72, -0.5],
    [0.76, 0.6], [0.74, 1.7], [0.7, 2.4], [0.0, 2.42],
  ].map(([r, y]) => new THREE.Vector2(r, y));
  const geometry = new THREE.LatheGeometry(profile, 12);
  geometry.rotateX(-Math.PI / 2);
  geometry.scale(0.92, 1.08, 1);
  return new THREE.Mesh(geometry, material(color));
}

/** A registration decal for one side of the tail cone. */
function buildRegistration(side) {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 64;
  const g = canvas.getContext('2d');
  g.fillStyle = '#1f3550';
  g.font = 'bold 48px sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText('KV-2 · 07', 128, 34);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const mesh = new THREE.Mesh(
    new THREE.PlaneGeometry(1.9, 0.48),
    new THREE.MeshLambertMaterial({ map: texture, transparent: true, polygonOffset: true, polygonOffsetFactor: -1 }),
  );
  mesh.position.set(side * 0.53, 0.05, 1.75);
  mesh.rotation.y = side * (Math.PI / 2) - side * 0.085;
  return mesh;
}

/** A wheel with its spat. */
function buildWheel(radius, mat, spatMat) {
  const group = new THREE.Group();
  const tyreGeometry = new THREE.CylinderGeometry(radius, radius, 0.18, 12);
  tyreGeometry.rotateZ(Math.PI / 2);
  const tyre = new THREE.Mesh(tyreGeometry, mat);
  const spat = new THREE.Mesh(new THREE.SphereGeometry(1, 10, 6), spatMat);
  spat.scale.set(0.16, radius * 1.05, radius * 1.9);
  spat.position.y = radius * 0.25;
  group.add(tyre, spat);
  group.userData.tyre = tyre;
  return group;
}

/** A small glowing light. */
function navLight(color, x, y, z) {
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(0.11, 8, 6), new THREE.MeshBasicMaterial({ color }));
  mesh.position.set(x, y, z);
  return mesh;
}

export class AircraftModel {
  /** `livery` picks the body and accent colours: the player's KV-2 is cream and red. */
  constructor(livery = {}) {
    const body = livery.body ?? CREAM;
    const accent = livery.accent ?? RED;
    this.root = new THREE.Group();
    this.root.name = 'kestrel-kv2';
    const cream = material(body);
    const red = material(accent);
    const navy = material(NAVY);
    const metal = material(METAL);
    const tyre = material(TYRE);
    const glass = new THREE.MeshPhongMaterial({ color: 0x223a52, specular: 0xbfd7ee, shininess: 120, flatShading: true });

    this.root.add(buildFuselage(body));

    // Engine cowling, spinner and propeller.
    const cowlGeometry = new THREE.CylinderGeometry(0.62, 0.74, 1.15, 12);
    cowlGeometry.rotateX(Math.PI / 2);
    const cowl = new THREE.Mesh(cowlGeometry, red);
    cowl.position.set(0, 0.02, -2.95);
    const spinnerGeometry = new THREE.ConeGeometry(0.25, 0.6, 10);
    spinnerGeometry.rotateX(-Math.PI / 2);
    const spinner = new THREE.Mesh(spinnerGeometry, material(0xe8e8e8));
    spinner.position.set(0, 0.02, -3.78);
    this.propeller = new THREE.Group();
    this.propeller.position.set(0, 0.02, -3.62);
    const blade = new THREE.BoxGeometry(0.17, 1.95, 0.05);
    const bladeA = new THREE.Mesh(blade, material(0x2a2a2a));
    bladeA.rotation.y = 0.25;
    const bladeB = bladeA.clone();
    bladeB.rotation.z = Math.PI / 2;
    this.propeller.add(bladeA, bladeB);
    this.propDisc = new THREE.Mesh(
      new THREE.CircleGeometry(1.0, 24),
      new THREE.MeshBasicMaterial({ color: 0x444444, transparent: true, opacity: 0.0, depthWrite: false, side: THREE.DoubleSide }),
    );
    this.propDisc.position.set(0, 0.02, -3.6);
    this.root.add(cowl, spinner, this.propeller, this.propDisc);

    // Cabin glazing and the navy cheat-line.
    const cabin = new THREE.Mesh(new THREE.BoxGeometry(1.42, 0.5, 1.9), glass);
    cabin.position.set(0, 0.48, -1.0);
    const windshieldGeometry = new THREE.BoxGeometry(1.2, 0.55, 0.7);
    const windshield = new THREE.Mesh(windshieldGeometry, glass);
    windshield.position.set(0, 0.5, -2.0);
    windshield.rotation.x = -0.55;
    const stripeL = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.16, 5.6), navy);
    stripeL.position.set(-0.71, -0.05, -0.3);
    const stripeR = stripeL.clone();
    stripeR.position.x = 0.71;
    this.root.add(cabin, windshield, stripeL, stripeR, buildRegistration(-1), buildRegistration(1));

    // The high wing, red tips, struts, ailerons and flaps.
    const wing = new THREE.Mesh(new THREE.BoxGeometry(10.2, 0.17, 1.55), cream);
    wing.position.set(0, 0.86, -0.5);
    const tipGeometry = new THREE.BoxGeometry(0.45, 0.19, 1.45);
    const tipL = new THREE.Mesh(tipGeometry, red);
    tipL.position.set(-5.3, 0.86, -0.48);
    const tipR = tipL.clone();
    tipR.position.x = 5.3;
    this.root.add(wing, tipL, tipR);
    for (const side of [-1, 1]) {
      this.root.add(strut([side * 0.62, -0.35, -0.4], [side * 2.9, 0.78, -0.45], 0.05, metal));
      this.root.add(strut([side * 0.62, -0.35, -0.2], [side * 2.9, 0.78, -0.05], 0.05, metal));
    }
    const hingeZ = -0.5 + 0.775;
    const surface = (x, width, mat) => {
      const pivot = new THREE.Group();
      pivot.position.set(x, 0.84, hingeZ);
      const panel = new THREE.Mesh(new THREE.BoxGeometry(width, 0.09, 0.42), mat);
      panel.position.z = 0.21;
      pivot.add(panel);
      this.root.add(pivot);
      return pivot;
    };
    this.aileronL = surface(-3.85, 2.3, cream);
    this.aileronR = surface(3.85, 2.3, cream);
    this.flapL = surface(-1.75, 1.9, cream);
    this.flapR = surface(1.75, 1.9, cream);

    // Tail: stabiliser and elevator, fin and rudder.
    const stabiliser = new THREE.Mesh(new THREE.BoxGeometry(3.9, 0.09, 0.85), cream);
    stabiliser.position.set(0, 0.15, 3.85);
    this.elevator = new THREE.Group();
    this.elevator.position.set(0, 0.15, 4.28);
    const elevatorPanel = new THREE.Mesh(new THREE.BoxGeometry(3.7, 0.08, 0.45), red);
    elevatorPanel.position.z = 0.22;
    this.elevator.add(elevatorPanel);
    const finShape = new THREE.Shape();
    finShape.moveTo(3.0, 0.35);
    finShape.lineTo(4.45, 0.35);
    finShape.lineTo(4.45, 2.0);
    finShape.lineTo(4.0, 2.0);
    finShape.closePath();
    const finGeometry = new THREE.ExtrudeGeometry(finShape, { depth: 0.1, bevelEnabled: false });
    finGeometry.translate(0, 0, -0.05);
    finGeometry.rotateY(-Math.PI / 2);
    const fin = new THREE.Mesh(finGeometry, red);
    this.rudder = new THREE.Group();
    this.rudder.position.set(0, 0, 4.45);
    const rudderPanel = new THREE.Mesh(new THREE.BoxGeometry(0.08, 1.6, 0.42), red);
    rudderPanel.position.set(0, 1.2, 0.21);
    this.rudder.add(rudderPanel);
    this.root.add(stabiliser, this.elevator, fin, this.rudder);

    // Tricycle gear.
    const spatMat = material(body);
    this.wheels = [];
    for (const side of [-1, 1]) {
      this.root.add(strut([side * 0.45, -0.6, 0.15], [side * 1.25, -1.05, 0.15], 0.06, metal));
      const wheel = buildWheel(0.3, tyre, spatMat);
      wheel.position.set(side * 1.25, -1.05, 0.15);
      this.root.add(wheel);
      this.wheels.push(wheel);
    }
    this.root.add(strut([0, -0.55, -2.35], [0, -1.08, -2.35], 0.06, metal));
    const noseWheel = buildWheel(0.27, tyre, spatMat);
    noseWheel.position.set(0, -1.08, -2.35);
    this.root.add(noseWheel);
    this.wheels.push(noseWheel);

    // Nav lights: red left, green right, white tail strobe and a red beacon on the fin.
    this.root.add(navLight(0xff2a2a, -5.55, 0.86, -0.45));
    this.root.add(navLight(0x2aff5a, 5.55, 0.86, -0.45));
    this.strobe = navLight(0xffffff, 0, 2.05, 4.42);
    this.beacon = navLight(0xff3020, 0, -0.78, -0.6);
    this.root.add(this.strobe, this.beacon);

    // The cockpit, shown only from the pilot's seat (eye at 0, 0.72, -0.6): the glareshield along
    // the bottom of the windshield, the cabin roof under the wing root, the windshield posts, the
    // door sills. The 2D instrument panel sits just below the glareshield.
    this.cockpit = new THREE.Group();
    const trim = material(0xcfc6b0);
    const glareshield = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.5, 0.25), material(0x1a1e22));
    glareshield.position.set(0, 0.186, -1.55);
    const lip = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.035, 0.27), material(0x2c3238));
    lip.position.set(0, 0.44, -1.55);
    const roof = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.3, 1.6), material(0x8c8577));
    roof.position.set(0, 1.26, -0.6);
    this.cockpit.add(glareshield, lip, roof);
    for (const side of [-1, 1]) {
      this.cockpit.add(strut([side * 0.66, 0.44, -1.55], [side * 0.58, 1.12, -1.35], 0.035, trim));
      const sill = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.12, 1.3), trim);
      sill.position.set(side * 0.74, 0.47, -0.95);
      this.cockpit.add(sill);
    }
    this.cockpit.visible = false;
    this.root.add(this.cockpit);
    /** Seen from the seat only the propeller and spinner stay; the rest of the airframe hides. */
    this.seatView = new Set([this.cockpit, this.propeller, this.propDisc, spinner]);

    this.root.traverse((child) => {
      if (child.isMesh) child.castShadow = true;
    });
    this.propDisc.castShadow = false;
    this.cockpit.traverse((child) => {
      child.castShadow = false;
    });
    this.inside = false;
    this.clock = 0;
  }

  /** Shows the cockpit for the pilot's-eye camera and hides the airframe around it, or the reverse. */
  setCockpitView(inside) {
    if (this.inside === inside) return;
    this.inside = inside;
    for (const child of this.root.children) {
      if (child === this.cockpit) child.visible = inside;
      else if (!this.seatView.has(child)) child.visible = !inside;
    }
  }

  /** Moves the control surfaces, flaps, propeller and lights to match the aircraft's state. */
  animate(aircraft, controls, dt) {
    this.clock += dt;
    this.aileronL.rotation.x = controls.roll * 0.35;
    this.aileronR.rotation.x = -controls.roll * 0.35;
    this.elevator.rotation.x = -controls.pitch * 0.4;
    this.rudder.rotation.y = controls.yaw * 0.4;
    const flap = aircraft.flapPosition * 0.28;
    this.flapL.rotation.x = flap;
    this.flapR.rotation.x = flap;
    const spin = aircraft.rpm / 60 * Math.PI * 2;
    this.propeller.rotation.z += spin * dt * 0.35;
    const fast = Math.min(1, Math.max(0, (aircraft.rpm - 500) / 1400));
    this.propDisc.material.opacity = fast * (this.inside ? 0.07 : 0.28);
    for (const blade of this.propeller.children) blade.visible = fast < 0.85;
    const roll = aircraft.groundSpeed / 0.3;
    for (const wheel of this.wheels) wheel.userData.tyre.rotation.x -= roll * dt;
    this.strobe.visible = !this.inside && (this.clock % 1.2) < 0.08;
    this.beacon.visible = !this.inside && (this.clock % 1.0) < 0.5;
  }
}
