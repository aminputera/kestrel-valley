// The flight model of the Kestrel KV-2: lift from angle of attack with a real stall, induced and
// parasite drag, flaps, a propeller whose thrust fades with speed, fuel burn, wind, and ground
// handling on wheels (steering, brakes, rolling friction, touchdowns judged by sink rate).
// It knows nothing of rendering; terrain and obstacles come in through `world`.
import * as THREE from '../vendor/three.module.min.js';
import { AIRCRAFT, AIR_DENSITY, DAMAGE, GRAVITY, LANDING, WORLD } from './config.js';
import { clamp } from './noise.js';

const A = AIRCRAFT;
const FORWARD = new THREE.Vector3(0, 0, -1);
const UP = new THREE.Vector3(0, 1, 0);
const RIGHT = new THREE.Vector3(1, 0, 0);

/** Probe points on the airframe, in local metres: nose, both wingtips, tail. */
const PROBES = [
  new THREE.Vector3(0, 0, -3.7),
  new THREE.Vector3(-5.5, 0.86, -0.45),
  new THREE.Vector3(5.5, 0.86, -0.45),
  new THREE.Vector3(0, 0.3, 4.6),
];

/** Words for each touchdown grade. */
export function landingGrade(sink) {
  if (sink <= LANDING.butter) return { label: 'Butter', stars: 3 };
  if (sink <= LANDING.smooth) return { label: 'Smooth', stars: 3 };
  if (sink <= LANDING.firm) return { label: 'Firm', stars: 2 };
  return { label: 'Hard', stars: 1 };
}

export class Aircraft {
  constructor() {
    this.position = new THREE.Vector3();
    this.velocity = new THREE.Vector3();
    this.quaternion = new THREE.Quaternion();
    /** Body rates, rad/s: pitch up, yaw right, roll right. */
    this.rates = new THREE.Vector3();
    this.forward = new THREE.Vector3();
    this.up = new THREE.Vector3();
    this.right = new THREE.Vector3();
    this.events = [];
    this.scratch = {
      air: new THREE.Vector3(),
      airDir: new THREE.Vector3(),
      lift: new THREE.Vector3(),
      force: new THREE.Vector3(),
      probe: new THREE.Vector3(),
      euler: new THREE.Euler(0, 0, 0, 'YXZ'),
      spin: new THREE.Quaternion(),
      axis: new THREE.Vector3(),
    };
    this.reset({ x: 0, y: 500, z: 0, heading: 0, speed: 50 });
  }

  /**
   * Puts the aircraft at a start: `x, y, z` (y is ignored on the ground), `heading` in degrees,
   * `speed` in m/s, `onGround`, `fuel` 0..1, `throttle` 0..1, `flaps` stage, `pitch` and `bank` in radians.
   */
  reset(start, world) {
    this.crashed = false;
    this.crashReason = '';
    this.onGround = !!start.onGround;
    this.heading = start.heading ?? 0;
    this.fuel = start.fuel ?? 1;
    this.damage = start.damage ?? 0;
    this.throttle = start.throttle ?? 0.7;
    this.engineRunning = this.fuel > 0;
    this.flapPosition = start.flaps ?? 0;
    this.rates.set(0, 0, 0);
    this.setAttitude(this.heading, start.pitch ?? 0, start.bank ?? 0);
    this.position.set(start.x, start.y, start.z);
    if (this.onGround && world) this.position.y = world.heightAt(start.x, start.z) + A.gearHeight;
    this.velocity.copy(this.forward).multiplyScalar(start.speed ?? 0);
    this.rpm = this.engineRunning ? 700 + this.throttle * 1900 : 0;
    this.time = 0;
    this.gLoad = 1;
    this.lastTouchdown = null;
    this.refueling = false;
    this.events.length = 0;
    this.updateTelemetry(null);
  }

  /** Sets orientation from heading (degrees, clockwise from north), pitch (nose up) and bank (right wing down). */
  setAttitude(headingDeg, pitch, bank) {
    const e = this.scratch.euler;
    e.set(pitch, -(headingDeg * Math.PI) / 180, -bank, 'YXZ');
    this.quaternion.setFromEuler(e);
    this.updateAxes();
  }

  updateAxes() {
    this.forward.copy(FORWARD).applyQuaternion(this.quaternion);
    this.up.copy(UP).applyQuaternion(this.quaternion);
    this.right.copy(RIGHT).applyQuaternion(this.quaternion);
  }

  /** Heading (deg), pitch and bank (rad) read back from the orientation. */
  attitude() {
    const f = this.forward;
    const heading = ((Math.atan2(f.x, -f.z) * 180) / Math.PI + 360) % 360;
    const pitch = Math.asin(clamp(f.y, -1, 1));
    const bank = Math.atan2(-this.right.y, this.up.y);
    return { heading, pitch, bank };
  }

  crash(reason) {
    if (this.crashed) return;
    this.crashed = true;
    this.crashReason = reason;
    this.engineRunning = false;
    this.events.push({ type: 'crash', reason, speed: this.velocity.length() });
  }

  /**
   * Advances the aircraft by `dt` seconds. `controls`: pitch, roll, yaw in -1..1, throttle 0..1,
   * flaps stage, brakes boolean. `world`: heightAt(x, z), runwayAt(x, z), colliders, wind (Vector3).
   */
  step(dt, controls, world) {
    if (this.crashed) return;
    this.time += dt;
    const s = this.scratch;
    this.updateAxes();

    // Engine and fuel.
    if (this.fuel <= 0 && this.engineRunning) {
      this.fuel = 0;
      this.engineRunning = false;
      this.events.push({ type: 'engineOut' });
    }
    const throttleTarget = this.engineRunning ? clamp(controls.throttle, 0, 1) : 0;
    this.throttle += clamp(throttleTarget - this.throttle, -dt * 0.9, dt * 0.9);
    if (this.engineRunning) this.fuel = Math.max(0, this.fuel - (A.fuelIdleBurn + (A.fuelFullBurn - A.fuelIdleBurn) * this.throttle) * dt);
    this.flapPosition += clamp(controls.flaps - this.flapPosition, -dt * 0.6, dt * 0.6);

    // Airflow.
    s.air.copy(this.velocity).sub(world.wind);
    const speed = s.air.length();
    const along = s.air.dot(this.forward);
    const alpha = Math.atan2(-s.air.dot(this.up), Math.max(along, 0.5));
    const beta = Math.atan2(s.air.dot(this.right), Math.max(along, 0.5));
    if (speed > 0.01) s.airDir.copy(s.air).divideScalar(speed);
    else s.airDir.copy(this.forward);

    // Lift coefficient with flaps and a stall past the critical angle.
    const cl0 = A.cl0 + this.flapPosition * 0.12;
    const clMax = A.clMax + this.flapPosition * A.flapClPerStage;
    const stallAlpha = (clMax - cl0) / A.clAlpha;
    let cl = cl0 + A.clAlpha * alpha;
    let stalled = false;
    if (alpha > stallAlpha) {
      stalled = true;
      cl = Math.max(clMax * 0.45, clMax - (alpha - stallAlpha) * 3.2);
    } else if (cl < -0.9) cl = -0.9;
    this.stallAlpha = stallAlpha;
    this.alpha = alpha;
    this.stalled = stalled && speed > 3;

    const agl = this.position.y - world.heightAt(this.position.x, this.position.z) - A.gearHeight;
    const groundEffect = 1 - 0.45 * clamp(1 - agl / A.wingSpan, 0, 1);
    const q = 0.5 * AIR_DENSITY * speed * speed;
    const liftMag = q * A.wingArea * cl * (1 + (1 - groundEffect) * 0.12);
    const cd = A.cd0 + A.inducedK * cl * cl * groundEffect + this.flapPosition * A.flapCdPerStage + this.damage * 0.012 + Math.abs(beta) * 0.25;
    const dragMag = q * A.wingArea * cd;

    s.lift.copy(this.up).addScaledVector(s.airDir, -this.up.dot(s.airDir));
    if (s.lift.lengthSq() > 1e-6) s.lift.normalize();
    const thrust = this.engineRunning ? A.staticThrust * this.throttle * Math.max(0, 1 - speed / A.propSpeedLimit) * (1 - this.damage * 0.45) : 0;

    s.force.set(0, -A.mass * GRAVITY, 0);
    s.force.addScaledVector(s.lift, liftMag);
    s.force.addScaledVector(s.airDir, -dragMag);
    s.force.addScaledVector(this.right, -q * A.wingArea * A.sideForce * 0.25 * beta);
    s.force.addScaledVector(this.forward, thrust);
    this.gLoad = liftMag / (A.mass * GRAVITY);

    // Rotation: the pilot commands rates; the airframe weathervanes into the airflow.
    const control = clamp((speed - 6) / 34, 0, 1) * (1 - this.damage * 0.35);
    const authority = clamp(speed / 45, 0.15, 1.3);
    const att = this.attitude();
    // The nose holds where the pilot puts it while the wing flies within a comfortable angle of
    // attack; outside that band it weathervanes back, so a slow nose-high aircraft sinks its nose.
    const comfortable = clamp(alpha, -0.03, stallAlpha * 0.62);
    let pitchTarget = controls.pitch * A.pitchRate * control - A.pitchStability * authority * (alpha - comfortable) * (along > 0 ? 1 : 0);
    let yawTarget = controls.yaw * A.yawRate * control + A.yawStability * authority * beta;
    let rollTarget = controls.roll * A.rollRate * control - A.rollLeveling * att.bank * (1 - Math.abs(controls.roll));
    if (this.stalled) {
      // The nose drops and a wing wants to fall: the pilot must ease off and add power.
      rollTarget += Math.sin(this.time * 2.3) * 0.9 * clamp((alpha - stallAlpha) * 8, 0, 1);
      pitchTarget -= 0.5;
    }
    if (!this.onGround && speed < 8) pitchTarget -= 0.6 * (1 - speed / 8);

    if (this.onGround) {
      // Wheels on the ground: the nose wheel steers, the wings stay level, the nose rises only when flying speed allows.
      const groundSpeed = Math.hypot(this.velocity.x, this.velocity.z);
      // The tyres hold the heading against a crosswind; only the pilot's rudder and nose wheel turn it.
      yawTarget = (controls.yaw + controls.roll * 0.35) * A.steerRate * clamp(groundSpeed / 4, 0, 1);
      rollTarget = -att.bank * 8;
      const rotateAuthority = clamp((speed - 15) / 10, 0, 1);
      pitchTarget = controls.pitch * 0.6 * rotateAuthority - (att.pitch > 0.005 ? 0.25 * (1 - rotateAuthority * Math.max(0, controls.pitch)) : 0);
    }

    const response = Math.min(1, dt * 5);
    this.rates.x += (pitchTarget - this.rates.x) * response;
    this.rates.y += (yawTarget - this.rates.y) * response;
    this.rates.z += (rollTarget - this.rates.z) * response;
    s.axis.set(this.rates.x, -this.rates.y, -this.rates.z);
    const angle = s.axis.length() * dt;
    if (angle > 1e-9) {
      s.spin.setFromAxisAngle(s.axis.normalize(), angle);
      this.quaternion.multiply(s.spin).normalize();
    }

    // Integrate.
    this.velocity.addScaledVector(s.force, dt / A.mass);
    this.position.addScaledVector(this.velocity, dt);
    this.updateAxes();

    this.contactGround(dt, controls, world, speed);
    if (!this.crashed) this.checkObstacles(world);
    if (!this.crashed) this.checkLimits(dt, speed);
    this.updateTelemetry(world, speed);
  }

  /** Wheels, touchdowns, ditching, friction and refuelling. */
  contactGround(dt, controls, world, airspeed) {
    const ground = world.heightAt(this.position.x, this.position.z);
    const overWater = ground < WORLD.waterLevel;
    const surface = overWater ? WORLD.waterLevel : ground;
    const clearance = this.position.y - A.gearHeight - surface;
    const att = this.attitude();

    if (overWater && clearance < 0) {
      this.crash(`Ditched in Mirror Lake at ${Math.round(airspeed * 1.944)} kt`);
      return;
    }

    if (!this.onGround) {
      if (clearance >= 0) return;
      const sink = -this.velocity.y;
      const runway = world.runwayAt(this.position.x, this.position.z);
      const normal = world.normalAt(this.position.x, this.position.z);
      if (sink > LANDING.crash) return this.crash(`Hit the ground descending at ${Math.round(sink * 196.85)} ft/min`);
      if (Math.abs(att.bank) > LANDING.maxBank) return this.crash(`Caught a wingtip touching down at ${Math.round(Math.abs(att.bank) * 57.3)}° of bank`);
      if (att.pitch < LANDING.maxNoseDown) return this.crash(`Nosed into the ground ${Math.round(-att.pitch * 57.3)}° nose-down`);
      if (!runway && normal[1] < 0.9) return this.crash('Touched down on a slope too steep to roll on');
      this.onGround = true;
      const grade = landingGrade(sink);
      if (sink > LANDING.firm) this.damage = Math.min(1, this.damage + (sink - LANDING.firm) * LANDING.hardDamage);
      this.lastTouchdown = { sink, grade, runway: runway ? runway.id : null, speed: airspeed, time: this.time };
      this.events.push({ type: 'touchdown', sink, grade, runway: runway ? runway.id : null, speed: airspeed });
    }

    // Rolling on the ground.
    const normal = world.normalAt(this.position.x, this.position.z);
    const liftUp = this.gLoad * A.mass * GRAVITY;
    const weightOnWheels = Math.max(0, A.mass * GRAVITY - liftUp);
    if (weightOnWheels <= 0 && this.velocity.y > 0.05) {
      this.onGround = false;
      this.events.push({ type: 'liftoff' });
      return;
    }
    this.position.y = surface + A.gearHeight;
    // The nose wheel stops the nose going below level, the tail skid stops over-rotation, the gear keeps the wings level.
    const heldPitch = clamp(att.pitch, 0, A.maxGroundPitch);
    if (heldPitch !== att.pitch || Math.abs(att.bank) > 1e-4) {
      this.setAttitude(att.heading, heldPitch, att.bank * Math.exp(-dt * 12));
      if (att.pitch >= A.maxGroundPitch) this.rates.x = Math.min(this.rates.x, 0);
      if (att.pitch <= 0) this.rates.x = Math.max(this.rates.x, 0);
    }
    const into = this.velocity.x * normal[0] + this.velocity.y * normal[1] + this.velocity.z * normal[2];
    if (into < 0) {
      this.velocity.x -= into * normal[0];
      this.velocity.y -= into * normal[1];
      this.velocity.z -= into * normal[2];
    }
    if (weightOnWheels <= 0 && this.velocity.y > 0) return;

    // Tyres resist sliding sideways; friction and brakes slow the roll.
    const hx = Math.sin((att.heading * Math.PI) / 180);
    const hz = -Math.cos((att.heading * Math.PI) / 180);
    let forwardSpeed = this.velocity.x * hx + this.velocity.z * hz;
    let sideX = this.velocity.x - hx * forwardSpeed;
    let sideZ = this.velocity.z - hz * forwardSpeed;
    const grip = Math.exp(-dt * 9);
    sideX *= grip;
    sideZ *= grip;
    const runway = world.runwayAt(this.position.x, this.position.z);
    const mu = (runway ? A.rollingFrictionRunway : A.rollingFrictionGrass) + (controls.brakes ? A.brakeFriction : 0);
    const slow = (mu * weightOnWheels / A.mass) * dt;
    forwardSpeed = Math.abs(forwardSpeed) <= slow ? 0 : forwardSpeed - Math.sign(forwardSpeed) * slow;
    this.velocity.x = hx * forwardSpeed + sideX;
    this.velocity.z = hz * forwardSpeed + sideZ;

    const groundSpeed = Math.abs(forwardSpeed);
    if (!runway && !world.airfieldAt(this.position.x, this.position.z) && groundSpeed > 12) {
      this.damage = Math.min(1, this.damage + DAMAGE.roughGroundPerSecond * (groundSpeed / 30) * dt);
      if (normal[1] < 0.86) this.crash('Ran off onto rough ground and flipped');
    }
    this.refueling = false;
    // Fuel is pumped only after a landing: a sortie that starts on the runway flies with the load it was given.
    if (runway && runway.fuel && this.lastTouchdown && groundSpeed < 1.5 && controls.throttle < 0.25 && this.fuel < 1) {
      this.fuel = Math.min(1, this.fuel + A.refuelRate * dt);
      this.refueling = true;
      if (!this.engineRunning && this.fuel > 0.02) this.engineRunning = true;
    }
  }

  /** Trees, buildings, and the terrain under the nose, wingtips and tail. */
  checkObstacles(world) {
    const hit = world.colliders.hit(this.position.x, this.position.y, this.position.z, 2.6);
    if (hit) return this.crash(hit.kind === 'tree' ? 'Flew into the trees' : 'Struck a building');
    const s = this.scratch;
    const ground = world.heightAt(this.position.x, this.position.z);
    if (this.position.y - ground > 14) return;
    for (const local of PROBES) {
      s.probe.copy(local).applyQuaternion(this.quaternion).add(this.position);
      const under = Math.max(world.heightAt(s.probe.x, s.probe.z), WORLD.waterLevel);
      if (s.probe.y < under - 0.05) {
        const which = local.x < 0 ? 'left wingtip' : local.x > 0 ? 'right wingtip' : local.z < 0 ? 'nose' : 'tail';
        return this.crash(`The ${which} struck the ground`);
      }
    }
  }

  /** Overspeed, over-g and the end of a damaged airframe. */
  checkLimits(dt, airspeed) {
    if (airspeed > A.overspeed) {
      this.damage = Math.min(1, this.damage + DAMAGE.overspeedPerSecond * dt);
      this.overspeed = true;
    } else this.overspeed = false;
    if (this.gLoad > DAMAGE.overG) this.damage = Math.min(1, this.damage + DAMAGE.overGPerSecond * (this.gLoad - DAMAGE.overG) * dt);
    if (this.damage >= 1) this.crash('The airframe failed under the strain');
  }

  updateTelemetry(world, airspeed) {
    const att = this.attitude();
    this.heading = att.heading;
    this.pitch = att.pitch;
    this.bank = att.bank;
    this.airspeed = airspeed ?? this.velocity.length();
    this.groundSpeed = Math.hypot(this.velocity.x, this.velocity.z);
    this.verticalSpeed = this.velocity.y;
    this.altitude = this.position.y;
    this.agl = world ? this.position.y - A.gearHeight - Math.max(world.heightAt(this.position.x, this.position.z), WORLD.waterLevel) : 0;
    if (this.engineRunning) this.rpm += (700 + this.throttle * 1900 - this.rpm) * 0.1;
    else this.rpm += (Math.min(900, this.airspeed * 14) - this.rpm) * 0.05;
    this.stallWarning = !this.onGround && this.airspeed > 3 && this.alpha > (this.stallAlpha ?? 1) - AIRCRAFT.stallWarnMargin;
  }
}
