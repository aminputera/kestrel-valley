// The game itself: builds the world once, then runs the loop. It steps the flight model at a fixed
// rate, feeds its events to the mission, the effects and the sound, moves the camera, draws the
// 3D view and the HUD, and moves between the mission board, flying, pause and the debrief.
import * as THREE from '../vendor/three.module.min.js';
import { COLORS, STEP, WORLD } from './config.js';
import { Aircraft } from './flight-model.js';
import { AircraftModel } from './aircraft-model.js';
import { buildAirfields, updatePapis } from './airfield.js';
import { CameraRig } from './camera-rig.js';
import { Colliders } from './colliders.js';
import { Effects } from './effects.js';
import { Hud } from './hud.js';
import { Input } from './input.js';
import { MISSIONS, MissionRun, missionById, resolveStart, windVector } from './missions.js';
import { buildBeacon } from './markers.js';
import { airfieldAt, airfieldById, runwayAt } from './places.js';
import { buildClouds, buildForests, buildLights, buildRoads, buildSky, buildVillages, SUN_DIRECTION } from './scenery.js';
import { SoundBoard } from './audio.js';
import { buildTerrainMesh, buildWater } from './terrain-mesh.js';
import { heightAt, normalAt } from './terrain.js';

export class Game {
  constructor({ canvas, hudCanvas, menu }) {
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.Fog(COLORS.fog, 1800, 9000);
    this.camera = new THREE.PerspectiveCamera(62, 16 / 9, 0.3, 14000);

    // The world.
    this.sky = buildSky();
    this.scene.add(this.sky);
    const lights = buildLights();
    this.sun = lights.sun;
    this.scene.add(lights.hemi, this.sun, this.sun.target);
    this.scene.add(buildTerrainMesh(), buildWater(), buildRoads());
    this.colliders = new Colliders();
    const airfields = buildAirfields();
    this.scene.add(airfields.group);
    for (const obstacle of airfields.obstacles) this.colliders.add({ ...obstacle, kind: 'building' });
    this.windsocks = airfields.windsocks;
    this.papis = airfields.papis;
    this.scene.add(buildForests(this.colliders), buildVillages(this.colliders), buildClouds());
    this.beacon = buildBeacon();
    this.scene.add(this.beacon);

    // The aircraft and everything around it.
    this.aircraft = new Aircraft();
    this.model = new AircraftModel();
    this.scene.add(this.model.root);
    this.effects = new Effects(this.scene);
    this.sound = new SoundBoard();
    this.input = new Input(canvas);
    this.input.onPointerLost = () => this.pause();
    this.rig = new CameraRig(this.camera);
    this.hud = new Hud(hudCanvas);
    this.menu = menu;
    this.world = { heightAt, normalAt, runwayAt, airfieldAt, colliders: this.colliders, wind: new THREE.Vector3() };
    this.controls = { pitch: 0, roll: 0, yaw: 0, throttle: 0.7, flaps: 0, brakes: false };

    this.state = 'menu';
    this.mission = null;
    this.missionId = MISSIONS[0].id;
    this.accumulator = 0;
    this.endTimer = 0;
    this.smokeClock = 0;
    this.attractAngle = 0;
    this.lastTime = 0;
    this.edge = false;
    this.resize();
    window.addEventListener('resize', () => this.resize());
  }

  resize() {
    const width = window.innerWidth;
    const height = window.innerHeight;
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.hud.resize();
  }

  // ---- states --------------------------------------------------------------------------------

  showBoard() {
    this.state = 'menu';
    this.disposeMission();
    this.input.releasePointer();
    this.rig.setMode('orbit');
    this.menu.showTitle();
  }

  disposeMission() {
    if (this.mission) this.mission.dispose();
    this.mission = null;
    this.beacon.visible = false;
  }

  /** Starts (or restarts) a mission by id. */
  start(id) {
    this.sound.start();
    this.disposeMission();
    this.missionId = id;
    const def = missionById(id);
    const start = resolveStart(def);
    this.aircraft.reset(start, this.world);
    this.input.resetFor(start);
    this.effects.clear();
    this.hud.toasts.length = 0;
    this.mission = new MissionRun(def, this.scene, this.effects, this.sound, (text, kind) => this.hud.toast(text, kind));
    windVector(def.wind, 0, this.world.wind);
    this.state = 'flying';
    this.endTimer = 0;
    this.accumulator = 0;
    if (this.rig.mode !== 'cockpit') this.rig.setMode('chase');
    this.rig.snap();
    this.menu.hideAll();
    this.hud.toast(this.mission.objective(), 'info');
    if (!this.hinted) {
      this.hinted = true;
      this.hud.toast('W/S pitch · A/D roll · R/F throttle · V flaps · C view · H help', 'info');
    }
    this.input.capturePointer();
  }

  pause() {
    if (this.state !== 'flying') return;
    this.state = 'paused';
    this.pausedAt = performance.now();
    this.input.releasePointer();
    this.menu.showPause();
  }

  resume() {
    if (this.state !== 'paused') return;
    this.state = 'flying';
    this.menu.hideAll();
    this.input.clearActions();
    this.input.capturePointer();
  }

  finish() {
    const mission = this.mission;
    const success = mission.status === 'complete';
    if (success) {
      mission.finalise(this.aircraft);
      this.sound.success();
    } else this.sound.fail();
    const reason = this.aircraft.crashed ? this.aircraft.crashReason : mission.failReason;
    this.state = 'debrief';
    this.input.releasePointer();
    this.menu.showDebrief({ mission, success, reason, aircraft: this.aircraft });
  }

  /** One-shot inputs: camera, flaps, crate release, pause, restart, mute. */
  handleActions() {
    let action;
    while ((action = this.input.takeAction()) !== undefined) {
      if (action === 'mute') this.sound.setMuted(!this.sound.muted);
      else if (action === 'invert') {
        this.input.invertPitch = !this.input.invertPitch;
        this.hud.toast(this.input.invertPitch ? 'Pitch inverted' : 'Pitch normal', 'info');
      } else if (action === 'help') {
        if (this.menu.isOpen('help')) this.closeHelp();
        else this.openHelp();
      } else if (this.state === 'flying') {
        if (action === 'capture') this.input.capturePointer();
        else if (action === 'camera') this.rig.setMode(this.rig.mode === 'cockpit' ? 'chase' : 'cockpit');
        else if (action === 'flaps') {
          this.input.flaps = (this.input.flaps + 1) % 3;
          this.hud.toast(`Flaps ${['up', '10°', '25°'][this.input.flaps]}`, 'info');
        } else if (action === 'drop' && this.mission) this.mission.drop(this.aircraft);
        else if (action === 'pause') this.pause();
        else if (action === 'retry') this.start(this.missionId);
      } else if (this.state === 'paused') {
        // The Escape that released the mouse may arrive after the pause it caused: it must not resume.
        if ((action === 'pause' || action === 'confirm') && performance.now() - this.pausedAt > 400) this.resume();
        else if (action === 'retry') this.start(this.missionId);
      } else if (this.state === 'debrief') {
        if (action === 'confirm' || action === 'retry') this.start(this.missionId);
        else if (action === 'pause') this.showBoard();
      } else if (this.state === 'menu') {
        if (action === 'confirm') this.start(this.menu.selected);
      }
    }
  }

  openHelp() {
    this.helpReturn = this.state === 'paused' ? 'pause' : this.state === 'menu' ? 'title' : null;
    if (this.state === 'flying') this.pause();
    this.menu.show('help');
  }

  closeHelp() {
    if (this.state === 'menu') this.menu.showTitle();
    else if (this.state === 'paused') this.menu.showPause();
    else this.menu.hideAll();
  }

  // ---- simulation ----------------------------------------------------------------------------

  /** Runs the fixed-step simulation for `dt` seconds of real time. */
  simulate(dt) {
    this.controls = this.input.controls(dt);
    this.accumulator = Math.min(this.accumulator + dt, 0.25);
    const events = [];
    while (this.accumulator >= STEP) {
      this.accumulator -= STEP;
      if (this.mission) windVector(this.mission.def.wind, this.mission.time, this.world.wind);
      this.aircraft.step(STEP, this.controls, this.world);
      const stepEvents = this.aircraft.events.splice(0);
      if (this.mission) this.mission.update(STEP, this.aircraft, stepEvents, this.world.wind);
      events.push(...stepEvents);
    }
    for (const event of events) this.react(event);
    this.checkBounds();
    this.trailSmoke(dt);
    if (this.mission && this.mission.status !== 'active' || this.aircraft.crashed) {
      if (this.mission && this.mission.status === 'active' && this.aircraft.crashed) this.mission.fail(this.aircraft.crashReason);
      this.endTimer += dt;
      if (this.endTimer > (this.aircraft.crashed ? 3 : 1.6)) this.finish();
    }
  }

  react(event) {
    const a = this.aircraft;
    if (event.type === 'crash') {
      this.effects.explode(a.position, a.velocity);
      if (event.reason.includes('Lake')) this.effects.emit('spray', a.position, null, 40, 12);
      this.sound.crash();
      this.rig.shake = 2.5;
      this.rig.watch(a);
      a.velocity.set(0, 0, 0);
      // The wreck comes to rest on the ground (or the lake) where it hit, wings askew.
      a.position.y = Math.max(heightAt(a.position.x, a.position.z), WORLD.waterLevel) + 0.6;
      a.rpm = 0;
    } else if (event.type === 'touchdown') {
      this.effects.emit('dust', a.position.clone().setY(a.position.y - 1.3), null, 10 + Math.round(event.sink * 4), 3);
      this.rig.shake = Math.min(1.5, event.sink * 0.3);
    }
  }

  checkBounds() {
    const a = this.aircraft;
    const r = Math.max(Math.abs(a.position.x), Math.abs(a.position.z));
    this.edge = r > WORLD.warnRadius;
    if (r > WORLD.limit && this.mission && this.mission.status === 'active' && !a.crashed) this.mission.fail('Left the valley');
  }

  /** Smoke from a damaged engine, dust from a ground roll. */
  trailSmoke(dt) {
    const a = this.aircraft;
    this.smokeClock += dt;
    if (this.smokeClock < 0.06) return;
    this.smokeClock = 0;
    if (a.crashed) {
      // The wreck burns: a column of smoke with flames at its foot.
      this.effects.emit('darkSmoke', a.position, this.world.wind, 1, 2);
      if (Math.random() < 0.5) this.effects.emit('fire', a.position, null, 1, 3);
      return;
    }
    if (a.damage > 0.35) {
      const at = a.position.clone().addScaledVector(a.forward, 2.6);
      this.effects.emit(a.damage > 0.7 ? 'darkSmoke' : 'smoke', at, null, 1, 0.8);
    }
    if (a.onGround && a.groundSpeed > 12 && !runwayAt(a.position.x, a.position.z)) {
      this.effects.emit('dust', a.position.clone().setY(a.position.y - 1.2), null, 1, 1.5);
    }
  }

  /** The menu's background: the KV-2 circling over Mirror Lake while the camera drifts around it. */
  attract(dt) {
    this.attractAngle += dt * 0.07;
    const a = this.aircraft;
    const cx = -200;
    const cz = -900;
    const radius = 650;
    const x = cx + Math.cos(this.attractAngle) * radius;
    const z = cz + Math.sin(this.attractAngle) * radius;
    const heading = (Math.atan2(-Math.sin(this.attractAngle), Math.cos(this.attractAngle)) * 180) / Math.PI;
    a.crashed = false;
    a.onGround = false;
    a.engineRunning = true;
    a.throttle = 0.65;
    a.rpm = 2000;
    a.flapPosition = 0;
    a.damage = 0;
    a.setAttitude((heading + 360) % 360, 0.03, -0.32);
    a.position.set(x, 160 + Math.sin(this.attractAngle * 3) * 10, z);
    a.velocity.copy(a.forward).multiplyScalar(45);
    a.updateTelemetry(this.world, 45);
  }

  // ---- drawing -------------------------------------------------------------------------------

  /** Places the model, lights, sky and windsocks, moves the camera, renders and draws the HUD. */
  render(dt) {
    const a = this.aircraft;
    this.model.root.position.copy(a.position);
    this.model.root.quaternion.copy(a.quaternion);
    this.model.root.visible = true;
    this.model.animate(a, this.state === 'flying' ? this.controls : { pitch: 0, roll: -0.15, yaw: 0 }, dt);
    this.sun.position.copy(a.position).addScaledVector(SUN_DIRECTION, 400);
    this.sun.target.position.copy(a.position);
    this.sun.target.updateMatrixWorld();
    for (const sock of this.windsocks) {
      const w = this.world.wind;
      sock.rotation.y = Math.atan2(-w.z, w.x) || 0;
      sock.rotation.z = -Math.max(0, 0.9 - w.length() * 0.12);
    }
    this.updateBeacon();
    updatePapis(this.papis, a.position);
    this.effects.update(dt);
    this.rig.update(dt, a, this.model);
    this.sky.position.copy(this.camera.position);
    this.renderer.render(this.scene, this.camera);
    const showHud = this.state === 'flying' || this.state === 'paused';
    let dropPoint = null;
    const stage = this.mission && this.mission.stage;
    if (showHud && stage && stage.type === 'drops' && this.mission.cratesLeft > 0 && !a.onGround) dropPoint = this.mission.predictImpact(a, this.world.wind);
    this.hud.draw({
      showHud,
      aircraft: a,
      mission: this.mission,
      camera: this.camera,
      cockpit: this.rig.mode === 'cockpit',
      wind: this.world.wind,
      dropPoint,
      brakes: this.controls.brakes,
      throttleSetting: this.input.throttle,
      flapSetting: this.input.flaps,
      paused: this.state === 'paused',
      flying: this.state === 'flying',
      edge: this.edge,
      mouseFlight: this.input.mouseFlight,
      stick: { x: this.input.mouse.x, y: this.input.mouse.y },
      still: this.still,
    }, dt);
    this.sound.update(a, this.state === 'flying' && !a.crashed);
  }

  /** The light column stands over the field a fly-to or landing stage is heading for. */
  updateBeacon() {
    const stage = this.mission && this.mission.status === 'active' ? this.mission.stage : null;
    if (stage && (stage.type === 'flyTo' || stage.type === 'land')) {
      const field = airfieldById(stage.field);
      this.beacon.position.set(field.x, field.elevation, field.z);
      this.beacon.visible = true;
    } else this.beacon.visible = false;
  }

  frame(time) {
    const dt = Math.min(0.1, Math.max(0, (time - this.lastTime) / 1000));
    this.lastTime = time;
    this.handleActions();
    if (this.state === 'flying') this.simulate(dt);
    else if (this.state === 'menu') this.attract(dt);
    this.render(this.state === 'paused' ? 0 : dt);
  }

  run() {
    this.showBoard();
    const loop = (time) => {
      this.frame(time);
      requestAnimationFrame(loop);
    };
    requestAnimationFrame((time) => {
      this.lastTime = time;
      loop(time);
    });
  }
}
