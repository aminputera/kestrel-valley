// Every tuning number of Kestrel Valley in one place: the world's size, the aircraft's numbers,
// the simulation step and the scoring. Units are SI throughout (metres, seconds, kilograms,
// newtons, radians); the HUD converts to knots and feet only when it draws.

/** Fixed physics step, seconds. The game loop runs as many of these as real time asks for. */
export const STEP = 1 / 120;

export const GRAVITY = 9.81;
export const AIR_DENSITY = 1.225;

export const KNOTS_PER_MS = 1.943844;
export const FEET_PER_M = 3.28084;
export const FPM_PER_MS = 196.8504;

/** The valley: a square world centred on the origin. North is -Z, east is +X. */
export const WORLD = {
  half: 4800,
  cells: 240,
  seed: 1779,
  waterLevel: 0,
  /** Past this distance from the centre the HUD warns; past `limit` the sortie ends. */
  warnRadius: 4300,
  limit: 4750,
};

/** The Kestrel KV-2, a high-wing bush plane with tricycle gear. */
export const AIRCRAFT = {
  name: 'Kestrel KV-2',
  mass: 1100,
  wingArea: 16.2,
  wingSpan: 11,
  cl0: 0.25,
  clAlpha: 5.0,
  clMax: 1.45,
  flapClPerStage: 0.3,
  flapCdPerStage: 0.014,
  flapStages: 2,
  cd0: 0.03,
  inducedK: 0.05,
  sideForce: 2.4,
  staticThrust: 3900,
  propSpeedLimit: 112,
  /** Control rates at full deflection, rad/s. */
  pitchRate: 0.85,
  rollRate: 2.5,
  yawRate: 0.55,
  /** How hard the nose weathervanes into the airflow. */
  pitchStability: 3.0,
  yawStability: 2.6,
  /** Gentle return to wings-level when the stick is centred. */
  rollLeveling: 0.35,
  /** Height of the CG above the wheels' contact patch when sitting level. */
  gearHeight: 1.35,
  /** Ground handling. */
  rollingFrictionRunway: 0.025,
  rollingFrictionGrass: 0.07,
  brakeFriction: 0.55,
  steerRate: 0.7,
  maxGroundPitch: 0.24,
  /** Fuel: fraction of a full tank burned per second at idle and at full power. */
  fuelIdleBurn: 0.0004,
  fuelFullBurn: 0.0025,
  refuelRate: 0.12,
  /** Speeds that matter to the pilot, m/s. */
  overspeed: 98,
  stallWarnMargin: 0.035,
};

/** Touchdown limits, vertical speed in m/s. */
export const LANDING = {
  butter: 1.0,
  smooth: 2.0,
  firm: 3.5,
  crash: 7.0,
  maxBank: 0.42,
  maxNoseDown: -0.14,
  /** Damage per m/s of sink above `firm`. */
  hardDamage: 0.14,
};

export const DAMAGE = {
  ringClip: 0.18,
  overspeedPerSecond: 0.08,
  overG: 6.2,
  overGPerSecond: 0.15,
  roughGroundPerSecond: 0.05,
};

/** Camera framing. */
export const CAMERA = {
  chaseDistance: 15,
  chaseHeight: 4.2,
  lookAhead: 26,
  baseFov: 62,
  speedFov: 9,
  cockpitEye: [0, 0.72, -0.6],
};

export const COLORS = {
  skyZenith: 0x3d78c2,
  skyHorizon: 0xd6e6ee,
  fog: 0xc9dce6,
  sunLight: 0xfff0d8,
  hemiSky: 0xcfe2ff,
  hemiGround: 0x5d4b33,
  water: 0x3b7ea4,
  ringNext: 0xff8a1f,
  ringLater: 0xffc37a,
  ringDone: 0x56d66a,
  hudAmber: '#ffb347',
  hudGreen: '#7dff9b',
  hudRed: '#ff5a4a',
  hudWhite: '#f4f1e8',
};
