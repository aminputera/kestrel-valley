// The pilot's displays, drawn on a 2D canvas over the 3D view: a backlit instrument panel (airspeed,
// attitude, altimeter, heading, vertical speed, RPM, fuel, throttle, flaps, damage), head-up tapes
// for speed, altitude and heading, the mission card, a north-up map of the valley, a marker on the
// next objective, a crate drop sight, warnings and messages.
import * as THREE from '../vendor/three.module.min.js';
import { AIRCRAFT, FEET_PER_M, FPM_PER_MS, KNOTS_PER_MS, WORLD } from './config.js';
import { AIRFIELDS, VILLAGES, runwayWorld } from './places.js';
import { GRID, groundColor, heights } from './terrain.js';
import { ROADS } from './scenery.js';

const MONO = 'ui-monospace, "SF Mono", Menlo, Consolas, "Liberation Mono", monospace';
const SANS = 'system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif';
const HUD_GREEN = '#8dffa8';
const AMBER = '#ffbf5e';
const RED = '#ff5a4a';
const DIAL_WHITE = '#f3efe2';
const DEG = Math.PI / 180;

/** Clockwise-from-12-o'clock degrees to a canvas angle. */
function dial(theta) {
  return (theta - 90) * DEG;
}

function formatThousands(value) {
  return Math.round(value).toLocaleString('en-US');
}

/** A north-up image of the whole valley, hill-shaded, for the map. */
function buildMapImage() {
  const size = GRID.cells;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const g = canvas.getContext('2d');
  const image = g.createImageData(size, size);
  for (let j = 0; j < size; j += 1) {
    for (let i = 0; i < size; i += 1) {
      const h = heights[j * GRID.side + i];
      const east = heights[j * GRID.side + i + 1];
      const south = heights[(j + 1) * GRID.side + i];
      const x = -GRID.half + (i + 0.5) * GRID.cell;
      const z = -GRID.half + (j + 0.5) * GRID.cell;
      const nx = -(east - h) / GRID.cell;
      const nz = -(south - h) / GRID.cell;
      const ny = 1 / Math.hypot(nx, 1, nz);
      let rgb = h < WORLD.waterLevel ? [0.27, 0.53, 0.7] : groundColor(x, z, h, ny);
      const shade = h < WORLD.waterLevel ? 1 : Math.max(0.55, Math.min(1.25, 0.95 + (nx * 0.6 - nz * 0.5) * 1.4));
      const o = (j * size + i) * 4;
      image.data[o] = Math.min(255, rgb[0] * shade * 255);
      image.data[o + 1] = Math.min(255, rgb[1] * shade * 255);
      image.data[o + 2] = Math.min(255, rgb[2] * shade * 255);
      image.data[o + 3] = 255;
    }
  }
  g.putImageData(image, 0, 0);
  return canvas;
}

export class Hud {
  constructor(canvas) {
    this.canvas = canvas;
    this.g = canvas.getContext('2d');
    this.toasts = [];
    this.map = buildMapImage();
    this.projected = new THREE.Vector3();
    this.resize();
  }

  resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.dpr = dpr;
    this.width = window.innerWidth;
    this.height = window.innerHeight;
    this.canvas.width = Math.round(this.width * dpr);
    this.canvas.height = Math.round(this.height * dpr);
    this.u = Math.max(0.62, Math.min(this.height / 720, this.width / 1280) );
  }

  /** Queues a message: kind is good, bad or info. */
  toast(text, kind = 'info') {
    this.toasts.push({ text, kind, age: 0 });
    if (this.toasts.length > 4) this.toasts.shift();
  }

  clear() {
    this.g.setTransform(1, 0, 0, 1, 0, 0);
    this.g.clearRect(0, 0, this.canvas.width, this.canvas.height);
  }

  /** Draws one frame of the HUD from the game's state. */
  draw(state, dt) {
    const g = this.g;
    this.clear();
    g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    for (const toast of this.toasts) toast.age += dt;
    this.toasts = this.toasts.filter((toast) => toast.age < 4.5);
    if (!state.showHud) return;
    const a = state.aircraft;
    if (a.crashed) {
      // After a crash the instruments go dark: only the mission card and what happened remain.
      this.drawMissionCard(state);
      this.hudText('CRASHED', this.width / 2, this.height * 0.22, 46 * this.u, RED, 'center', SANS);
      this.hudText(a.crashReason, this.width / 2, this.height * 0.22 + 42 * this.u, 20 * this.u, '#ffe7b8', 'center', SANS);
      return;
    }
    if (state.mission) this.drawTarget(state);
    if (state.dropPoint) this.drawDropSight(state);
    if (state.cockpit) this.drawFlightPath(state);
    this.drawTapes(a);
    this.drawPanel(a, state);
    this.drawMissionCard(state);
    this.drawMap(state);
    this.drawWarnings(state);
    this.drawToasts();
    if (state.mouseFlight) this.drawStick(state.stick);
  }

  // ---- head-up tapes -------------------------------------------------------------------------

  hudText(text, x, y, size, color = HUD_GREEN, align = 'center', font = MONO) {
    const g = this.g;
    g.font = `700 ${size}px ${font}`;
    g.textAlign = align;
    g.textBaseline = 'middle';
    g.lineWidth = Math.max(2, size * 0.18);
    g.strokeStyle = 'rgba(0, 20, 8, 0.75)';
    g.strokeText(text, x, y);
    g.fillStyle = color;
    g.fillText(text, x, y);
  }

  hudLine(x1, y1, x2, y2, color = HUD_GREEN, width = 2) {
    const g = this.g;
    g.lineCap = 'round';
    g.strokeStyle = 'rgba(0, 20, 8, 0.65)';
    g.lineWidth = width + 2;
    g.beginPath();
    g.moveTo(x1, y1);
    g.lineTo(x2, y2);
    g.stroke();
    g.strokeStyle = color;
    g.lineWidth = width;
    g.stroke();
  }

  drawTapes(a) {
    const u = this.u;
    const cx = this.width / 2;
    const cy = this.height * 0.44;
    const span = 150 * u;
    // Speed tape on the left.
    const kt = a.airspeed * KNOTS_PER_MS;
    const sx = cx - 300 * u;
    for (let v = Math.floor((kt - 40) / 10) * 10; v <= kt + 40; v += 10) {
      if (v < 0) continue;
      const y = cy - ((v - kt) / 40) * span;
      if (Math.abs(y - cy) > span) continue;
      this.hudLine(sx, y, sx + (v % 20 === 0 ? 14 : 8) * u, y, HUD_GREEN, 2);
      if (v % 20 === 0 && Math.abs(y - cy) > 20 * u) this.hudText(String(v), sx - 6 * u, y, 13 * u, HUD_GREEN, 'right');
    }
    this.hudLine(sx + 1, cy - span, sx + 1, cy + span, 'rgba(141,255,168,0.5)', 1.5);
    const stallKt = 54 - (a.flapPosition ?? 0) * 6;
    const yStall = cy - ((stallKt - kt) / 40) * span;
    if (yStall > cy - span && yStall < cy + span) this.hudLine(sx + 4 * u, yStall, sx + 4 * u, Math.min(cy + span, yStall + 60 * u), RED, 4);
    this.valueBox(sx - 30 * u, cy, 78 * u, `${Math.round(kt)}`, 'KT', kt > 185 ? RED : HUD_GREEN);
    this.hudText('SPD', sx - 30 * u, cy - span - 14 * u, 13 * u);

    // Altitude tape on the right.
    const ft = a.altitude * FEET_PER_M;
    const ax = cx + 300 * u;
    for (let v = Math.floor((ft - 400) / 100) * 100; v <= ft + 400; v += 100) {
      const y = cy - ((v - ft) / 400) * span;
      if (Math.abs(y - cy) > span) continue;
      this.hudLine(ax, y, ax - (v % 500 === 0 ? 14 : 8) * u, y, HUD_GREEN, 2);
      if (v % 500 === 0 && (y < cy - 20 * u || y > cy + 56 * u)) this.hudText(formatThousands(v), ax + 6 * u, y, 13 * u, HUD_GREEN, 'left');
    }
    this.hudLine(ax - 1, cy - span, ax - 1, cy + span, 'rgba(141,255,168,0.5)', 1.5);
    this.valueBox(ax + 40 * u, cy, 96 * u, formatThousands(ft), 'FT', HUD_GREEN);
    this.hudText('ALT', ax + 40 * u, cy - span - 14 * u, 13 * u);
    const agl = Math.max(0, a.agl * FEET_PER_M);
    if (agl < 2500) this.hudText(`R ${formatThousands(agl)}`, ax + 40 * u, cy + 26 * u, 13 * u, agl < 100 && !a.onGround ? AMBER : HUD_GREEN);
    const fpm = a.verticalSpeed * FPM_PER_MS;
    this.hudText(`${fpm >= 0 ? '▲' : '▼'} ${formatThousands(Math.abs(fpm))}`, ax + 40 * u, cy + 44 * u, 12 * u);

    // Heading tape across the top.
    const hy = 34 * u;
    const hspan = 210 * u;
    const hdg = a.heading;
    for (let d = Math.floor((hdg - 60) / 5) * 5; d <= hdg + 60; d += 5) {
      const x = cx + ((d - hdg) / 60) * hspan;
      const norm = ((d % 360) + 360) % 360;
      this.hudLine(x, hy, x, hy + (norm % 10 === 0 ? 10 : 5) * u, HUD_GREEN, 2);
      if (norm % 30 === 0) {
        const label = { 0: 'N', 90: 'E', 180: 'S', 270: 'W' }[norm] ?? String(norm / 10).padStart(2, '0');
        this.hudText(label, x, hy + 22 * u, 14 * u);
      }
    }
    this.valueBox(cx, hy - 12 * u, 78 * u, String(Math.round(hdg) % 360).padStart(3, '0') + '°', 'HDG', HUD_GREEN, true);
  }

  /** A boxed digital readout with a unit; `top` puts the unit before the number. */
  valueBox(x, y, w, value, unit, color, top = false) {
    const g = this.g;
    const u = this.u;
    const h = 30 * u;
    g.fillStyle = 'rgba(4, 18, 10, 0.72)';
    g.strokeStyle = color;
    g.lineWidth = 2;
    g.beginPath();
    g.roundRect(x - w / 2, y - h / 2, w, h, 5 * u);
    g.fill();
    g.stroke();
    if (top) {
      this.hudText(`${unit} ${value}`, x, y + 1, 17 * u, color);
    } else {
      this.hudText(value, x + 6 * u, y + 1, 19 * u, color);
      this.hudText(unit, x - w / 2 + 12 * u, y + 2, 10 * u, color);
    }
  }

  // ---- instrument panel ----------------------------------------------------------------------

  drawPanel(a, state) {
    const g = this.g;
    const u = this.u;
    const r = 52 * u;
    const gap = 12 * u;
    const count = 7;
    const sideW = 58 * u;
    const panelW = count * (r * 2 + gap) + gap + sideW * 2;
    const panelH = r * 2 + 40 * u;
    const px = this.width / 2 - panelW / 2;
    const py = this.height - panelH - 8 * u;
    const gradient = g.createLinearGradient(0, py, 0, py + panelH);
    gradient.addColorStop(0, '#2c3238');
    gradient.addColorStop(1, '#15191d');
    g.fillStyle = gradient;
    g.strokeStyle = '#4a535c';
    g.lineWidth = 2;
    g.beginPath();
    g.roundRect(px, py, panelW, panelH, 14 * u);
    g.fill();
    g.stroke();
    // Panel screws.
    g.fillStyle = '#5d666f';
    for (const [sx, sy] of [[px + 9 * u, py + 9 * u], [px + panelW - 9 * u, py + 9 * u], [px + 9 * u, py + panelH - 9 * u], [px + panelW - 9 * u, py + panelH - 9 * u]]) {
      g.beginPath();
      g.arc(sx, sy, 3 * u, 0, Math.PI * 2);
      g.fill();
    }
    const cy = py + panelH / 2 - 4 * u;
    let cx = px + sideW + gap + r;
    const centres = [];
    for (let index = 0; index < count; index += 1) {
      centres.push(cx);
      cx += r * 2 + gap;
    }
    this.airspeedGauge(centres[0], cy, r, a);
    this.attitudeGauge(centres[1], cy, r, a);
    this.altimeterGauge(centres[2], cy, r, a);
    this.headingGauge(centres[3], cy, r, a, state);
    this.vsiGauge(centres[4], cy, r, a);
    this.rpmGauge(centres[5], cy, r, a);
    this.fuelGauge(centres[6], cy, r, a);
    this.throttleLever(px + 10 * u, py + 12 * u, sideW - 14 * u, panelH - 24 * u, a, state);
    this.flapsAndDamage(px + panelW - sideW + 4 * u, py + 12 * u, sideW - 14 * u, panelH - 24 * u, a, state);
  }

  face(cx, cy, r, label) {
    const g = this.g;
    const u = this.u;
    g.save();
    g.shadowColor = 'rgba(255, 170, 70, 0.35)';
    g.shadowBlur = 12 * u;
    g.fillStyle = '#0c0e10';
    g.beginPath();
    g.arc(cx, cy, r, 0, Math.PI * 2);
    g.fill();
    g.restore();
    g.strokeStyle = '#6b737b';
    g.lineWidth = 3 * u;
    g.beginPath();
    g.arc(cx, cy, r, 0, Math.PI * 2);
    g.stroke();
    // Backlight: a warm glow from the bezel.
    const glow = g.createRadialGradient(cx, cy, r * 0.3, cx, cy, r);
    glow.addColorStop(0, 'rgba(255, 190, 110, 0.0)');
    glow.addColorStop(1, 'rgba(255, 190, 110, 0.13)');
    g.fillStyle = glow;
    g.beginPath();
    g.arc(cx, cy, r - 2, 0, Math.PI * 2);
    g.fill();
    if (label) {
      g.font = `700 ${9 * u}px ${SANS}`;
      g.fillStyle = '#c9c2ad';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText(label, cx, cy + r + 11 * u);
    }
  }

  ticks(cx, cy, r, theta0, theta1, steps, major, labels) {
    const g = this.g;
    const u = this.u;
    g.strokeStyle = DIAL_WHITE;
    for (let index = 0; index <= steps; index += 1) {
      const theta = theta0 + ((theta1 - theta0) * index) / steps;
      const big = index % major === 0;
      const angle = dial(theta);
      const inner = r - (big ? 11 : 6) * u;
      g.lineWidth = big ? 2.2 * u : 1.2 * u;
      g.beginPath();
      g.moveTo(cx + Math.cos(angle) * inner, cy + Math.sin(angle) * inner);
      g.lineTo(cx + Math.cos(angle) * (r - 3 * u), cy + Math.sin(angle) * (r - 3 * u));
      g.stroke();
      if (big && labels) {
        const text = labels(index / major);
        if (text === null) continue;
        g.font = `600 ${9 * u}px ${SANS}`;
        g.fillStyle = DIAL_WHITE;
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        g.fillText(text, cx + Math.cos(angle) * (r - 18 * u), cy + Math.sin(angle) * (r - 18 * u));
      }
    }
  }

  arc(cx, cy, r, theta0, theta1, color, width) {
    const g = this.g;
    g.strokeStyle = color;
    g.lineWidth = width;
    g.beginPath();
    g.arc(cx, cy, r, dial(theta0), dial(theta1));
    g.stroke();
  }

  needle(cx, cy, length, theta, color = '#ffe2b0', width = 3) {
    const g = this.g;
    const u = this.u;
    const angle = dial(theta);
    g.save();
    g.shadowColor = 'rgba(255, 200, 120, 0.8)';
    g.shadowBlur = 6 * u;
    g.strokeStyle = color;
    g.lineWidth = width * u;
    g.lineCap = 'round';
    g.beginPath();
    g.moveTo(cx - Math.cos(angle) * 8 * u, cy - Math.sin(angle) * 8 * u);
    g.lineTo(cx + Math.cos(angle) * length, cy + Math.sin(angle) * length);
    g.stroke();
    g.restore();
    g.fillStyle = '#3a3f44';
    g.beginPath();
    g.arc(cx, cy, 4.5 * u, 0, Math.PI * 2);
    g.fill();
  }

  digital(cx, cy, text, color = AMBER) {
    const g = this.g;
    const u = this.u;
    g.font = `700 ${11 * u}px ${MONO}`;
    const w = g.measureText(text).width + 8 * u;
    g.fillStyle = '#050607';
    g.fillRect(cx - w / 2, cy - 7.5 * u, w, 15 * u);
    g.save();
    g.shadowColor = color;
    g.shadowBlur = 6 * u;
    g.fillStyle = color;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(text, cx, cy + 0.5);
    g.restore();
  }

  airspeedGauge(cx, cy, r, a) {
    const u = this.u;
    this.face(cx, cy, r, 'AIRSPEED');
    const theta = (kt) => 20 + (Math.min(200, Math.max(0, kt)) / 200) * 320;
    this.arc(cx, cy, r - 5 * u, theta(42), theta(85), '#f3efe2', 3 * u);
    this.arc(cx, cy, r - 9 * u, theta(54), theta(130), '#3ed16a', 4 * u);
    this.arc(cx, cy, r - 9 * u, theta(130), theta(188), '#f2c230', 4 * u);
    this.arc(cx, cy, r - 9 * u, theta(188), theta(192), RED, 5 * u);
    this.ticks(cx, cy, r, 20, 340, 40, 4, (i) => (i % 2 === 0 ? String(i * 20) : null));
    const kt = a.airspeed * KNOTS_PER_MS;
    this.digital(cx, cy + r * 0.26, `${Math.round(kt)} KT`);
    this.needle(cx, cy, r - 10 * u, theta(kt));
  }

  attitudeGauge(cx, cy, r, a) {
    const g = this.g;
    const u = this.u;
    this.face(cx, cy, r, 'ATTITUDE');
    g.save();
    g.beginPath();
    g.arc(cx, cy, r - 4 * u, 0, Math.PI * 2);
    g.clip();
    g.translate(cx, cy);
    g.rotate(-a.bank);
    const perDeg = r / 32;
    const offset = (a.pitch / DEG) * perDeg;
    g.fillStyle = '#2f7fd0';
    g.fillRect(-r * 2, -r * 3 + offset, r * 4, r * 3);
    g.fillStyle = '#8a5a2b';
    g.fillRect(-r * 2, offset, r * 4, r * 3);
    g.strokeStyle = '#ffffff';
    g.lineWidth = 2 * u;
    g.beginPath();
    g.moveTo(-r * 2, offset);
    g.lineTo(r * 2, offset);
    g.stroke();
    g.lineWidth = 1.2 * u;
    g.font = `600 ${7.5 * u}px ${SANS}`;
    g.fillStyle = '#ffffff';
    g.textAlign = 'left';
    g.textBaseline = 'middle';
    for (let p = -30; p <= 30; p += 10) {
      if (p === 0) continue;
      const y = offset - p * perDeg;
      const w = (Math.abs(p) % 20 === 0 ? 16 : 10) * u;
      g.beginPath();
      g.moveTo(-w, y);
      g.lineTo(w, y);
      g.stroke();
      g.fillText(String(Math.abs(p)), w + 3 * u, y);
    }
    g.restore();
    // Bank scale and pointer.
    for (const b of [-60, -45, -30, -20, -10, 0, 10, 20, 30, 45, 60]) {
      const angle = dial(b);
      const inner = r - (b % 30 === 0 ? 12 : 8) * u;
      g.strokeStyle = '#ffffff';
      g.lineWidth = 1.6 * u;
      g.beginPath();
      g.moveTo(cx + Math.cos(angle) * inner, cy + Math.sin(angle) * inner);
      g.lineTo(cx + Math.cos(angle) * (r - 4 * u), cy + Math.sin(angle) * (r - 4 * u));
      g.stroke();
    }
    const pointer = dial(-a.bank / DEG);
    g.fillStyle = AMBER;
    g.beginPath();
    g.moveTo(cx + Math.cos(pointer) * (r - 13 * u), cy + Math.sin(pointer) * (r - 13 * u));
    g.lineTo(cx + Math.cos(pointer + 0.09) * (r - 22 * u), cy + Math.sin(pointer + 0.09) * (r - 22 * u));
    g.lineTo(cx + Math.cos(pointer - 0.09) * (r - 22 * u), cy + Math.sin(pointer - 0.09) * (r - 22 * u));
    g.closePath();
    g.fill();
    // The fixed aircraft symbol.
    g.save();
    g.shadowColor = 'rgba(255, 170, 60, 0.9)';
    g.shadowBlur = 6 * u;
    g.strokeStyle = AMBER;
    g.lineWidth = 3.2 * u;
    g.lineCap = 'round';
    g.beginPath();
    g.moveTo(cx - 26 * u, cy);
    g.lineTo(cx - 9 * u, cy);
    g.lineTo(cx, cy + 7 * u);
    g.lineTo(cx + 9 * u, cy);
    g.lineTo(cx + 26 * u, cy);
    g.stroke();
    g.restore();
  }

  altimeterGauge(cx, cy, r, a) {
    const u = this.u;
    this.face(cx, cy, r, 'ALTIMETER');
    this.ticks(cx, cy, r, 0, 360, 50, 5, (i) => (i < 10 ? String(i) : null));
    const ft = Math.max(0, a.altitude * FEET_PER_M);
    this.digital(cx, cy + r * 0.26, `${formatThousands(ft)} FT`);
    this.needle(cx, cy, r * 0.5, ((ft % 10000) / 10000) * 360, '#ffe2b0', 5);
    this.needle(cx, cy, r - 10 * u, ((ft % 1000) / 1000) * 360);
  }

  headingGauge(cx, cy, r, a, state) {
    const g = this.g;
    const u = this.u;
    this.face(cx, cy, r, 'HEADING');
    g.save();
    g.translate(cx, cy);
    g.rotate(-a.heading * DEG);
    g.strokeStyle = DIAL_WHITE;
    g.fillStyle = DIAL_WHITE;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    for (let d = 0; d < 360; d += 10) {
      const angle = dial(d);
      const big = d % 30 === 0;
      g.lineWidth = big ? 2 * u : 1 * u;
      g.beginPath();
      g.moveTo(Math.cos(angle) * (r - (big ? 12 : 7) * u), Math.sin(angle) * (r - (big ? 12 : 7) * u));
      g.lineTo(Math.cos(angle) * (r - 3 * u), Math.sin(angle) * (r - 3 * u));
      g.stroke();
      if (big) {
        const label = { 0: 'N', 90: 'E', 180: 'S', 270: 'W' }[d] ?? String(d / 10);
        g.save();
        g.translate(Math.cos(angle) * (r - 21 * u), Math.sin(angle) * (r - 21 * u));
        g.rotate(d * DEG);
        g.font = `700 ${(label.length === 1 && /[NESW]/.test(label) ? 11 : 8.5) * u}px ${SANS}`;
        g.fillStyle = label === 'N' ? AMBER : DIAL_WHITE;
        g.fillText(label, 0, 0);
        g.restore();
      }
    }
    // Wind arrow: where the air is going.
    if (state.wind && state.wind.lengthSq() > 0.25) {
      const windTo = Math.atan2(state.wind.x, -state.wind.z) / DEG;
      const angle = dial(windTo);
      g.strokeStyle = '#7fd3ff';
      g.lineWidth = 2 * u;
      g.beginPath();
      g.moveTo(-Math.cos(angle) * r * 0.45, -Math.sin(angle) * r * 0.45);
      g.lineTo(Math.cos(angle) * r * 0.45, Math.sin(angle) * r * 0.45);
      g.stroke();
    }
    g.restore();
    // Lubber line and aircraft.
    g.fillStyle = AMBER;
    g.beginPath();
    g.moveTo(cx, cy - r + 3 * u);
    g.lineTo(cx - 5 * u, cy - r + 13 * u);
    g.lineTo(cx + 5 * u, cy - r + 13 * u);
    g.closePath();
    g.fill();
    this.digital(cx, cy + r * 0.26, `${String(Math.round(a.heading) % 360).padStart(3, '0')}°`);
    g.strokeStyle = AMBER;
    g.lineWidth = 2.5 * u;
    g.beginPath();
    g.moveTo(cx, cy - 12 * u);
    g.lineTo(cx, cy + 10 * u);
    g.moveTo(cx - 12 * u, cy - 2 * u);
    g.lineTo(cx + 12 * u, cy - 2 * u);
    g.moveTo(cx - 5 * u, cy + 9 * u);
    g.lineTo(cx + 5 * u, cy + 9 * u);
    g.stroke();
  }

  vsiGauge(cx, cy, r, a) {
    const u = this.u;
    this.face(cx, cy, r, 'VERT SPEED');
    const theta = (fpm) => 270 + (Math.max(-2000, Math.min(2000, fpm)) / 2000) * 170;
    this.ticks(cx, cy, r, 100, 440, 20, 5, (i) => [20, 10, 0, 10, 20][i] !== undefined ? ['20', '10', '0', '10', '20'][i] : null);
    const fpm = a.verticalSpeed * FPM_PER_MS;
    this.digital(cx, cy + r * 0.26, `${fpm >= 0 ? '+' : '−'}${formatThousands(Math.abs(fpm))}`);
    this.needle(cx, cy, r - 10 * u, theta(fpm));
  }

  rpmGauge(cx, cy, r, a) {
    const u = this.u;
    this.face(cx, cy, r, 'ENGINE RPM');
    const theta = (rpm) => -135 + (Math.min(3000, Math.max(0, rpm)) / 3000) * 270;
    this.arc(cx, cy, r - 9 * u, theta(2100), theta(2600), '#3ed16a', 4 * u);
    this.arc(cx, cy, r - 9 * u, theta(2650), theta(2750), RED, 4 * u);
    this.ticks(cx, cy, r, -135, 135, 30, 5, (i) => String(i * 5));
    this.digital(cx, cy + r * 0.26, a.engineRunning ? `${Math.round(a.rpm / 10) * 10}` : 'OFF', a.engineRunning ? AMBER : RED);
    this.needle(cx, cy, r - 10 * u, theta(a.rpm));
  }

  fuelGauge(cx, cy, r, a) {
    const g = this.g;
    const u = this.u;
    this.face(cx, cy, r, 'FUEL');
    const theta = (f) => -70 + f * 140;
    this.arc(cx, cy, r - 9 * u, theta(0), theta(0.15), RED, 5 * u);
    this.ticks(cx, cy, r, -70, 70, 8, 4, (i) => ['E', '½', 'F'][i]);
    const burn = AIRCRAFT.fuelIdleBurn + (AIRCRAFT.fuelFullBurn - AIRCRAFT.fuelIdleBurn) * a.throttle;
    const seconds = a.engineRunning ? a.fuel / burn : 0;
    const text = `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;
    this.digital(cx, cy + r * 0.26, a.refueling ? 'FILL' : text, a.fuel < 0.15 ? RED : AMBER);
    g.font = `600 ${8 * u}px ${SANS}`;
    g.fillStyle = '#c9c2ad';
    g.textAlign = 'center';
    g.fillText(`${Math.round(a.fuel * 100)}%`, cx, cy + r * 0.13);
    this.needle(cx, cy, r - 10 * u, theta(a.fuel));
  }

  throttleLever(x, y, w, h, a, state) {
    const g = this.g;
    const u = this.u;
    g.fillStyle = '#0b0d0f';
    g.beginPath();
    g.roundRect(x + w * 0.35, y + 14 * u, w * 0.3, h - 28 * u, 4 * u);
    g.fill();
    const set = state.throttleSetting ?? a.throttle;
    const knobY = y + 14 * u + (h - 28 * u) * (1 - set);
    g.save();
    g.shadowColor = 'rgba(0,0,0,0.6)';
    g.shadowBlur = 4 * u;
    g.fillStyle = '#1a1a1a';
    g.beginPath();
    g.roundRect(x + 4 * u, knobY - 7 * u, w - 8 * u, 14 * u, 5 * u);
    g.fill();
    g.restore();
    g.fillStyle = '#e8e2d0';
    g.fillRect(x + 8 * u, knobY - 1.5 * u, w - 16 * u, 3 * u);
    g.font = `700 ${9 * u}px ${SANS}`;
    g.fillStyle = '#c9c2ad';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText('THR', x + w / 2, y + 4 * u);
    g.font = `700 ${10 * u}px ${MONO}`;
    g.fillStyle = AMBER;
    g.fillText(`${Math.round(set * 100)}%`, x + w / 2, y + h + 2 * u);
  }

  flapsAndDamage(x, y, w, h, a, state) {
    const g = this.g;
    const u = this.u;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.font = `700 ${9 * u}px ${SANS}`;
    g.fillStyle = '#c9c2ad';
    g.fillText('FLAPS', x + w / 2, y + 4 * u);
    const stages = ['UP', '10°', '25°'];
    stages.forEach((label, index) => {
      const ly = y + 18 * u + index * 15 * u;
      const on = Math.round(state.flapSetting ?? a.flapPosition) === index;
      g.fillStyle = on ? AMBER : '#4a4f55';
      g.font = `700 ${9.5 * u}px ${MONO}`;
      g.fillText(label, x + w / 2, ly);
    });
    const by = y + h - 34 * u;
    g.font = `700 ${9 * u}px ${SANS}`;
    g.fillStyle = '#c9c2ad';
    g.fillText('DAMAGE', x + w / 2, by);
    g.fillStyle = '#0b0d0f';
    g.fillRect(x + 4 * u, by + 9 * u, w - 8 * u, 10 * u);
    const damage = a.damage;
    g.fillStyle = damage > 0.6 ? RED : damage > 0.25 ? '#f2c230' : '#3ed16a';
    g.fillRect(x + 4 * u, by + 9 * u, (w - 8 * u) * Math.max(0.02, damage), 10 * u);
    g.font = `700 ${10 * u}px ${MONO}`;
    g.fillStyle = AMBER;
    g.fillText(`${Math.round(damage * 100)}%`, x + w / 2, by + 30 * u);
  }

  // ---- mission card, map, target, warnings ----------------------------------------------------

  card(x, y, w, h) {
    const g = this.g;
    g.fillStyle = 'rgba(12, 18, 24, 0.72)';
    g.strokeStyle = 'rgba(255, 191, 94, 0.55)';
    g.lineWidth = 1.5;
    g.beginPath();
    g.roundRect(x, y, w, h, 8 * this.u);
    g.fill();
    g.stroke();
  }

  drawMissionCard(state) {
    const g = this.g;
    const u = this.u;
    const mission = state.mission;
    const x = 14 * u;
    const y = 14 * u;
    const w = 300 * u;
    const h = 92 * u;
    this.card(x, y, w, h);
    g.textAlign = 'left';
    g.textBaseline = 'top';
    g.font = `800 ${15 * u}px ${SANS}`;
    g.fillStyle = AMBER;
    g.fillText(mission ? mission.def.title.toUpperCase() : 'KESTREL VALLEY', x + 12 * u, y + 10 * u);
    g.font = `600 ${12.5 * u}px ${SANS}`;
    g.fillStyle = '#f4f1e8';
    const objective = mission ? mission.objective() : '';
    g.fillText(objective, x + 12 * u, y + 33 * u, w - 24 * u);
    if (mission && !mission.def.free) {
      const t = mission.time;
      const clock = `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
      const limit = mission.def.timeLimit;
      const left = limit ? limit - t : null;
      g.font = `700 ${13 * u}px ${MONO}`;
      g.fillStyle = left !== null && left < 45 ? RED : HUD_GREEN;
      g.fillText(`⏱ ${clock}${limit ? ` / ${Math.floor(limit / 60)}:${String(limit % 60).padStart(2, '0')}` : ''}`, x + 12 * u, y + 58 * u);
      g.textAlign = 'right';
      g.fillStyle = AMBER;
      g.fillText(`SCORE ${formatThousands(mission.score)}`, x + w - 12 * u, y + 58 * u);
      const total = mission.stats.ringsTotal;
      if (total) {
        g.textAlign = 'left';
        g.font = `600 ${11 * u}px ${SANS}`;
        g.fillStyle = '#c9c2ad';
        g.fillText(`Rings ${mission.stats.ringsPassed}/${total}`, x + 12 * u, y + 76 * u);
      }
    }
    // Wind readout under the card.
    if (state.wind) {
      const speed = state.wind.length() * KNOTS_PER_MS;
      const from = (Math.atan2(-state.wind.x, state.wind.z) / DEG + 360) % 360;
      g.textAlign = 'left';
      g.font = `700 ${11 * u}px ${MONO}`;
      g.fillStyle = '#7fd3ff';
      this.hudText(`WIND ${String(Math.round(from)).padStart(3, '0')}° / ${Math.round(speed)} KT`, x + 4 * u, y + h + 14 * u, 11 * u, '#9fe0ff', 'left');
    }
  }

  drawMap(state) {
    const g = this.g;
    const u = this.u;
    const size = 176 * u;
    const x = this.width - size - 14 * u;
    const y = 14 * u;
    this.card(x - 4 * u, y - 4 * u, size + 8 * u, size + 8 * u);
    g.save();
    g.beginPath();
    g.roundRect(x, y, size, size, 6 * u);
    g.clip();
    g.imageSmoothingEnabled = true;
    g.drawImage(this.map, x, y, size, size);
    const toMap = (wx, wz) => [x + ((wx + GRID.half) / (GRID.half * 2)) * size, y + ((wz + GRID.half) / (GRID.half * 2)) * size];
    // Runways.
    g.strokeStyle = '#1b1b1b';
    g.lineWidth = 3.2 * u;
    for (const field of AIRFIELDS) {
      const a = runwayWorld(field, -field.length / 2, 0);
      const b = runwayWorld(field, field.length / 2, 0);
      const [ax, ay] = toMap(a.x, a.z);
      const [bx, by] = toMap(b.x, b.z);
      g.beginPath();
      g.moveTo(ax, ay);
      g.lineTo(bx, by);
      g.stroke();
    }
    // Roads.
    g.strokeStyle = 'rgba(240, 224, 190, 0.85)';
    g.lineWidth = 1.2 * u;
    for (const road of ROADS) {
      g.beginPath();
      road.forEach(([rx, rz], index) => {
        const [mx, my] = toMap(rx, rz);
        if (index === 0) g.moveTo(mx, my);
        else g.lineTo(mx, my);
      });
      g.stroke();
    }
    // Villages.
    g.fillStyle = '#f3e7cf';
    for (const village of VILLAGES) {
      const [vx, vy] = toMap(village.x, village.z);
      g.fillRect(vx - 2.5 * u, vy - 2.5 * u, 5 * u, 5 * u);
    }
    // Mission rings and zones.
    const mission = state.mission;
    if (mission) {
      for (const stage of mission.stages) {
        if (stage.type === 'rings') {
          stage.rings.forEach((ring, index) => {
            const [rx, ry] = toMap(ring.x, ring.z);
            const isNext = stage === mission.stage && index === stage.next;
            const done = index < (stage.next ?? 0) || mission.stages.indexOf(stage) < mission.stageIndex;
            g.strokeStyle = done ? '#56d66a' : isNext ? '#ff8a1f' : '#ffd29a';
            g.lineWidth = (isNext ? 2.5 : 1.5) * u;
            g.beginPath();
            g.arc(rx, ry, (isNext ? 4.5 : 3) * u, 0, Math.PI * 2);
            g.stroke();
          });
        }
      }
      for (const zone of mission.zones) {
        const [zx, zy] = toMap(zone.x, zone.z);
        g.fillStyle = zone.done ? '#56d66a' : '#ff3d2e';
        g.beginPath();
        g.arc(zx, zy, 3.5 * u, 0, Math.PI * 2);
        g.fill();
      }
      const target = mission.target(state.aircraft);
      if (target) {
        const [tx, ty] = toMap(target.x, target.z);
        g.strokeStyle = '#ffd36b';
        g.lineWidth = 1.5 * u;
        g.setLineDash([4 * u, 3 * u]);
        const [px, py] = toMap(state.aircraft.position.x, state.aircraft.position.z);
        g.beginPath();
        g.moveTo(px, py);
        g.lineTo(tx, ty);
        g.stroke();
        g.setLineDash([]);
      }
    }
    // The aircraft.
    const [px, py] = toMap(state.aircraft.position.x, state.aircraft.position.z);
    g.translate(px, py);
    g.rotate(state.aircraft.heading * DEG);
    g.fillStyle = '#ffffff';
    g.strokeStyle = '#000000';
    g.lineWidth = 1.2;
    g.beginPath();
    g.moveTo(0, -7 * u);
    g.lineTo(5 * u, 5 * u);
    g.lineTo(0, 2.5 * u);
    g.lineTo(-5 * u, 5 * u);
    g.closePath();
    g.fill();
    g.stroke();
    g.restore();
    g.font = `700 ${10 * u}px ${SANS}`;
    g.fillStyle = AMBER;
    g.textAlign = 'center';
    g.textBaseline = 'top';
    g.fillText('N', x + size / 2, y + 3 * u);
  }

  /** A bracket on the next objective, or an arrow at the screen edge pointing to it. */
  drawTarget(state) {
    const target = state.mission.target(state.aircraft);
    if (!target) return;
    const g = this.g;
    const u = this.u;
    const p = this.projected.set(target.x, target.y, target.z).project(state.camera);
    const distance = Math.hypot(target.x - state.aircraft.position.x, target.z - state.aircraft.position.z, target.y - state.aircraft.position.y);
    const label = `${target.label} · ${distance > 1000 ? (distance / 1000).toFixed(1) + ' km' : Math.round(distance) + ' m'}`;
    const ahead = p.z < 1;
    let sx = (p.x * 0.5 + 0.5) * this.width;
    let sy = (-p.y * 0.5 + 0.5) * this.height;
    const margin = 60 * u;
    const onScreen = ahead && sx > margin && sx < this.width - margin && sy > margin && sy < this.height - 190 * u;
    if (onScreen) {
      const s = 16 * u;
      if (distance < 900) {
        this.hudText(label, sx, sy - 40 * u, 12.5 * u, '#ffd36b');
        return;
      }
      g.strokeStyle = '#ffd36b';
      g.lineWidth = 2.5 * u;
      for (const [dx, dy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
        g.beginPath();
        g.moveTo(sx + dx * s, sy + dy * s * 0.45);
        g.lineTo(sx + dx * s, sy + dy * s);
        g.lineTo(sx + dx * s * 0.45, sy + dy * s);
        g.stroke();
      }
      this.hudText(label, sx, sy - s - 12 * u, 12.5 * u, '#ffd36b');
      return;
    }
    // Off screen: an arrow on an ellipse around the centre.
    let dx = sx - this.width / 2;
    let dy = sy - this.height / 2;
    if (!ahead) {
      dx = -dx;
      dy = -dy;
    }
    const angle = Math.atan2(dy, dx);
    const ex = this.width / 2 + Math.cos(angle) * this.width * 0.33;
    const ey = this.height * 0.45 + Math.sin(angle) * this.height * 0.3;
    g.save();
    g.translate(ex, ey);
    g.rotate(angle);
    g.fillStyle = '#ffd36b';
    g.strokeStyle = 'rgba(40,20,0,0.8)';
    g.lineWidth = 2;
    g.beginPath();
    g.moveTo(18 * u, 0);
    g.lineTo(-8 * u, -11 * u);
    g.lineTo(-3 * u, 0);
    g.lineTo(-8 * u, 11 * u);
    g.closePath();
    g.stroke();
    g.fill();
    g.restore();
    this.hudText(label, ex, ey + 22 * u, 12 * u, '#ffd36b');
  }

  drawDropSight(state) {
    const g = this.g;
    const u = this.u;
    const p = this.projected.copy(state.dropPoint).project(state.camera);
    if (p.z >= 1) return;
    const sx = (p.x * 0.5 + 0.5) * this.width;
    const sy = (-p.y * 0.5 + 0.5) * this.height;
    g.strokeStyle = '#ff6a5a';
    g.lineWidth = 2.2 * u;
    g.beginPath();
    g.arc(sx, sy, 10 * u, 0, Math.PI * 2);
    g.moveTo(sx - 18 * u, sy);
    g.lineTo(sx - 6 * u, sy);
    g.moveTo(sx + 6 * u, sy);
    g.lineTo(sx + 18 * u, sy);
    g.moveTo(sx, sy - 18 * u);
    g.lineTo(sx, sy - 6 * u);
    g.moveTo(sx, sy + 6 * u);
    g.lineTo(sx, sy + 18 * u);
    g.stroke();
    this.hudText('DROP', sx, sy + 28 * u, 11 * u, '#ff8a7a');
  }

  /** In the cockpit, a flight-path marker shows where the aircraft is actually going. */
  drawFlightPath(state) {
    const a = state.aircraft;
    if (a.velocity.lengthSq() < 25) return;
    const g = this.g;
    const u = this.u;
    const p = this.projected.copy(a.velocity).normalize().multiplyScalar(500).add(state.camera.position).project(state.camera);
    if (p.z >= 1) return;
    const sx = (p.x * 0.5 + 0.5) * this.width;
    const sy = (-p.y * 0.5 + 0.5) * this.height;
    g.strokeStyle = HUD_GREEN;
    g.lineWidth = 2.2 * u;
    g.beginPath();
    g.arc(sx, sy, 7 * u, 0, Math.PI * 2);
    g.moveTo(sx - 7 * u, sy);
    g.lineTo(sx - 19 * u, sy);
    g.moveTo(sx + 7 * u, sy);
    g.lineTo(sx + 19 * u, sy);
    g.moveTo(sx, sy - 7 * u);
    g.lineTo(sx, sy - 14 * u);
    g.stroke();
  }

  drawWarnings(state) {
    const a = state.aircraft;
    const u = this.u;
    const flash = Math.floor(performance.now() / 300) % 2 === 0 || state.still;
    const warnings = [];
    if (a.stallWarning) warnings.push(['STALL', RED]);
    if (!a.onGround && a.agl < 60 && a.verticalSpeed < -6) warnings.push(['PULL UP', RED]);
    if (a.overspeed) warnings.push(['OVERSPEED', RED]);
    if (!a.engineRunning && !a.crashed && state.flying) warnings.push(['ENGINE OUT', RED]);
    else if (a.fuel < 0.12 && state.flying) warnings.push(['LOW FUEL', AMBER]);
    if (a.damage > 0.6 && !a.crashed) warnings.push(['DAMAGE', AMBER]);
    if (state.edge) warnings.push(['TURN BACK: LEAVING THE VALLEY', AMBER]);
    let y = this.height * 0.2;
    for (const [text, color] of warnings) {
      if (flash || color === AMBER) this.hudText(text, this.width / 2, y, 22 * u, color, 'center', SANS);
      y += 28 * u;
    }
    const notes = [];
    if (a.onGround && state.brakes) notes.push('BRAKES');
    if (a.refueling) notes.push(`REFUELLING ${Math.round(a.fuel * 100)}%`);
    if (state.paused) notes.push('PAUSED');
    notes.forEach((text, index) => this.hudText(text, this.width / 2, this.height * 0.62 + index * 22 * u, 16 * u, HUD_GREEN, 'center', SANS));
  }

  drawToasts() {
    const u = this.u;
    let y = this.height * 0.28 + 30 * u;
    for (const toast of this.toasts) {
      const fade = toast.age > 3.8 ? 1 - (toast.age - 3.8) / 0.7 : 1;
      const color = toast.kind === 'good' ? '#9dff8a' : toast.kind === 'bad' ? '#ff8a7a' : '#ffe7b8';
      this.g.globalAlpha = Math.max(0, fade);
      this.hudText(toast.text, this.width / 2, y, 17 * u, color, 'center', SANS);
      this.g.globalAlpha = 1;
      y += 24 * u;
    }
  }

  drawStick(stick) {
    const g = this.g;
    const u = this.u;
    const cx = this.width / 2;
    const cy = this.height * 0.44;
    const r = 34 * u;
    g.strokeStyle = 'rgba(141, 255, 168, 0.45)';
    g.lineWidth = 1.5;
    g.beginPath();
    g.arc(cx, cy, r, 0, Math.PI * 2);
    g.stroke();
    g.fillStyle = HUD_GREEN;
    g.beginPath();
    g.arc(cx + stick.x * r, cy + stick.y * r, 4 * u, 0, Math.PI * 2);
    g.fill();
  }
}
