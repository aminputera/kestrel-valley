// Keyboard and mouse to flight controls. Keys ramp the stick in smoothly so a tap is a nudge and a
// hold is full deflection; the mouse, once the pointer is captured, moves a virtual stick that
// eases back to centre; the wheel sets the throttle. One-shot keys (camera, flaps, drop, pause)
// queue as actions for the game to read once.

const AXIS_KEYS = {
  pitchDown: ['KeyW', 'ArrowUp'],
  pitchUp: ['KeyS', 'ArrowDown'],
  rollLeft: ['KeyA', 'ArrowLeft'],
  rollRight: ['KeyD', 'ArrowRight'],
  yawLeft: ['KeyQ'],
  yawRight: ['KeyE'],
  throttleUp: ['KeyR', 'ShiftLeft', 'ShiftRight'],
  throttleDown: ['KeyF'],
  brakes: ['KeyB'],
};

const ACTION_KEYS = {
  KeyC: 'camera',
  KeyV: 'flaps',
  Space: 'drop',
  KeyP: 'pause',
  Escape: 'pause',
  Enter: 'confirm',
  KeyM: 'mute',
  KeyH: 'help',
  KeyI: 'invert',
  KeyT: 'retry',
};

export class Input {
  constructor(target) {
    this.target = target;
    this.down = new Set();
    this.actions = [];
    this.stick = { pitch: 0, roll: 0, yaw: 0 };
    this.mouse = { x: 0, y: 0 };
    this.throttle = 0.7;
    this.flaps = 0;
    this.invertPitch = false;
    this.mouseFlight = false;
    this.releasing = false;
    this.onPointerLost = null;

    window.addEventListener('keydown', (event) => {
      if (event.code in ACTION_KEYS && !event.repeat) this.actions.push(ACTION_KEYS[event.code]);
      if (event.code === 'Digit0') this.throttle = 1;
      else if (/^Digit[1-9]$/.test(event.code)) this.throttle = Number(event.code.slice(5)) / 10;
      this.down.add(event.code);
      if (event.code === 'Space' || event.code.startsWith('Arrow')) event.preventDefault();
    });
    window.addEventListener('keyup', (event) => this.down.delete(event.code));
    window.addEventListener('blur', () => this.down.clear());

    target.addEventListener('mousedown', (event) => {
      if (event.button === 2) this.actions.push('camera');
      else if (event.button === 0 && this.mouseFlight) this.actions.push('drop');
      else if (event.button === 0) this.actions.push('capture');
    });
    target.addEventListener('contextmenu', (event) => event.preventDefault());
    target.addEventListener('wheel', (event) => {
      event.preventDefault();
      this.throttle = Math.min(1, Math.max(0, this.throttle - Math.sign(event.deltaY) * 0.05));
    }, { passive: false });
    document.addEventListener('mousemove', (event) => {
      if (!this.mouseFlight) return;
      this.mouse.x = Math.max(-1, Math.min(1, this.mouse.x + event.movementX / 260));
      this.mouse.y = Math.max(-1, Math.min(1, this.mouse.y + event.movementY / 260));
    });
    document.addEventListener('pointerlockchange', () => {
      const was = this.mouseFlight;
      this.mouseFlight = document.pointerLockElement === target;
      if (!this.mouseFlight) {
        this.mouse.x = 0;
        this.mouse.y = 0;
        // The browser let the mouse go (Escape takes it back before any key event): tell the game.
        if (was && !this.releasing && this.onPointerLost) this.onPointerLost();
      }
      this.releasing = false;
    });
  }

  /** Captures the mouse for flying; the browser releases it on Escape. */
  capturePointer() {
    if (document.pointerLockElement !== this.target && this.target.requestPointerLock) {
      try {
        const request = this.target.requestPointerLock();
        if (request && request.catch) request.catch(() => {});
      } catch {
        // Pointer lock refused (an embedded frame, say): keyboard flying still works.
      }
    }
  }

  releasePointer() {
    if (document.pointerLockElement === this.target) {
      this.releasing = true;
      document.exitPointerLock();
    }
  }

  held(name) {
    return AXIS_KEYS[name].some((code) => this.down.has(code));
  }

  /** The next queued one-shot action, or undefined. */
  takeAction() {
    return this.actions.shift();
  }

  clearActions() {
    this.actions.length = 0;
  }

  /** Updates the stick from held keys and the mouse, and returns this frame's controls. */
  controls(dt) {
    const ramp = (value, wanted, rate) => {
      const delta = wanted - value;
      const stepSize = rate * dt;
      return Math.abs(delta) <= stepSize ? wanted : value + Math.sign(delta) * stepSize;
    };
    const keyPitch = (this.held('pitchUp') ? 1 : 0) - (this.held('pitchDown') ? 1 : 0);
    const keyRoll = (this.held('rollRight') ? 1 : 0) - (this.held('rollLeft') ? 1 : 0);
    const keyYaw = (this.held('yawRight') ? 1 : 0) - (this.held('yawLeft') ? 1 : 0);
    this.stick.pitch = ramp(this.stick.pitch, keyPitch * (this.invertPitch ? -1 : 1), keyPitch === 0 ? 4 : 2.2);
    this.stick.roll = ramp(this.stick.roll, keyRoll, keyRoll === 0 ? 5 : 3);
    this.stick.yaw = ramp(this.stick.yaw, keyYaw, 3);
    if (this.mouseFlight) {
      const centre = Math.exp(-dt * 0.9);
      this.mouse.x *= centre;
      this.mouse.y *= centre;
    }
    if (this.held('throttleUp')) this.throttle = Math.min(1, this.throttle + dt * 0.45);
    if (this.held('throttleDown')) this.throttle = Math.max(0, this.throttle - dt * 0.45);
    // Like the keys, the mouse is a stick: push it forward (up the desk) and the nose goes down.
    const mousePitch = this.mouse.y * (this.invertPitch ? -1 : 1);
    return {
      pitch: Math.max(-1, Math.min(1, this.stick.pitch + mousePitch)),
      roll: Math.max(-1, Math.min(1, this.stick.roll + this.mouse.x)),
      yaw: this.stick.yaw,
      throttle: this.throttle,
      flaps: this.flaps,
      brakes: this.held('brakes'),
    };
  }

  /** Resets the stick, throttle and flaps for a new sortie. */
  resetFor(start) {
    this.stick.pitch = 0;
    this.stick.roll = 0;
    this.stick.yaw = 0;
    this.mouse.x = 0;
    this.mouse.y = 0;
    this.throttle = start.throttle ?? 0.7;
    this.flaps = start.flaps ?? 0;
    this.down.clear();
    this.clearActions();
  }
}
