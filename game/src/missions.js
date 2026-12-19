// The sorties. Each mission is a start, a wind, a fuel load and a list of stages (take off, fly
// through rings, fly to a field, drop supplies, land and stop), scored on rings, drop accuracy,
// landing quality, time, fuel left and the airframe's condition. MissionRun plays one.
import * as THREE from '../vendor/three.module.min.js';
import { airfieldById, runwayAt, runwayWorld, villageById } from './places.js';
import { surfaceAt } from './terrain.js';
import { Crate, DropZone, RingMarker } from './markers.js';

/** A ring course from waypoints (x, z, height above the ground or lake). */
function course(points, radius = 24) {
  return points.map(([x, z, agl]) => ({ x, z, y: surfaceAt(x, z) + agl, radius }));
}

export const MISSIONS = [
  {
    id: 'first-light',
    title: 'First Light Circuit',
    tagline: 'Thread 13 rings down the valley, then land at Kestrel Field.',
    brief: 'A dawn proving flight. Low over the runway, across Mirror Lake, up the Stonegate valley, back past Fernhollow and down to land. Clip a ring and you take damage; miss one and you turn back for it.',
    start: { x: 0, y: 235, z: 2500, heading: 0, speed: 48, throttle: 0.7, fuel: 0.9 },
    wind: { from: 200, speed: 3, gust: 1 },
    timeLimit: 540,
    parTime: 330,
    stars: [1800, 2400, 2900],
    stages: [
      {
        type: 'rings',
        label: 'Fly through the rings',
        rings: course([
          [0, 1800, 85], [0, 820, 32], [-90, -170, 50], [-420, -1000, 40], [-1100, -1700, 45],
          [-1650, -2550, 70], [-950, -3450, 120], [480, -3350, 125], [1500, -2350, 105],
          [1850, -1050, 85], [1750, -250, 70], [950, 420, 70], [0, 2100, 75],
        ]),
      },
      { type: 'land', field: 'kestrel', label: 'Land at Kestrel Field and stop' },
    ],
  },
  {
    id: 'mail-run',
    title: 'Mail to Pinecrest',
    tagline: 'Take off with a light fuel load and land on the mountain strip.',
    brief: 'The Pinecrest Strip sits on a mesa 300 m up, its runway short and its approach over a cliff. Fuel is tight: climb steadily, cruise at part throttle, and land into the south-west wind.',
    start: { field: 'kestrel', along: -440, heading: 0, speed: 0, onGround: true, throttle: 0, fuel: 0.45, flaps: 1 },
    wind: { from: 240, speed: 6, gust: 2 },
    timeLimit: 600,
    parTime: 200,
    stars: [1200, 1500, 1750],
    stages: [
      { type: 'takeoff', label: 'Take off from Kestrel Field' },
      { type: 'flyTo', field: 'pinecrest', radius: 1300, label: 'Fly to Pinecrest Strip' },
      { type: 'land', field: 'pinecrest', label: 'Land on Pinecrest Strip and stop' },
    ],
  },
  {
    id: 'supply-drop',
    title: 'Valley Supply Drop',
    tagline: 'Parachute crates onto three villages, then come home.',
    brief: 'Millbrook, Stonegate and Fernhollow have lit red flares. Release with Space or a left click; the crate falls clear, then drifts down under its chute, so release short of the bullseye. Five crates aboard.',
    start: { x: 300, y: 180, z: 1900, heading: 300, speed: 45, throttle: 0.7, fuel: 0.75 },
    wind: { from: 300, speed: 4, gust: 1.5 },
    timeLimit: 720,
    parTime: 330,
    stars: [2000, 2600, 3000],
    stages: [
      { type: 'drops', zones: ['millbrook', 'stonegate', 'fernhollow'], crates: 5, label: 'Drop supplies on the flares' },
      { type: 'land', field: 'kestrel', label: 'Return to Kestrel Field and land' },
    ],
  },
  {
    id: 'ridge-runner',
    title: 'Ridge Runner',
    tagline: 'Leave the mesa in a gusty north-westerly and race the ridges home.',
    brief: 'Take off from Pinecrest Strip toward the valley, then six rings through the northern ridges with the wind gusting off the peaks. Watch your speed in the climbs and land at Kestrel Field.',
    start: { field: 'pinecrest', along: 320, heading: 240, speed: 0, onGround: true, throttle: 0, fuel: 0.6, flaps: 1 },
    wind: { from: 310, speed: 8, gust: 4 },
    timeLimit: 600,
    parTime: 300,
    stars: [1500, 1900, 2200],
    stages: [
      { type: 'takeoff', label: 'Take off from Pinecrest Strip' },
      {
        type: 'rings',
        label: 'Run the ridge rings',
        rings: course([
          [1500, -3050, 90], [400, -3700, 110], [-900, -3650, 120], [-1700, -2700, 80],
          [-1350, -1500, 60], [-500, -400, 70],
        ], 22),
      },
      { type: 'land', field: 'kestrel', label: 'Land at Kestrel Field and stop' },
    ],
  },
  {
    id: 'free',
    title: 'Free Flight',
    tagline: 'A full tank and the whole valley. Land anywhere flat.',
    brief: 'No clock, no score. Practise take-offs and landings at both fields, chase the clouds, or fly the lake at wave-top height. Land and stop on a runway with the throttle closed to refuel.',
    start: { field: 'kestrel', along: -440, heading: 0, speed: 0, onGround: true, throttle: 0, fuel: 1, flaps: 1 },
    wind: { from: 220, speed: 2, gust: 0.5 },
    free: true,
    stars: [0, 0, 0],
    stages: [],
  },
];

export function missionById(id) {
  return MISSIONS.find((mission) => mission.id === id);
}

/** A mission's start with a runway start (`field`, `along`) resolved to world x and z. */
export function resolveStart(def) {
  const start = { ...def.start };
  if (start.field) {
    const at = runwayWorld(airfieldById(start.field), start.along ?? 0, 0);
    start.x = at.x;
    start.z = at.z;
  }
  return start;
}

/** Wind as a vector (the way the air moves), from a mission's wind spec and time. */
export function windVector(spec, time, out) {
  const from = (spec.from * Math.PI) / 180;
  const gust = spec.gust * (Math.sin(time * 0.7) * 0.6 + Math.sin(time * 1.9 + 1.3) * 0.4);
  const speed = Math.max(0, spec.speed + gust);
  return out.set(-Math.sin(from) * speed, 0, Math.cos(from) * speed);
}

const LANDING_POINTS = { Butter: 600, Smooth: 450, Firm: 250, Hard: 60 };

/** One play of a mission: its stages, markers, score and messages. */
export class MissionRun {
  constructor(def, scene, effects, sound, toast) {
    this.def = def;
    this.scene = scene;
    this.effects = effects;
    this.sound = sound;
    this.toast = toast;
    this.group = new THREE.Group();
    this.group.name = 'mission';
    scene.add(this.group);
    this.stageIndex = 0;
    this.time = 0;
    this.status = 'active';
    this.failReason = '';
    this.score = 0;
    this.log = [];
    this.stats = { ringsPassed: 0, ringsClipped: 0, ringsTotal: 0, drops: [], landing: null };
    this.rings = [];
    this.zones = [];
    this.crates = [];
    this.cratesLeft = 0;
    this.flareClock = 0;
    // Each run works on its own copy of the stages, so a restart starts clean.
    this.stages = def.stages.map((stage) => ({ ...stage }));
    for (const stage of this.stages) {
      if (stage.type === 'rings') {
        stage.markers = stage.rings.map((ring, index) => {
          const prev = index === 0 ? null : stage.rings[index - 1];
          const next = stage.rings[index + 1];
          const a = new THREE.Vector3(prev ? prev.x : ring.x, prev ? prev.y : ring.y, prev ? prev.z : ring.z + 1);
          const b = new THREE.Vector3(next ? next.x : ring.x, next ? next.y : ring.y, next ? next.z : ring.z);
          const here = new THREE.Vector3(ring.x, ring.y, ring.z);
          const into = here.clone().sub(a);
          const out = b.clone().sub(here);
          if (into.lengthSq() < 1) into.copy(out);
          if (out.lengthSq() < 1) out.copy(into);
          const normal = into.normalize().add(out.normalize()).setY(0).normalize();
          const marker = new RingMarker(here, normal, ring.radius);
          this.group.add(marker.group);
          return marker;
        });
        this.stats.ringsTotal += stage.rings.length;
        stage.next = 0;
      }
      if (stage.type === 'drops') {
        stage.zoneObjects = stage.zones.map((id) => {
          const village = villageById(id);
          const zone = new DropZone(village.x, village.z, 18);
          zone.name = village.name;
          this.group.add(zone.group);
          this.zones.push(zone);
          return zone;
        });
      }
    }
    this.refreshMarkers();
  }

  get stage() {
    return this.stages[this.stageIndex] ?? null;
  }

  /** The current objective's words, for the HUD. */
  objective() {
    const stage = this.stage;
    if (this.def.free) return 'Free flight · land and stop on a runway to refuel';
    if (!stage) return 'Mission complete';
    if (stage.type === 'rings') return `${stage.label} · ${stage.next + 1} of ${stage.rings.length}`;
    if (stage.type === 'drops') {
      const left = stage.zoneObjects.filter((zone) => !zone.done).length;
      return `${stage.label} · ${left} left · ${this.cratesLeft} crates`;
    }
    return stage.label;
  }

  /** Where the HUD's arrow points: { x, y, z, label } or null. */
  target(aircraft) {
    const stage = this.stage;
    if (!stage || this.status !== 'active') return null;
    if (stage.type === 'rings') {
      const ring = stage.rings[stage.next];
      return { x: ring.x, y: ring.y, z: ring.z, label: `RING ${stage.next + 1}` };
    }
    if (stage.type === 'flyTo' || stage.type === 'land') {
      const field = airfieldById(stage.field);
      return { x: field.x, y: field.elevation, z: field.z, label: field.name.toUpperCase() };
    }
    if (stage.type === 'drops') {
      let best = null;
      for (const zone of stage.zoneObjects) {
        if (zone.done) continue;
        const d = Math.hypot(zone.x - aircraft.position.x, zone.z - aircraft.position.z);
        if (!best || d < best.d) best = { d, zone };
      }
      if (best) return { x: best.zone.x, y: best.zone.ground, z: best.zone.z, label: best.zone.name.toUpperCase() };
    }
    return null;
  }

  /** Ring colours, the beacon and the crate count for the current stage. */
  refreshMarkers() {
    for (const stage of this.stages) {
      if (stage.type !== 'rings') continue;
      const active = stage === this.stage;
      stage.markers.forEach((marker, index) => {
        if (index < stage.next) marker.setState(stage.passed?.[index] === false ? 'gone' : 'done');
        else if (active && index === stage.next) marker.setState('next', this.time);
        else marker.setState('later');
      });
    }
    const stage = this.stage;
    if (stage && stage.type === 'drops' && this.cratesLeft === 0 && !stage.started) {
      stage.started = true;
      this.cratesLeft = stage.crates;
    }
  }

  addScore(points, why) {
    this.score += points;
    this.log.push({ points, why });
  }

  advance() {
    this.stageIndex += 1;
    if (this.stageIndex >= this.stages.length) {
      this.complete();
      return;
    }
    this.refreshMarkers();
    this.toast(this.stage.label, 'info');
  }

  complete() {
    if (this.status !== 'active') return;
    this.status = 'complete';
    this.addScore(500, 'Mission complete');
  }

  fail(reason) {
    if (this.status !== 'active') return;
    this.status = 'failed';
    this.failReason = reason;
  }

  /** Final bonuses, once a mission is complete. */
  finalise(aircraft) {
    if (this.status !== 'complete' || this.finalised) return;
    this.finalised = true;
    if (this.def.parTime) this.addScore(Math.max(0, Math.round((this.def.parTime - this.time) * 5)), 'Time bonus');
    this.addScore(Math.round(aircraft.fuel * 300), 'Fuel remaining');
    this.addScore(Math.round((1 - aircraft.damage) * 400), 'Airframe condition');
  }

  stars() {
    const [one, two, three] = this.def.stars;
    if (this.status !== 'complete') return 0;
    return this.score >= three ? 3 : this.score >= two ? 2 : this.score >= one ? 1 : 0;
  }

  /** Releases a crate if the stage allows; returns true when one fell. */
  drop(aircraft) {
    const stage = this.stage;
    if (!stage || stage.type !== 'drops' || this.cratesLeft <= 0 || aircraft.onGround) return false;
    this.cratesLeft -= 1;
    const at = aircraft.position.clone().addScaledVector(aircraft.up, -1.6);
    const crate = new Crate(at, aircraft.velocity);
    this.crates.push(crate);
    this.group.add(crate.group);
    this.sound.drop();
    return true;
  }

  /** Where a crate released now would land, by running its fall ahead of time. */
  predictImpact(aircraft, wind) {
    const crate = new Crate(aircraft.position.clone().addScaledVector(aircraft.up, -1.6), aircraft.velocity);
    for (let step = 0; step < 900 && !crate.landed; step += 1) crate.update(1 / 30, wind, surfaceAt);
    return crate.position;
  }

  /** Scores a landed crate against the nearest unfinished drop zone. */
  scoreCrate(crate, stage) {
    let best = null;
    for (const zone of stage.zoneObjects) {
      if (zone.done) continue;
      const d = Math.hypot(zone.x - crate.position.x, zone.z - crate.position.z);
      if (!best || d < best.d) best = { d, zone };
    }
    this.effects.emit('dust', crate.position, null, 8, 3);
    if (!best || best.d > 160) {
      this.toast('Crate lost in the hills', 'bad');
      this.stats.drops.push({ zone: null, distance: null });
      this.sound.hit(false);
      return;
    }
    best.zone.done = true;
    const d = best.d;
    const [label, points] = d < 12 ? ['Bullseye!', 500] : d < 30 ? ['On target', 320] : d < 60 ? ['Close', 160] : ['Wide', 60];
    this.addScore(points, `${best.zone.name} drop`);
    this.stats.drops.push({ zone: best.zone.name, distance: d });
    this.toast(`${best.zone.name}: ${label} ${Math.round(d)} m  +${points}`, points >= 320 ? 'good' : 'info');
    this.sound.hit(points >= 160);
  }

  /** Advances the mission by `dt`; `events` are the aircraft's events from this step. */
  update(dt, aircraft, events, wind) {
    if (this.status !== 'active') return;
    this.time += dt;
    const stage = this.stage;

    for (const event of events) {
      if (event.type === 'touchdown') {
        const field = event.runway ? airfieldById(event.runway) : null;
        const where = field ? field.name : 'grass';
        this.toast(`Touchdown ${event.sink.toFixed(1)} m/s · ${event.grade.label} · ${where}`, event.grade.stars >= 3 ? 'good' : event.grade.stars === 2 ? 'info' : 'bad');
        this.sound.touchdown(event.sink);
        if (stage && stage.type === 'land' && event.runway === stage.field) stage.touchdown = event;
      }
      if (event.type === 'engineOut') this.toast('Engine out: fuel exhausted. Glide to a field!', 'bad');
    }

    if (this.def.timeLimit && this.time > this.def.timeLimit) {
      this.fail('Out of time');
      return;
    }
    if (!stage) return;

    if (stage.type === 'takeoff' && !aircraft.onGround && aircraft.agl > 15) {
      this.toast('Airborne', 'good');
      this.advance();
    } else if (stage.type === 'rings') {
      this.updateRings(stage, aircraft);
    } else if (stage.type === 'flyTo') {
      const field = airfieldById(stage.field);
      if (Math.hypot(field.x - aircraft.position.x, field.z - aircraft.position.z) < stage.radius) this.advance();
    } else if (stage.type === 'land') {
      const field = airfieldById(stage.field);
      const on = aircraft.onGround && runwayAt(aircraft.position.x, aircraft.position.z) === field;
      if (!aircraft.onGround) stage.touchdown = null;
      if (on && stage.touchdown && aircraft.groundSpeed < 0.6) {
        const grade = stage.touchdown.grade.label;
        this.stats.landing = { sink: stage.touchdown.sink, grade, field: field.name };
        this.addScore(LANDING_POINTS[grade] ?? 0, `${grade} landing`);
        this.advance();
      }
    } else if (stage.type === 'drops') {
      this.updateDrops(dt, stage, wind);
    }

    if (this.stage && this.stage.type === 'rings') {
      const ring = this.stage.markers[this.stage.next];
      if (ring) ring.setState('next', this.time);
    }

    if (aircraft.fuel <= 0 && aircraft.onGround && aircraft.groundSpeed < 1 && !runwayAt(aircraft.position.x, aircraft.position.z)) {
      this.fail('Out of fuel: landed in a field, mission over');
    }
  }

  updateRings(stage, aircraft) {
    const ring = stage.rings[stage.next];
    const marker = stage.markers[stage.next];
    const rel = aircraft.position.clone().sub(marker.position);
    const side = rel.dot(marker.normal);
    if (stage.lastSide !== undefined && stage.lastSide < 0 && side >= 0) {
      // Crossed the ring's plane this step: how far from its centre?
      const offset = rel.addScaledVector(marker.normal, -side).length();
      if (offset < ring.radius - 1.6) {
        this.stats.ringsPassed += 1;
        this.addScore(100, `Ring ${stage.next + 1}`);
        this.toast(`Ring ${stage.next + 1}  +100`, 'good');
        this.effects.emit('sparkle', marker.position, null, 18, 14);
        this.sound.ring();
        this.passRing(stage, true);
      } else if (offset < ring.radius + 6) {
        this.stats.ringsPassed += 1;
        this.stats.ringsClipped += 1;
        aircraft.damage = Math.min(1, aircraft.damage + 0.18);
        this.addScore(40, `Ring ${stage.next + 1} (clipped)`);
        this.toast(`Clipped ring ${stage.next + 1}!  +40  damage`, 'bad');
        this.sound.clip();
        this.passRing(stage, true);
      }
    }
    stage.lastSide = stage.next < stage.rings.length ? aircraft.position.clone().sub(stage.markers[stage.next].position).dot(stage.markers[stage.next].normal) : 0;
  }

  passRing(stage, passed) {
    stage.passed = stage.passed ?? [];
    stage.passed[stage.next] = passed;
    stage.next += 1;
    stage.lastSide = undefined;
    if (stage.next >= stage.rings.length) this.advance();
    else this.refreshMarkers();
  }

  updateDrops(dt, stage, wind) {
    this.flareClock += dt;
    if (this.flareClock > 0.25) {
      this.flareClock = 0;
      for (const zone of stage.zoneObjects) if (!zone.done) this.effects.emit('flareRed', zone.smokeAt, wind, 1, 1.5);
    }
    for (const crate of this.crates) {
      if (crate.update(dt, wind, surfaceAt)) this.scoreCrate(crate, stage);
    }
    const falling = this.crates.some((crate) => !crate.landed);
    const left = stage.zoneObjects.filter((zone) => !zone.done).length;
    if (!falling && (left === 0 || this.cratesLeft === 0)) {
      if (left > 0) this.toast(`Out of crates: ${left} village${left > 1 ? 's' : ''} missed`, 'bad');
      this.advance();
    }
  }

  dispose() {
    this.scene.remove(this.group);
  }
}

