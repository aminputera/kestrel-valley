// Every sound is synthesised with Web Audio, no files: the engine's drone follows the RPM, the
// wind rises with airspeed, a stall horn sounds near the critical angle, and short cues mark rings,
// drops, touchdowns and crashes. Audio starts on the first click or key, as browsers require.

export class SoundBoard {
  constructor() {
    this.context = null;
    this.muted = false;
    this.ready = false;
  }

  /** Creates the audio graph; call from a user gesture. */
  start() {
    if (this.ready) {
      if (this.context.state === 'suspended') this.context.resume();
      return;
    }
    const AudioContext = window.AudioContext || window.webkitAudioContext;
    if (!AudioContext) return;
    const ctx = new AudioContext();
    this.context = ctx;
    this.master = ctx.createGain();
    this.master.gain.value = this.muted ? 0 : 0.55;
    this.master.connect(ctx.destination);

    // Engine: a sawtooth and a square an octave down through a low-pass filter.
    this.engineFilter = ctx.createBiquadFilter();
    this.engineFilter.type = 'lowpass';
    this.engineFilter.frequency.value = 400;
    this.engineGain = ctx.createGain();
    this.engineGain.gain.value = 0;
    this.engineFilter.connect(this.engineGain).connect(this.master);
    this.engineA = ctx.createOscillator();
    this.engineA.type = 'sawtooth';
    this.engineB = ctx.createOscillator();
    this.engineB.type = 'square';
    const mixB = ctx.createGain();
    mixB.gain.value = 0.5;
    this.engineA.connect(this.engineFilter);
    this.engineB.connect(mixB).connect(this.engineFilter);
    this.engineA.start();
    this.engineB.start();

    // Wind: looped noise through a band-pass.
    const noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const data = noise.getChannelData(0);
    let seed = 7;
    for (let index = 0; index < data.length; index += 1) {
      seed = (seed * 16807) % 2147483647;
      data[index] = (seed / 2147483647) * 2 - 1;
    }
    this.noiseBuffer = noise;
    const wind = ctx.createBufferSource();
    wind.buffer = noise;
    wind.loop = true;
    this.windFilter = ctx.createBiquadFilter();
    this.windFilter.type = 'bandpass';
    this.windFilter.frequency.value = 700;
    this.windFilter.Q.value = 0.6;
    this.windGain = ctx.createGain();
    this.windGain.gain.value = 0;
    wind.connect(this.windFilter).connect(this.windGain).connect(this.master);
    wind.start();

    // Stall horn.
    this.horn = ctx.createOscillator();
    this.horn.type = 'square';
    this.horn.frequency.value = 520;
    this.hornGain = ctx.createGain();
    this.hornGain.gain.value = 0;
    this.horn.connect(this.hornGain).connect(this.master);
    this.horn.start();
    this.ready = true;
  }

  setMuted(muted) {
    this.muted = muted;
    if (this.ready) this.master.gain.setTargetAtTime(muted ? 0 : 0.55, this.context.currentTime, 0.05);
  }

  /** Follows the aircraft every frame; `flying` false silences the engine and wind. */
  update(aircraft, flying) {
    if (!this.ready) return;
    const now = this.context.currentTime;
    const rpm = flying ? aircraft.rpm : 0;
    const base = 18 + rpm / 60;
    this.engineA.frequency.setTargetAtTime(base * 2, now, 0.08);
    this.engineB.frequency.setTargetAtTime(base, now, 0.08);
    this.engineFilter.frequency.setTargetAtTime(260 + rpm * 0.35, now, 0.1);
    const engineLevel = flying && aircraft.engineRunning ? 0.05 + aircraft.throttle * 0.11 : 0;
    this.engineGain.gain.setTargetAtTime(engineLevel, now, 0.1);
    const wind = flying ? Math.min(1, aircraft.airspeed / 70) : 0;
    this.windGain.gain.setTargetAtTime(wind * wind * 0.22, now, 0.15);
    this.windFilter.frequency.setTargetAtTime(400 + wind * 900, now, 0.2);
    const horn = flying && aircraft.stallWarning ? (Math.floor(now * 5) % 2 === 0 ? 0.05 : 0) : 0;
    this.hornGain.gain.setTargetAtTime(horn, now, 0.01);
  }

  /** A short tone: frequency in Hz, start delay and duration in seconds. */
  tone(frequency, delay, duration, type = 'sine', level = 0.18) {
    if (!this.ready) return;
    const ctx = this.context;
    const t = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.value = frequency;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0, t);
    gain.gain.linearRampToValueAtTime(level, t + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + duration);
    osc.connect(gain).connect(this.master);
    osc.start(t);
    osc.stop(t + duration + 0.05);
  }

  /** A burst of filtered noise. */
  burst(duration, frequency, level) {
    if (!this.ready) return;
    const ctx = this.context;
    const source = ctx.createBufferSource();
    source.buffer = this.noiseBuffer;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = frequency;
    const gain = ctx.createGain();
    const t = ctx.currentTime;
    gain.gain.setValueAtTime(level, t);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + duration);
    source.connect(filter).connect(gain).connect(this.master);
    source.start(t);
    source.stop(t + duration + 0.05);
  }

  ring() {
    this.tone(660, 0, 0.18);
    this.tone(880, 0.08, 0.22);
    this.tone(1320, 0.16, 0.3);
  }

  clip() {
    this.tone(180, 0, 0.25, 'square', 0.12);
    this.burst(0.25, 900, 0.3);
  }

  drop() {
    this.tone(300, 0, 0.12, 'triangle', 0.2);
    this.burst(0.3, 1800, 0.12);
  }

  hit(good) {
    if (good) {
      this.tone(523, 0, 0.15);
      this.tone(784, 0.1, 0.3);
    } else this.tone(220, 0, 0.3, 'triangle');
  }

  touchdown(sink) {
    this.burst(0.35, 600 + sink * 300, Math.min(0.6, 0.15 + sink * 0.08));
  }

  crash() {
    this.burst(1.8, 500, 0.9);
    this.tone(60, 0, 1.2, 'sawtooth', 0.25);
  }

  success() {
    [523, 659, 784, 1047].forEach((f, i) => this.tone(f, i * 0.12, 0.4));
  }

  fail() {
    [392, 330, 262].forEach((f, i) => this.tone(f, i * 0.18, 0.45, 'triangle'));
  }

  warn() {
    this.tone(880, 0, 0.12, 'square', 0.08);
  }
}
